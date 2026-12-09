/**
 * Recuperación léxica en español para el RAG on-device.
 *
 * El proveedor por defecto (`HashingEmbeddingProvider`) compara bolsas de
 * palabras: no pondera términos raros ni corrige la longitud del fragmento, así
 * que en un temario de decenas de páginas el fragmento correcto compite con
 * otros que repiten palabras comunes. BM25 corrige las tres cosas (IDF,
 * saturación y normalización por longitud) y, combinado con la similitud
 * coseno, da una recuperación útil sin ningún modelo nativo.
 */

/** Palabras vacías del español que no aportan señal de recuperación. */
const STOPWORDS = new Set([
  'a',
  'al',
  'algo',
  'algunas',
  'algunos',
  'ante',
  'antes',
  'como',
  'con',
  'contra',
  'cual',
  'cuando',
  'de',
  'del',
  'desde',
  'donde',
  'dos',
  'el',
  'ella',
  'ellas',
  'ellos',
  'en',
  'entre',
  'era',
  'es',
  'esa',
  'esas',
  'ese',
  'eso',
  'esos',
  'esta',
  'estas',
  'este',
  'esto',
  'estos',
  'fue',
  'ha',
  'hasta',
  'hay',
  'la',
  'las',
  'le',
  'les',
  'lo',
  'los',
  'más',
  'me',
  'mi',
  'mis',
  'mucho',
  'muy',
  'nada',
  'ni',
  'no',
  'nos',
  'o',
  'otra',
  'otras',
  'otro',
  'otros',
  'para',
  'pero',
  'poco',
  'por',
  'porque',
  'que',
  'qué',
  'se',
  'sea',
  'ser',
  'si',
  'sí',
  'sin',
  'sobre',
  'son',
  'su',
  'sus',
  'también',
  'tanto',
  'te',
  'tiene',
  'tienen',
  'todo',
  'todos',
  'tu',
  'tus',
  'un',
  'una',
  'uno',
  'unos',
  'y',
  'ya',
  'yo',
]);

/** Quita los diptongos escritos con tilde y cualquier marca combinante. */
export function foldAccents(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/** Forma canónica de una palabra: sin tilde, en minúsculas y sin plural. */
function normalizeToken(raw: string): string {
  const token = foldAccents(raw.toLowerCase());
  if (token.length <= 4) {
    return token;
  }
  if (token.endsWith('es')) {
    return token.slice(0, -2);
  }
  if (token.endsWith('s')) {
    return token.slice(0, -1);
  }
  return token;
}

/** Trocea un texto en términos con señal: sin palabras vacías ni palabras de 1–2 letras. */
export function tokenizeEs(text: string): string[] {
  const tokens: string[] = [];
  for (const raw of foldAccents(text.toLowerCase()).split(/[^a-z0-9]+/)) {
    if (raw.length < 3 || STOPWORDS.has(raw)) {
      continue;
    }
    tokens.push(normalizeToken(raw));
  }
  return tokens;
}

/** Parámetros de BM25; los habituales de la literatura. */
export interface Bm25Options {
  /** Saturación de la frecuencia del término. */
  readonly k1?: number;
  /** Peso de la normalización por longitud del documento. */
  readonly b?: number;
}

/** Índice BM25 sobre un conjunto fijo de fragmentos. */
export class Bm25Index {
  private readonly termFrequencies: Map<string, number>[] = [];
  private readonly documentFrequencies = new Map<string, number>();
  private readonly lengths: number[] = [];
  private readonly averageLength: number;

  public constructor(
    documents: readonly string[],
    private readonly options: Bm25Options = {},
  ) {
    let total = 0;
    for (const document of documents) {
      const tokens = tokenizeEs(document);
      const frequencies = new Map<string, number>();
      for (const token of tokens) {
        frequencies.set(token, (frequencies.get(token) ?? 0) + 1);
      }
      for (const token of frequencies.keys()) {
        this.documentFrequencies.set(token, (this.documentFrequencies.get(token) ?? 0) + 1);
      }
      this.termFrequencies.push(frequencies);
      this.lengths.push(tokens.length);
      total += tokens.length;
    }
    this.averageLength = documents.length === 0 ? 0 : total / documents.length;
  }

  /** Puntuación BM25 de la consulta contra cada documento, en el mismo orden. */
  public scores(query: string): number[] {
    const terms = [...new Set(tokenizeEs(query))];
    const k1 = this.options.k1 ?? 1.2;
    const b = this.options.b ?? 0.75;
    const total = this.lengths.length;

    return this.termFrequencies.map((frequencies, index) => {
      const length = this.lengths[index] ?? 0;
      let score = 0;
      for (const term of terms) {
        const frequency = frequencies.get(term) ?? 0;
        if (frequency === 0) {
          continue;
        }
        const documentFrequency = this.documentFrequencies.get(term) ?? 0;
        const idf = Math.log(1 + (total - documentFrequency + 0.5) / (documentFrequency + 0.5));
        const denominator = frequency + k1 * (1 - b + (b * length) / (this.averageLength || 1));
        score += idf * ((frequency * (k1 + 1)) / denominator);
      }
      return score;
    });
  }

  /**
   * Lleva una puntuación BM25 a [0, 1).
   *
   * Sin acotar, un fragmento que repite el término diez veces dominaría a otro
   * que lo menciona una sola vez, y la mezcla con el coseno quedaría decidida
   * por la longitud del fragmento. La asíntota conserva el orden y evita ese
   * efecto.
   */
  public static normalize(score: number): number {
    if (!Number.isFinite(score) || score <= 0) {
      return 0;
    }
    return score / (score + 1);
  }
}
