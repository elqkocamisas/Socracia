/**
 * Fábrica del proveedor de lenguaje del backend.
 *
 * El motor mayéutico con modelo necesita una ruta `/llm/complete` que sirva la
 * **repregunta** (`followUp`) y la **explicación** (`explainer`); sin ella, esas
 * dos tareas caen a las plantillas y el alumno nunca recibe el texto del modelo.
 * El proveedor semántico (`/mayeutic/*`) cubre la generación y la evaluación,
 * pero no estas dos.
 *
 * Se reutiliza `OpenAiCompatProvider` del núcleo en vez de escribir otro
 * adaptador: Gemini expone una capa compatible con la API de chat de OpenAI, así
 * que el mismo cliente sirve. La clave vive solo aquí, nunca en el móvil ni en el
 * bundle.
 *
 * La cuota gratuita es **por modelo**, así que la ruta rota entre varios igual
 * que `/mayeutic/*`: sin rotación, agotar un solo modelo dejaba la repregunta y
 * la explicación en 429 hasta el día siguiente.
 */

import {
  DEFAULT_RESILIENCE,
  OpenAiCompatProvider,
  ResilientLlmProvider,
  RotatingLlmProvider,
  type LlmProvider,
} from '@socracia/core';
import { resolveModels } from './models';

/** Endpoint OpenAI-compatible de Gemini (mismo dialecto que `/llm/complete`). */
export const GEMINI_OPENAI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai';

/** Corte por intento; la rotación evita esperar dos veces el mismo modelo. */
const PER_MODEL_TIMEOUT_MS = 10_000;

/**
 * Construye el proveedor de lenguaje a partir del entorno.
 *
 * Devuelve `null` si no hay `GEMINI_API_KEY`: la ruta responde 503 y la app cae
 * a su modo local, que es el comportamiento por defecto (D-043). Los modelos se
 * configuran con `GEMINI_MODEL` y `GEMINI_MODELS` (ver `models.ts`).
 */
export function createLlmProvider(
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch,
): LlmProvider | null {
  const apiKey = env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }
  const providers = resolveModels(env).map(
    (model) =>
      new OpenAiCompatProvider({
        baseUrl: GEMINI_OPENAI_BASE_URL,
        apiKey,
        model,
        fetchImpl,
        timeoutMs: PER_MODEL_TIMEOUT_MS,
      }),
  );
  // La resiliencia (reintentos, cortocircuito, presupuesto, caché) envuelve a la
  // rotación: así el presupuesto y la caché son del servicio, no de cada modelo,
  // y un reintento vuelve a recorrer la lista desde el principal.
  return new ResilientLlmProvider(new RotatingLlmProvider(providers), DEFAULT_RESILIENCE);
}
