/**
 * Modelos del proveedor semántico, compartidos por todas las rutas del backend.
 *
 * El nivel gratuito de Gemini limita la cuota **por modelo**, así que tanto
 * `/mayeutic/*` como `/llm/complete` necesitan la misma lista ordenada: el
 * primero es el principal y los demás solo se usan si aquel agota cuota o no
 * está disponible. Tenerla en un solo sitio evita que una ruta rote y la otra no.
 */

/**
 * Modelo gratuito por defecto. `gemini-3.8-flash` quedó fuera: en el nivel
 * gratuito devuelve 503 («high demand») de forma sistemática. `gemini-3.6-flash`
 * responde, respeta el esquema de salida y su cuota gratuita es suficiente.
 */
export const DEFAULT_MODEL = 'gemini-3.6-flash';

/** Modelos de respaldo por defecto, en orden de preferencia. */
export const DEFAULT_FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];

/**
 * Resuelve la lista de modelos: principal primero, respaldos después y sin
 * duplicados. Se configura con `GEMINI_MODEL` (principal) y `GEMINI_MODELS`
 * (lista separada por comas); sin esta última se usan los respaldos por defecto.
 */
export function resolveModels(env: NodeJS.ProcessEnv = process.env): string[] {
  const primary = env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
  const configured = (env.GEMINI_MODELS ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name.length > 0);
  const fallbacks = configured.length > 0 ? configured : DEFAULT_FALLBACK_MODELS;
  return [...new Set([primary, ...fallbacks])];
}
