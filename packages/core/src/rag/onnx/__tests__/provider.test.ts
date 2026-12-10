import { OnnxEmbeddingProvider, l2Normalize, meanPool, type EmbeddingSession } from '../provider';
import { vocabularyFromTokenizerJson } from '../unigram';

const VOCABULARY = vocabularyFromTokenizerJson({
  model: {
    vocab: [
      ['<unk>', 0],
      ['<s>', 0],
      ['</s>', 0],
      ['\u2581uno', -1],
      ['\u2581dos', -1],
    ] as ReadonlyArray<readonly [string, number]>,
  },
});

describe('media ponderada por máscara', () => {
  it('ignora los tokens de relleno', () => {
    // Dos filas de dos tokens, con el segundo token de la primera fila en relleno.
    const hidden = {
      data: [1, 0, 5, 5, 2, 2, 9, 9],
      dims: [2, 2, 2],
    };
    const mask = Int32Array.from([1, 0, 1, 1]);
    const vectors = meanPool(hidden, mask, 2, 2);
    expect(vectors[0]).toEqual([1, 0]);
    // Fila 1: media de [2,2] y [9,9] = [5.5,5.5], normalizada.
    const first = vectors[1]?.[0] ?? 0;
    expect(first).toBeCloseTo(5.5 / Math.hypot(5.5, 5.5), 5);
  });

  it('normaliza a norma unitaria', () => {
    expect(l2Normalize([3, 4])).toEqual([0.6, 0.8]);
  });

  it('deja intacto el vector nulo', () => {
    expect(l2Normalize([0, 0])).toEqual([0, 0]);
  });
});

describe('proveedor ONNX', () => {
  const session: EmbeddingSession = {
    inputNames: ['input_ids', 'attention_mask', 'token_type_ids'],
    run: async () => ({
      last_hidden_state: { data: [1, 0, 0, 1, 0, 1, 1, 0], dims: [2, 2, 2] },
    }),
  };

  it('envía los tres tensores que declara el modelo', async () => {
    const feeds: string[] = [];
    const provider = new OnnxEmbeddingProvider(
      {
        inputNames: session.inputNames,
        run: async (input) => {
          feeds.push(...Object.keys(input).sort());
          return session.run(input);
        },
      },
      VOCABULARY,
      { dimensions: 2 },
    );
    await provider.embedBatch(['uno', 'dos']);
    expect(feeds).toEqual(['attention_mask', 'input_ids', 'token_type_ids']);
  });

  it('marca el proveedor como local y publica sus dimensiones', () => {
    const provider = new OnnxEmbeddingProvider(session, VOCABULARY, { dimensions: 384 });
    expect(provider.isOnDevice).toBe(true);
    expect(provider.dimensions).toBe(384);
  });

  it('propaga el fallo de la sesión como error del resultado', async () => {
    const provider = new OnnxEmbeddingProvider(
      {
        inputNames: session.inputNames,
        run: async () => {
          throw new Error('sesión cerrada');
        },
      },
      VOCABULARY,
      { dimensions: 2 },
    );
    const result = await provider.embed('uno');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.message).toBe('sesión cerrada');
    }
  });
});
