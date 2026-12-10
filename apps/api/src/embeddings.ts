/**
 * Embeddings del servidor para probar la recuperación semántica en el móvil.
 *
 * El modelo on-device no puede cargarse en Android (D-089), así que la única
 * vía para medir la calidad semántica en el teléfono es calcular los vectores
 * en el backend. Se usa la capa compatible con OpenAI de Gemini, la misma que
 * ya sirve el resto de rutas, para no añadir otro cliente ni cargar un modelo
 * de 118 MB en el plan gratuito.
 *
 * La ruta es opcional y opt-in en el cliente: sin sesión y sin permiso de
 * procesamiento en nube, la app no la llama y sigue con la recuperación léxica.
 */

import { err, ok, type Result } from '@socracia/core';

/** Endpoint de embeddings en el dialecto OpenAI de Gemini. */
export const GEMINI_OPENAI_EMBEDDINGS_URL =
  'https://generativelanguage.googleapis.com/v1beta/openai/embeddings';

/** Modelo por defecto; se puede cambiar con `GEMINI_EMBEDDING_MODEL`. */
export const DEFAULT_EMBEDDING_MODEL = 'text-embedding-004';

/** Dimensión de `text-embedding-004`. */
export const DEFAULT_EMBEDDING_DIMENSIONS = 768;

/** Tope de textos por llamada: el índice de un documento se envía por lotes. */
export const MAX_EMBEDDING_TEXTS = 32;

/** Tope de caracteres por texto: un fragmento de temario ronda 1 000. */
export const MAX_EMBEDDING_CHARS = 8_000;

/** Servicio de embeddings; `null` cuando no hay clave configurada. */
export interface EmbeddingService {
  readonly model: string;
  readonly dimensions: number;
  embed(texts: readonly string[]): Promise<Result<number[][]>>;
}

/**
 * Construye el servicio a partir del entorno.
 *
 * Devuelve `null` sin `GEMINI_API_KEY`: la ruta responde 503 y la app se queda
 * con la recuperación léxica, que es el comportamiento por defecto.
 */
export function createEmbeddingService(
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch,
): EmbeddingService | null {
  const apiKey = env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }
  const model = env.GEMINI_EMBEDDING_MODEL ?? DEFAULT_EMBEDDING_MODEL;
  const dimensions = Number(env.GEMINI_EMBEDDING_DIMENSIONS ?? DEFAULT_EMBEDDING_DIMENSIONS);

  return {
    model,
    dimensions,
    async embed(texts: readonly string[]): Promise<Result<number[][]>> {
      try {
        const response = await fetchImpl(GEMINI_OPENAI_EMBEDDINGS_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({ model, input: texts }),
        });
        if (!response.ok) {
          return err(new Error(`El proveedor de embeddings respondió ${response.status}.`));
        }
        const body = (await response.json()) as { data?: { embedding?: number[] }[] };
        const vectors = (body.data ?? []).map((item) => item.embedding ?? []);
        // Una respuesta incompleta corrompería el índice: se trata como fallo.
        if (vectors.length !== texts.length || vectors.some((vector) => vector.length === 0)) {
          return err(new Error('El proveedor de embeddings devolvió una respuesta incompleta.'));
        }
        return ok(vectors);
      } catch (error) {
        return err(error instanceof Error ? error : new Error(String(error)));
      }
    },
  };
}
