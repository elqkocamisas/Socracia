import type { Result } from '@socracia/core';
import { err, ok } from '@socracia/core';

/**
 * Modelo semántico on-device.
 *
 * El APK no lleva los pesos: un modelo multilingüe cuantizado ocupa ~118 MB y
 * meterlo en el paquete triplicaría la descarga para quien nunca use el modo
 * semántico. Se descarga una sola vez al almacenamiento de la app y a partir de
 * ahí la inferencia ocurre en el dispositivo, sin red.
 *
 * Los tamaños están fijados y se verifican tras la descarga: una descarga
 * truncada produciría un modelo que falla al cargar, y es preferible detectarlo
 * aquí, con un mensaje claro, que al abrir la sesión de ONNX.
 */

/** Archivo del modelo. */
export interface ModelFileSpec {
  readonly name: string;
  readonly url: string;
  readonly bytes: number;
}

const MODEL_BASE =
  'https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2/resolve/main';

/** Especificación del modelo que usa la app. */
export const SEMANTIC_MODEL = {
  id: 'paraphrase-multilingual-MiniLM-L12-v2',
  label: 'Modelo semántico multilingüe',
  dimensions: 384,
  directoryName: 'embedding-model',
  files: [
    {
      name: 'model_quantized.onnx',
      url: `${MODEL_BASE}/onnx/model_quantized.onnx`,
      bytes: 118_308_126,
    },
    { name: 'tokenizer.json', url: `${MODEL_BASE}/tokenizer.json`, bytes: 17_082_913 },
    { name: 'config.json', url: `${MODEL_BASE}/config.json`, bytes: 673 },
  ] as readonly ModelFileSpec[],
} as const;

/** Total que ocupa el modelo en disco. */
export const SEMANTIC_MODEL_BYTES = SEMANTIC_MODEL.files.reduce(
  (total, file) => total + file.bytes,
  0,
);

/** Acceso al sistema de archivos, inyectable para poder probar el gestor. */
export interface ModelStoragePort {
  /** Crea el directorio si no existe. */
  ensureDirectory(path: string): Promise<void>;
  /** Tamaño en bytes, o `null` si el archivo no existe. */
  size(path: string): Promise<number | null>;
  /** Descarga `url` en `path`, informando del progreso acumulado. */
  download(url: string, path: string, onProgress?: (received: number) => void): Promise<void>;
  /** Borra un archivo concreto. */
  remove(path: string): Promise<void>;
  /** Lee un archivo de texto. */
  readText(path: string): Promise<string>;
  /** Escribe un archivo de texto. */
  writeText(path: string, text: string): Promise<void>;
  /** Borra el directorio del modelo. */
  removeDirectory(path: string): Promise<void>;
}

/** Estado del modelo en el dispositivo. */
export type SemanticModelState =
  | { readonly kind: 'ausente' }
  | { readonly kind: 'descargando'; readonly receivedBytes: number }
  | { readonly kind: 'listo' }
  | { readonly kind: 'incompleto'; readonly missing: readonly string[] }
  | { readonly kind: 'error'; readonly message: string };

/** Motivo de fallo de la descarga. */
export interface ModelError {
  readonly code: 'descarga-fallida' | 'tamano-incorrecto';
  readonly message: string;
}

/** Gestiona la descarga y el estado del modelo en el almacenamiento de la app. */
export class SemanticModelManager {
  public constructor(
    private readonly storage: ModelStoragePort,
    private readonly baseDirectory: string,
    private readonly spec: typeof SEMANTIC_MODEL = SEMANTIC_MODEL,
  ) {}

  /** Directorio donde viven los archivos del modelo. */
  public get directory(): string {
    return `${this.baseDirectory}/${this.spec.directoryName}`;
  }

  /** Ruta de un archivo del modelo. */
  public pathOf(name: string): string {
    return `${this.directory}/${name}`;
  }

  /** Comprueba qué archivos faltan o están truncados. */
  public async status(): Promise<SemanticModelState> {
    const missing: string[] = [];
    for (const file of this.spec.files) {
      const size = await this.storage.size(this.pathOf(file.name));
      if (size === null || size !== file.bytes) {
        missing.push(file.name);
      }
    }
    if (missing.length === 0) {
      return { kind: 'listo' };
    }
    if (missing.length === this.spec.files.length) {
      return { kind: 'ausente' };
    }
    return { kind: 'incompleto', missing };
  }

  /**
   * Descarga los archivos que falten.
   *
   * Es idempotente: repetir la llamada tras un corte reanuda solo lo que falta,
   * y un archivo con tamaño incorrecto se vuelve a pedir entero.
   */
  public async download(
    onProgress?: (state: SemanticModelState) => void,
  ): Promise<Result<void, ModelError>> {
    try {
      await this.storage.ensureDirectory(this.directory);
      let received = 0;
      for (const file of this.spec.files) {
        const target = this.pathOf(file.name);
        const size = await this.storage.size(target);
        if (size === file.bytes) {
          received += file.bytes;
          continue;
        }
        if (size !== null) {
          await this.storage.remove(target);
        }
        onProgress?.({ kind: 'descargando', receivedBytes: received });
        await this.storage.download(file.url, target, (partial) => {
          onProgress?.({ kind: 'descargando', receivedBytes: received + partial });
        });
        const written = await this.storage.size(target);
        if (written !== file.bytes) {
          return err<ModelError>({
            code: 'tamano-incorrecto',
            message: `La descarga de ${file.name} quedó incompleta. Vuelve a intentarlo con Wi-Fi.`,
          });
        }
        received += file.bytes;
      }
      onProgress?.({ kind: 'listo' });
      return ok(undefined);
    } catch (error) {
      return err<ModelError>({
        code: 'descarga-fallida',
        message:
          error instanceof Error
            ? `No se pudo descargar el modelo: ${error.message}`
            : 'No se pudo descargar el modelo.',
      });
    }
  }

  /** Borra el modelo del dispositivo. */
  public async remove(): Promise<void> {
    await this.storage.removeDirectory(this.directory);
  }
}

/** Formatea bytes como el resto de la app («135,2 MB»). */
export function formatModelBytes(bytes: number): string {
  const megabytes = bytes / (1024 * 1024);
  return `${megabytes.toFixed(1).replace('.', ',')} MB`;
}
