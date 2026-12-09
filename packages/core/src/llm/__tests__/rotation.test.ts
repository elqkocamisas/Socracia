import { err, ok, type Result } from '../../result';
import { isRotatableError, RotatingLlmProvider } from '../rotation';
import type { LlmCompletion, LlmError, LlmProvider } from '../types';

const request = {
  system: 'sistema',
  user: 'datos',
  maxTokens: 100,
  temperature: 0,
  purpose: 'seguimiento' as const,
};

/** Proveedor guionizado: devuelve el resultado indicado y cuenta sus llamadas. */
class ScriptedProvider implements LlmProvider {
  public readonly id: string;
  public calls = 0;

  public constructor(
    public readonly model: string,
    private readonly outcome: LlmCompletion | LlmError,
  ) {
    this.id = `guion-${model}`;
  }

  public async complete(): Promise<Result<LlmCompletion, LlmError>> {
    this.calls += 1;
    if ('text' in this.outcome) {
      return ok(this.outcome);
    }
    return err(this.outcome);
  }
}

function completion(model: string): LlmCompletion {
  return { text: `respuesta de ${model}`, usage: { promptTokens: 1, completionTokens: 1 }, model };
}

describe('isRotatableError', () => {
  it('rota ante fallos que otro modelo puede evitar', () => {
    for (const code of [
      'cuota',
      'http',
      'red',
      'timeout',
      'respuesta-invalida',
      'circuito-abierto',
      'presupuesto-agotado',
    ] as const) {
      expect(isRotatableError({ code, message: code })).toBe(true);
    }
  });

  it('no rota ante fallos globales de credencial o consentimiento', () => {
    expect(isRotatableError({ code: 'no-configurado', message: '' })).toBe(false);
    expect(isRotatableError({ code: 'sin-consentimiento', message: '' })).toBe(false);
  });
});

describe('RotatingLlmProvider', () => {
  it('devuelve la primera respuesta válida sin llamar a los siguientes', async () => {
    const first = new ScriptedProvider('a', completion('a'));
    const second = new ScriptedProvider('b', completion('b'));
    const provider = new RotatingLlmProvider([first, second]);

    const result = await provider.complete(request);

    expect(result.ok && result.value.text).toBe('respuesta de a');
    expect(first.calls).toBe(1);
    expect(second.calls).toBe(0);
    expect(provider.model).toBe('a');
  });

  it('rota al siguiente modelo cuando el principal agota la cuota', async () => {
    const first = new ScriptedProvider('a', { code: 'cuota', message: 'sin cuota' });
    const second = new ScriptedProvider('b', completion('b'));
    const provider = new RotatingLlmProvider([first, second]);

    const result = await provider.complete(request);

    expect(result.ok && result.value.text).toBe('respuesta de b');
    expect(first.calls).toBe(1);
    expect(second.calls).toBe(1);
  });

  it('no rota cuando la credencial es rechazada: el fallo es global', async () => {
    const first = new ScriptedProvider('a', { code: 'no-configurado', message: 'clave' });
    const second = new ScriptedProvider('b', completion('b'));
    const provider = new RotatingLlmProvider([first, second]);

    const result = await provider.complete(request);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('no-configurado');
    }
    expect(second.calls).toBe(0);
  });

  it('devuelve el último fallo cuando todos los modelos fallan', async () => {
    const first = new ScriptedProvider('a', { code: 'cuota', message: 'a' });
    const second = new ScriptedProvider('b', { code: 'timeout', message: 'b' });
    const provider = new RotatingLlmProvider([first, second]);

    const result = await provider.complete(request);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toEqual({ code: 'timeout', message: 'b' });
    }
    expect(first.calls).toBe(1);
    expect(second.calls).toBe(1);
  });

  it('exige al menos un proveedor', () => {
    expect(() => new RotatingLlmProvider([])).toThrow(/al menos un proveedor/);
  });
});
