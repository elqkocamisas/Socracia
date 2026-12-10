import type * as Ort from 'onnxruntime-react-native';

import type { EmbeddingSession, TensorLike } from '@socracia/core';

type OrtModule = typeof Ort;

let cargado: OrtModule | null = null;

/**
 * Carga el binding nativo la primera vez que hace falta.
 *
 * `onnxruntime-react-native` ejecuta `NativeModules.Onnxruntime.install()` al
 * importarse. Si el módulo nativo no está registrado en el dispositivo, esa
 * línea lanza y, al estar en el grafo de importaciones de `App.tsx`, tumbaba la
 * app antes de pintar la primera pantalla. Cargándolo bajo demanda, el fallo
 * queda dentro del `try` de `loadSemanticProvider` y la app sigue con la
 * recuperación léxica.
 */
function moduloOrt(): OrtModule {
  if (cargado) {
    return cargado;
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  cargado = require('onnxruntime-react-native') as OrtModule;
  return cargado;
}

/** `true` si el dispositivo puede ejecutar el modelo semántico. */
export function onnxRuntimeDisponible(): boolean {
  try {
    return typeof moduloOrt().InferenceSession?.create === 'function';
  } catch {
    return false;
  }
}

/**
 * Sesión ONNX sobre el motor nativo del dispositivo.
 *
 * El modelo declara sus entradas como `int64`, así que los identificadores se
 * envían como `BigInt64Array`; enviarlos como `int32` hace fallar la sesión con
 * un error de tipo que no explica nada. Las salidas se convierten al tipo
 * neutro `TensorLike` para que el resto del cálculo no dependa de ONNX.
 */
export async function createOnnxSession(modelPath: string): Promise<EmbeddingSession> {
  const ort = moduloOrt();
  const session = await ort.InferenceSession.create(modelPath);

  return {
    inputNames: session.inputNames,
    async run(feeds: Record<string, TensorLike>): Promise<Record<string, TensorLike>> {
      const tensors: Record<string, Ort.Tensor> = {};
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
