import type { EmbeddedChunk, KnowledgeChunk } from '../domain/types';
import { cosineSimilarity } from '../math/vector';
import type { EmbeddingProvider } from './embeddings';
import { Bm25Index } from './lexical';

/** Resultado de una búsqueda semántica. */
export interface SearchHit {
  readonly chunk: KnowledgeChunk;
  /** Relevancia en [0, 1]: coseno, o mezcla de coseno y BM25 si hay consulta. */
  readonly score: number;
}

/**
 * Peso de la señal léxica en la búsqueda híbrida.
 *
 * Con el proveedor léxico por defecto el coseno no distingue términos raros ni
 * corrige la longitud del fragmento; BM25 sí. Con un proveedor semántico real
 * el coseno aporta lo que BM25 no ve (sinónimos y paráfrasis), y por eso se
 * mantiene la mitad del peso.
 */
export const HYBRID_LEXICAL_WEIGHT = 0.5;

/**
 * Almacén vectorial en memoria, apto para el MVP on-device.
 *
 * Se mantiene deliberadamente simple (búsqueda lineal con similitud coseno)
 * porque el corpus de un temario cabe holgadamente en memoria. La interfaz
 * `VectorStore` permite sustituirlo por SQLite + extensión vectorial o por
 * un índice ANN sin tocar el resto del sistema.
 */
export interface VectorStore {
  /** Añade fragmentos ya vectorizados. */
  add(entries: readonly EmbeddedChunk[]): void;
  /**
   * Busca los `topK` fragmentos más relevantes.
   *
   * Con `queryText` la puntuación es híbrida (coseno + BM25); sin él, solo
   * coseno, que es lo que necesitan las pruebas del almacén y los llamantes que
   * ya tienen el vector de la consulta.
   */
  search(
    queryEmbedding: readonly number[],
    topK: number,
    queryText?: string,
    lexicalWeight?: number,
  ): SearchHit[];
  /** Número de fragmentos indexados. */
  size(): number;
  /** Elimina todos los fragmentos de un documento. */
  removeDocument(documentId: string): void;
  /** Lista los fragmentos indexados (para depuración y pruebas). */
  all(): readonly EmbeddedChunk[];
}

export class InMemoryVectorStore implements VectorStore {
  private entries: EmbeddedChunk[] = [];

  public add(newEntries: readonly EmbeddedChunk[]): void {
    this.entries = [...this.entries, ...newEntries];
  }

  public search(
    queryEmbedding: readonly number[],
    topK: number,
    queryText?: string,
    lexicalWeight: number = HYBRID_LEXICAL_WEIGHT,
  ): SearchHit[] {
    if (topK <= 0) {
      return [];
    }
    const lexical =
      queryText === undefined
        ? null
        : new Bm25Index(this.entries.map((entry) => entry.chunk.text)).scores(queryText);

    return this.entries
      .map((entry, index) => {
        // El coseno puede ser negativo con vectores no normalizados; para mezclar
        // con BM25 se acota a [0, 1] porque una relevancia negativa no significa nada.
        const cosine = Math.max(0, cosineSimilarity(queryEmbedding, entry.embedding));
        const score =
          lexical === null
            ? cosine
            : (1 - lexicalWeight) * cosine +
              lexicalWeight * Bm25Index.normalize(lexical[index] ?? 0);
        return { chunk: entry.chunk, score };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
  }

  public size(): number {
    return this.entries.length;
  }

  public removeDocument(documentId: string): void {
    this.entries = this.entries.filter((entry) => entry.chunk.documentId !== documentId);
  }

  public all(): readonly EmbeddedChunk[] {
    return this.entries;
  }
}

/** Vectoriza fragmentos usando el proveedor indicado. */
export async function embedChunks(
  chunks: readonly KnowledgeChunk[],
  provider: EmbeddingProvider,
): Promise<EmbeddedChunk[]> {
  const result = await provider.embedBatch(chunks.map((chunk) => chunk.text));
  if (!result.ok) {
    throw result.error;
  }
  return chunks.map((chunk, index) => ({
    chunk,
    embedding: result.value[index] ?? [],
  }));
}
