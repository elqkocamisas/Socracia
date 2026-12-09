import * as ort from 'onnxruntime-react-native';

import type { EmbeddingSession, TensorLike } from '@socracia/core';

/**
 * Sesión ONNX sobre el motor nativo del dispositivo.
 *
 * El modelo declara sus entradas como `int64`, así que los identificadores se
 * envían como `BigInt64Array`; enviarlos como `int32` hace fallar la sesión con
 * un error de tipo que no explica nada. Las salidas se convierten al tipo
 * neutro `TensorLike` para que el resto del cálculo no dependa de ONNX.
 */
export async function createOnnxSession(modelPath: string): Promise<EmbeddingSession> {
  const session = await ort.InferenceSession.create(modelPath);

  return {
    inputNames: session.inputNames,
    async run(feeds: Record<string, TensorLike>): Promise<Record<string, TensorLike>> {
      const tensors: Record<string, ort.Tensor> = {};
      for (const [name, tensor] of Object.entries(feeds)) {
        tensors[name] = new ort.Tensor(
          'int64',
          BigInt64Array.from(Array.from(tensor.data), (value) => BigInt(Math.trunc(value))),
          [...tensor.dims],
        );
      }

      const outputs = await session.run(tensors);
      const result: Record<string, TensorLike> = {};
      for (const [name, tensor] of Object.entries(outputs)) {
        result[name] = {
          data: tensor.data as unknown as ArrayLike<number>,
          dims: tensor.dims,
        };
      }
      return result;
    },
  };
}
