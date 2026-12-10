/**
 * Tokenizador Unigram (SentencePiece) en TypeScript.
 *
 * El modelo de embeddings on-device usa SentencePiece: un vocabulario de piezas
 * con puntuación y una segmentación por Viterbi que elige la combinación más
 * probable. No se puede aproximar por prefijos como WordPiece sin degradar el
 * resultado, así que se implementa la segmentación real.
 */

/** Vocabulario serializado: pieza → identificador y puntuación. */
export interface UnigramVocabulary {
  /** Puntuación logarítmica de cada pieza; menor es peor. */
  readonly scores: ReadonlyMap<string, number>;
  /** Identificador de cada pieza. */
  readonly ids: ReadonlyMap<string, number>;
  /** Identificador de la pieza desconocida. */
  readonly unkId: number;
  /** Longitud de la pieza más larga del vocabulario. */
  readonly maxPieceLength: number;
}

/** Trozos que el modelo espera en cada entrada. */
export interface TokenizedInput {
  readonly inputIds: number[];
  readonly attentionMask: number[];
  readonly tokenTypeIds: number[];
}

/** Construye el vocabulario a partir del `tokenizer.json` de HuggingFace. */
export function vocabularyFromTokenizerJson(json: {
  readonly model: { readonly vocab: ReadonlyArray<readonly [string, number]> };
  readonly added_tokens?: ReadonlyArray<{ readonly id: number; readonly content: string }>;
}): UnigramVocabulary {
  const scores = new Map<string, number>();
  const ids = new Map<string, number>();
  let maxPieceLength = 0;

  for (const [piece, score] of json.model.vocab) {
    ids.set(piece, ids.size);
    scores.set(piece, score);
    maxPieceLength = Math.max(maxPieceLength, piece.length);
  }
  for (const token of json.added_tokens ?? []) {
    if (!ids.has(token.content)) {
      ids.set(token.content, token.id);
    }
    if (!scores.has(token.content)) {
      scores.set(token.content, 0);
    }
    maxPieceLength = Math.max(maxPieceLength, token.content.length);
  }

  return {
    scores,
    ids,
    unkId: ids.get('<unk>') ?? 0,
    maxPieceLength,
  };
}

/** Aplica la normalización del modelo (NFKC) y el prefijo de SentencePiece. */
export function prepareText(text: string): string {
  const normalized = text.normalize('NFKC').replace(/\s+/g, ' ').trim();
  return `\u2581${normalized.replace(/ /g, '\u2581')}`;
}

/**
 * Segmenta con Viterbi: en cada posición se queda la ruta de mayor puntuación.
 *
 * Coste O(n · L) con n caracteres y L la pieza más larga del vocabulario, que es
 * lo que hace viable ejecutarlo en el dispositivo sin dependencias nativas.
 */
export function segment(text: string, vocabulary: UnigramVocabulary): string[] {
  const prepared = prepareText(text);
  const length = prepared.length;
  const best = new Array<number>(length + 1).fill(Number.NEGATIVE_INFINITY);
  const previous = new Array<number>(length + 1).fill(-1);
  const chosen = new Array<string | null>(length + 1).fill(null);
  best[0] = 0;

  for (let start = 0; start < length; start += 1) {
    if (best[start] === Number.NEGATIVE_INFINITY) {
      continue;
    }
    const limit = Math.min(length, start + vocabulary.maxPieceLength);
    for (let end = start + 1; end <= limit; end += 1) {
      const piece = prepared.slice(start, end);
      const score = vocabulary.scores.get(piece);
      if (score === undefined) {
        continue;
      }
      const candidate = (best[start] as number) + score;
      if (candidate > (best[end] as number)) {
        best[end] = candidate;
        previous[end] = start;
        chosen[end] = piece;
      }
    }
  }

  const pieces: string[] = [];
  let cursor = length;
  while (cursor > 0) {
    const start = previous[cursor] as number;
    if (start < 0) {
      // Sin ruta completa: se emite la pieza desconocida para el carácter suelto.
      pieces.push('<unk>');
      cursor -= 1;
      continue;
    }
    pieces.push(chosen[cursor] as string);
    cursor = start;
  }
  return pieces.reverse();
}

/** Convierte texto en los identificadores que consume el modelo. */
export function encode(
  text: string,
  vocabulary: UnigramVocabulary,
  options: { readonly maxTokens?: number } = {},
): TokenizedInput {
  const maxTokens = options.maxTokens ?? 256;
  const ids = segment(text, vocabulary)
    .map((piece) => vocabulary.ids.get(piece) ?? vocabulary.unkId)
    .slice(0, Math.max(1, maxTokens - 2));

  const inputIds = [vocabulary.ids.get('<s>') ?? 0, ...ids, vocabulary.ids.get('</s>') ?? 2];
  return {
    inputIds,
    attentionMask: inputIds.map(() => 1),
    tokenTypeIds: inputIds.map(() => 0),
  };
}
