import type { Result } from '../../result';
import { err, ok } from '../../result';
import type { EmbeddingProvider } from '../embeddings';
import { encode, type UnigramVocabulary } from './unigram';

/** Tensor de entrada o salida, independiente del motor de inferencia. */
export interface TensorLike {
  readonly data: ArrayLike<number>;
  readonly dims: readonly number[];
}

/**
 * Sesión de inferencia.
 *
 * Se declara como puerto para que el mismo código funcione con
 * `onnxruntime-node` en las pruebas y con `onnxruntime-react-native` en el
 * dispositivo: lo que se verifica en Node es exactamente lo que corre en el
 * móvil, salvo el enlace nativo.
 */
export interface EmbeddingSession {
  readonly inputNames: readonly string[];
  run(feeds: Record<string, TensorLike>): Promise<Record<string, TensorLike>>;
}

/** Opciones del proveedor. */
export interface OnnxEmbeddingOptions {
  /** Dimensiones del vector que produce el modelo. */
  readonly dimensions: number;
  /** Tokens máximos por fragmento. */
  readonly maxTokens?: number;
  /** Tamaño de lote en la inferencia. */
  readonly batchSize?: number;
}

/**
 * Embeddings semánticos calculados en el dispositivo con un modelo ONNX.
 *
 * Aplica la media de los vectores de token ponderada por la máscara de atención
 * —la agregación con la que se entrenó `paraphrase-multilingual-MiniLM-L12-v2`—
 * y normaliza el resultado, de modo que la similitud coseno sea comparable
 * entre fragmentos de distinta longitud.
 */
export class OnnxEmbeddingProvider implements EmbeddingProvider {
  public readonly id = 'onnx-minilm-multilingual';
  public readonly isOnDevice = true;

  public constructor(
    private readonly session: EmbeddingSession,
    private readonly vocabulary: UnigramVocabulary,
    private readonly options: OnnxEmbeddingOptions,
  ) {}

  public get dimensions(): number {
    return this.options.dimensions;
  }

  public async embed(text: string): Promise<Result<number[]>> {
    const batch = await this.embedBatch([text]);
    if (!batch.ok) {
      return batch;
    }
    return ok(batch.value[0] ?? []);
  }

  public async embedBatch(texts: readonly string[]): Promise<Result<number[][]>> {
    if (texts.length === 0) {
      return ok([]);
    }
    const batchSize = Math.max(1, this.options.batchSize ?? 8);
    const vectors: number[][] = [];

    try {
      for (let start = 0; start < texts.length; start += batchSize) {
        const slice = texts.slice(start, start + batchSize);
        vectors.push(...(await this.runBatch(slice)));
      }
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
    return ok(vectors);
  }

  private async runBatch(texts: readonly string[]): Promise<number[][]> {
    const tokenized = texts.map((text) =>
      encode(text, this.vocabulary, { maxTokens: this.options.maxTokens ?? 256 }),
    );
    const sequenceLength = Math.max(...tokenized.map((item) => item.inputIds.length));
    const batch = tokenized.length;

    const inputIds = new Int32Array(batch * sequenceLength);
    const attentionMask = new Int32Array(batch * sequenceLength);
    const tokenTypeIds = new Int32Array(batch * sequenceLength);

    tokenized.forEach((item, row) => {
      for (let column = 0; column < sequenceLength; column += 1) {
        const index = row * sequenceLength + column;
        inputIds[index] = item.inputIds[column] ?? 0;
        attentionMask[index] = item.attentionMask[column] ?? 0;
        tokenTypeIds[index] = item.tokenTypeIds[column] ?? 0;
      }
    });

    const outputs = await this.session.run({
      input_ids: { data: inputIds, dims: [batch, sequenceLength] },
      attention_mask: { data: attentionMask, dims: [batch, sequenceLength] },
      token_type_ids: { data: tokenTypeIds, dims: [batch, sequenceLength] },
    });

    const hidden = outputs.last_hidden_state ?? outputs.token_embeddings;
    if (!hidden) {
      throw new Error('La sesión no devolvió last_hidden_state.');
    }
    return meanPool(hidden, attentionMask, batch, sequenceLength);
  }
}

/**
 * Media ponderada por máscara de los vectores de token, con normalización L2.
 *
 * Se exporta para poder probar la aritmética sin cargar el modelo.
 */
export function meanPool(
  hidden: TensorLike,
  attentionMask: Int32Array,
  batch: number,
  sequenceLength: number,
): number[][] {
  const hiddenSize = hidden.dims[2] ?? 0;
  if (hiddenSize === 0) {
    throw new Error('Tensor de salida sin dimensión oculta.');
  }
  const vectors: number[][] = [];

  for (let row = 0; row < batch; row += 1) {
    const vector = new Array<number>(hiddenSize).fill(0);
    let counted = 0;
    for (let column = 0; column < sequenceLength; column += 1) {
      if ((attentionMask[row * sequenceLength + column] ?? 0) === 0) {
        continue;
      }
      counted += 1;
      const offset = (row * sequenceLength + column) * hiddenSize;
      for (let index = 0; index < hiddenSize; index += 1) {
        vector[index] = (vector[index] as number) + (hidden.data[offset + index] as number);
      }
    }
    if (counted > 0) {
      for (let index = 0; index < hiddenSize; index += 1) {
        vector[index] = (vector[index] as number) / counted;
      }
    }
    vectors.push(l2Normalize(vector));
  }
  return vectors;
}

/** Normaliza a norma unitaria; un vector nulo se devuelve tal cual. */
export function l2Normalize(vector: number[]): number[] {
  let sum = 0;
  for (const value of vector) {
    sum += value * value;
  }
  const norm = Math.sqrt(sum);
  if (norm === 0) {
    return vector;
  }
  return vector.map((value) => value / norm);
}
