/**
 * Rotación entre proveedores equivalentes.
 *
 * El nivel gratuito de un proveedor limita la cuota **por modelo**, así que una
 * sola sesión de estudio —o una suite de evals— puede agotar el modelo principal
 * y dejar sin servicio tareas que sí tienen alternativa. Este adaptador intenta
 * el siguiente modelo solo cuando el fallo es de uno que otro modelo podría
 * evitar (cuota, disponibilidad, red); un fallo de credencial o de
 * consentimiento es global y se devuelve de inmediato.
 *
 * Implementa el mismo puerto que un proveedor crudo, así que se puede envolver
 * con `ResilientLlmProvider` sin que el resto del motor lo distinga.
 */

import type { Result } from '../result';
import type { LlmCompletion, LlmCompletionRequest, LlmError, LlmProvider } from './types';

/** `true` si otro modelo podría atender la petición. */
export function isRotatableError(error: LlmError): boolean {
  // `no-configurado` (clave rechazada) y `sin-consentimiento` son condiciones
  // del servidor o del usuario, no del modelo: rotar solo multiplicaría la espera.
  return error.code !== 'no-configurado' && error.code !== 'sin-consentimiento';
}

/** Proveedor que recorre una lista en orden hasta obtener una respuesta válida. */
export class RotatingLlmProvider implements LlmProvider {
  public readonly id = 'rotating';
  /** Modelo principal; el primero de la lista. */
  public readonly model: string;

  public constructor(private readonly providers: readonly LlmProvider[]) {
    const primary = providers[0];
    if (!primary) {
      // Es un error de composición, no una condición de ejecución.
      throw new Error('RotatingLlmProvider exige al menos un proveedor.');
    }
    this.model = primary.model;
  }

  public async complete(request: LlmCompletionRequest): Promise<Result<LlmCompletion, LlmError>> {
    let last: Result<LlmCompletion, LlmError> | null = null;
    for (const provider of this.providers) {
      const attempt = await provider.complete(request);
      if (attempt.ok) {
        return attempt;
      }
      last = attempt;
      if (!isRotatableError(attempt.error)) {
        return attempt;
      }
    }
    // `providers` nunca está vacío: el constructor lo impide.
    return last as Result<LlmCompletion, LlmError>;
  }
}
