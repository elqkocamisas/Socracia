import { buildPdf } from '../__fixtures__/buildPdf';
import { SAMPLE_DOCUMENT } from '../__fixtures__/sampleCurriculum';
import { PdfTextExtractor } from '../ingest/extractors';
import { fflateInflate } from '../ingest/inflate';
import { HashingEmbeddingProvider } from '../rag/embeddings';
import { RagEngine } from '../rag/engine';
import { InMemoryVectorStore } from '../rag/vectorStore';
import type { KnowledgeChunk } from '../domain/types';

const provider = new HashingEmbeddingProvider(256);

function chunk(id: string, text: string): KnowledgeChunk {
  return {
    id,
    documentId: 'doc-1',
    text,
    charStart: 0,
    charEnd: text.length,
  } as KnowledgeChunk;
}

/**
 * La búsqueda híbrida existe por un fallo medido: el proveedor léxico compara
 * bolsas de palabras sin reducir plurales ni ponderar términos raros, así que
 * una consulta en plural no encuentra el fragmento que está en singular.
 */
describe('búsqueda híbrida coseno + BM25', () => {
  const singular = chunk(
    'c-1',
    'El recurso administrativo se interpone ante el órgano superior jerárquico.',
  );
  const plural = chunk(
    'c-2',
    'Los procedimientos administrativos se tramitan por vía electrónica y los actos administrativos se notifican al interesado.',
  );

  async function buildStore(): Promise<{ store: InMemoryVectorStore; embedding: number[] }> {
    const store = new InMemoryVectorStore();
    const embedded = await provider.embedBatch([singular.text, plural.text]);
    if (!embedded.ok) {
      throw embedded.error;
    }
    store.add([
      { chunk: singular, embedding: embedded.value[0] as number[] },
      { chunk: plural, embedding: embedded.value[1] as number[] },
    ]);
    const query = await provider.embed('recursos administrativos');
    if (!query.ok) {
      throw query.error;
    }
    return { store, embedding: query.value };
  }

  it('una consulta en plural encuentra el fragmento que está en singular', async () => {
    const { store, embedding } = await buildStore();
    const hits = store.search(embedding, 1, 'recursos administrativos');
    expect(hits[0]?.chunk.id).toBe('c-1');
  });

  it('sin texto de consulta el almacén sigue puntuando solo por coseno', async () => {
    const { store, embedding } = await buildStore();
    const hits = store.search(embedding, 2);
    expect(hits).toHaveLength(2);
    expect(hits[0]?.score).toBeGreaterThanOrEqual(hits[1]?.score ?? 0);
  });

  it('con puntuación léxica, una consulta ajena no puntúa', async () => {
    const { store, embedding } = await buildStore();
    // Peso 1: es el que usa el motor con un proveedor léxico, donde el coseno
    // por hashing produce falsos positivos por colisión de cubos.
    const hits = store.search(embedding, 2, 'integral definida de una función', 1);
    expect(hits.every((hit) => hit.score < 0.2)).toBe(true);
  });

  it('el coseno de un proveedor léxico no basta para superar el umbral', async () => {
    const { store, embedding } = await buildStore();
    const conCoseno = store.search(embedding, 2, 'integral definida de una función', 0.5);
    const soloLexico = store.search(embedding, 2, 'integral definida de una función', 1);
    expect(Math.max(...soloLexico.map((hit) => hit.score))).toBeLessThan(
      Math.max(...conCoseno.map((hit) => hit.score)),
    );
  });
});

describe('RAG sobre un PDF real', () => {
  const lines = [
    'Tema 1. El procedimiento administrativo',
    'El procedimiento administrativo es el cauce formal de la actuacion administrativa.',
    'Tema 2. El recurso de alzada',
    'El recurso de alzada se interpone ante el organo superior jerarquico del que dicto el acto.',
    'La revision de oficio permite anular los actos nulos de pleno derecho.',
  ];

  it('extrae, indexa y recupera el fragmento correcto con su cita', async () => {
    const extracted = new PdfTextExtractor(fflateInflate).extract(
      buildPdf(lines, { compress: true }),
    );
    expect(extracted.ok).toBe(true);
    if (!extracted.ok) {
      return;
    }

    const engine = new RagEngine(new InMemoryVectorStore(), provider);
    const indexed = await engine.indexDocument(SAMPLE_DOCUMENT, extracted.value);
    expect(indexed.ok).toBe(true);

    const hits = await engine.retrieveRelevant('¿ante quién se interpone el recurso de alzada?', {
      topK: 1,
      minScore: 0.2,
    });
    expect(hits.ok).toBe(true);
    if (hits.ok) {
      expect(hits.value).toHaveLength(1);
      expect(hits.value[0]?.chunk.text).toContain('alzada');
      expect(hits.value[0]?.chunk.documentId).toBe(SAMPLE_DOCUMENT.id);
    }
  });

  it('no cita nada cuando la consulta es de otra materia', async () => {
    const extracted = new PdfTextExtractor(fflateInflate).extract(
      buildPdf(lines, { compress: true }),
    );
    expect(extracted.ok).toBe(true);
    if (!extracted.ok) {
      return;
    }

    const engine = new RagEngine(new InMemoryVectorStore(), provider);
    await engine.indexDocument(SAMPLE_DOCUMENT, extracted.value);

    const hits = await engine.retrieveRelevant('derivada parcial de una función', {
      topK: 4,
      minScore: 0.2,
    });
    expect(hits.ok && hits.value).toHaveLength(0);
  });
});
