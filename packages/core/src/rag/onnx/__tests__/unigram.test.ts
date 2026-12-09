import {
  encode,
  prepareText,
  segment,
  vocabularyFromTokenizerJson,
  type UnigramVocabulary,
} from '../unigram';

/** Vocabulario mínimo con piezas reales del modelo y dos palabras completas. */
const VOCABULARY_JSON = {
  model: {
    vocab: [
      ['<unk>', 0],
      ['<s>', 0],
      ['</s>', 0],
      ['\u2581El', -2],
      ['\u2581re', -3],
      ['curso', -1],
      ['\u2581al', -1.5],
      ['zada', -0.5],
      ['\u2581de', -0.2],
      ['\u2581recurso', -4],
    ] as ReadonlyArray<readonly [string, number]>,
  },
};

describe('tokenizador Unigram', () => {
  const vocabulary: UnigramVocabulary = vocabularyFromTokenizerJson(VOCABULARY_JSON);

  it('antepone el marcador de SentencePiece al texto', () => {
    expect(prepareText('  El  recurso ')).toBe('\u2581El\u2581recurso');
  });

  it('segmenta por la ruta de mayor puntuación', () => {
    // «alzada» no existe como pieza entera: la única ruta es «al» + «zada».
    expect(segment('alzada', vocabulary)).toEqual(['\u2581al', 'zada']);
    // «recurso» empata (-4 como pieza única y -4 troceado); el empate se queda
    // con la pieza larga, que es lo que hace SentencePiece.
    expect(segment('recurso', vocabulary)).toEqual(['\u2581recurso']);
  });

  it('rodea el texto con los tokens de inicio y fin', () => {
    const encoded = encode('alzada', vocabulary);
    expect(encoded.inputIds[0]).toBe(1);
    expect(encoded.inputIds.at(-1)).toBe(2);
    expect(encoded.attentionMask.every((value) => value === 1)).toBe(true);
  });

  it('trunca al máximo de tokens conservando los extremos', () => {
    const encoded = encode('El recurso de alzada', vocabulary, { maxTokens: 5 });
    expect(encoded.inputIds).toHaveLength(5);
    expect(encoded.inputIds[0]).toBe(1);
    expect(encoded.inputIds.at(-1)).toBe(2);
  });

  it('emite la pieza desconocida cuando no hay ruta completa', () => {
    const tokens = segment('ñ', vocabulary);
    expect(tokens).toContain('<unk>');
  });
});
