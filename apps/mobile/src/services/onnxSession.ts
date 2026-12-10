import { Platform } from 'react-native';

import type * as Ort from 'onnxruntime-react-native';

import type { EmbeddingSession, TensorLike } from '@socracia/core';

type OrtModule = typeof Ort;

/**
 * En Android el paquete no está enlazado (D-086): pedirlo no es un fallo
 * recuperable. React Native reporta como fatal cualquier excepción lanzada
 * mientras se carga un módulo, aunque quien llama la tenga entre `try` y
 * `catch`, así que la única defensa es no pedirlo.
 */
const ENLAZADO = Platform.OS !== 'android';

let cargado: OrtModule | null = null;

/**
 * Carga el binding nativo la primera vez que hace falta.
 *
 * `onnxruntime-react-native` ejecuta `NativeModules.Onnxruntime.install()` al
 * importarse: si el módulo no está registrado, esa línea lanza y React Native
 * la da por fatal. Cargarlo bajo demanda evita que el arranque dependa de él.
 */
function moduloOrt(): OrtModule | null {
  if (!ENLAZADO) {
    return null;
  }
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
    return typeof moduloOrt()?.InferenceSession?.create === 'function';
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
  if (!ort) {
    throw new Error('El motor ONNX no está enlazado en esta plataforma.');
  }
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
