import { ProcessingPolicyHolder } from '@socracia/core';

import { RemoteEmbeddingProvider } from '../services/remoteEmbedding';

const conPermiso = new ProcessingPolicyHolder({ mode: 'allow-cloud' });
const sinPermiso = new ProcessingPolicyHolder({ mode: 'local-only' });

function proveedor(
  overrides: Partial<ConstructorParameters<typeof RemoteEmbeddingProvider>[0]> = {},
): RemoteEmbeddingProvider {
  return new RemoteEmbeddingProvider({
    baseUrl: 'https://api.ejemplo',
    loadToken: async () => 'token-1',
    policy: conPermiso,
    ...overrides,
  });
}

describe('RemoteEmbeddingProvider', () => {
  it('no llama al servidor sin permiso de nube', async () => {
    const fetchImpl = jest.fn();
    const provider = proveedor({ policy: sinPermiso, fetchImpl });

    const result = await provider.embedBatch(['hola']);

    expect(result.ok).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('no llama al servidor sin sesión', async () => {
    const fetchImpl = jest.fn();
    const provider = proveedor({ loadToken: async () => null, fetchImpl });

    const result = await provider.embedBatch(['hola']);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.message).toMatch(/iniciar sesión/i);
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('envía los textos con el token y devuelve los vectores', async () => {
    const fetchImpl = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ vectors: [new Array(768).fill(0.5)] }),
    })) as unknown as typeof fetch;
    const provider = proveedor({ fetchImpl });

    const result = await provider.embedBatch(['hola']);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value[0]).toHaveLength(768);
    }
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://api.ejemplo/embed',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer token-1' }),
      }),
    );
  });

  it('rechaza vectores con una dimensión distinta a la esperada', async () => {
    const fetchImpl = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ vectors: [[0.1, 0.2]] }),
    })) as unknown as typeof fetch;

    const result = await proveedor({ fetchImpl }).embedBatch(['hola']);

    expect(result.ok).toBe(false);
  });

  it('informa del código de error del servidor', async () => {
    const fetchImpl = jest.fn(async () => ({
      ok: false,
      status: 503,
      json: async () => ({}),
    })) as unknown as typeof fetch;

    const result = await proveedor({ fetchImpl }).embedBatch(['hola']);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.message).toContain('503');
    }
  });
});
