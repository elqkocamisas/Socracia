/**
 * Embeddings calculados en el backend.
 *
 * El modelo on-device no puede cargarse en Android (D-089), así que la
 * recuperación semántica en el teléfono pasa por el servidor. Se implementa
 * detrás de `EmbeddingProvider`, igual que el proveedor ONNX: cambiar de uno a
 * otro no toca el motor mayéutico ni el almacén vectorial.
 *
 * Solo se usa con sesión iniciada y con el permiso de procesamiento en nube
 * concedido; en cualquier otro caso devuelve un error y la app sigue con la
 * recuperación léxica. No se envuelve en `FallbackEmbeddingProvider` a
 * propósito: mezclar dimensiones a mitad de índice rompería la búsqueda.
 */

import {
  allowsCloudProcessing,
  err,
  ok,
  type EmbeddingProvider,
  type ProcessingPolicyHolder,
  type Result,
} from '@socracia/core';

/** Dimensión de `text-embedding-004`, el modelo por defecto del servidor. */
export const REMOTE_EMBEDDING_DIMENSIONS = 768;

export interface RemoteEmbeddingOptions {
  readonly baseUrl: string;
  readonly loadToken: () => Promise<string | null>;
  readonly policy: ProcessingPolicyHolder;
  readonly dimensions?: number;
  readonly fetchImpl?: typeof fetch;
}

export class RemoteEmbeddingProvider implements EmbeddingProvider {
  public readonly id = 'backend-remote';
  public readonly dimensions: number;
  public readonly isOnDevice = false;

  private readonly baseUrl: string;
  private readonly loadToken: () => Promise<string | null>;
  private readonly policy: ProcessingPolicyHolder;
  private readonly fetchImpl: typeof fetch;

  public constructor(options: RemoteEmbeddingOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.dimensions = options.dimensions ?? REMOTE_EMBEDDING_DIMENSIONS;
    this.loadToken = options.loadToken;
    this.policy = options.policy;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  public async embed(text: string): Promise<Result<number[]>> {
    const batch = await this.embedBatch([text]);
    if (!batch.ok) {
      return batch;
    }
    return ok(batch.value[0] as number[]);
  }

  public async embedBatch(texts: readonly string[]): Promise<Result<number[][]>> {
    if (texts.length === 0) {
      return ok([]);
    }
    if (!allowsCloudProcessing(this.policy.current())) {
      return err(new Error('El procesamiento en nube no está permitido en este momento.'));
    }
    const token = await this.loadToken();
    if (!token) {
      return err(new Error('Hace falta iniciar sesión para calcular embeddings en el servidor.'));
    }

    try {
      const response = await this.fetchImpl(`${this.baseUrl}/embed`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ texts }),
      });
      if (!response.ok) {
        return err(new Error(`El servidor respondió ${response.status} al calcular embeddings.`));
      }
      const body = (await response.json()) as { vectors?: number[][] };
      const vectors = body.vectors ?? [];
      if (vectors.length !== texts.length || vectors.some((vector) => vector.length !== this.dimensions)) {
        return err(new Error('El servidor devolvió embeddings con una forma inesperada.'));
      }
      return ok(vectors);
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }
}
