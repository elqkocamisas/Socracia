import { createEmbeddingService } from '../embeddings';
import { AuthService } from '../auth';
import { createApiServer } from '../server';
import { InMemoryProgressStore } from '../store';
import { register, startApi } from './helpers/apiHarness';

describe('POST /embed', () => {
  const embeddings = {
    model: 'modelo-de-prueba',
    dimensions: 3,
    embed: async (texts: readonly string[]) => ({
      ok: true as const,
      value: texts.map(() => [0.1, 0.2, 0.3]),
    }),
  };

  it('devuelve un vector por texto cuando hay sesión', async () => {
    const api = await startApi(
      createApiServer({
        auth: new AuthService(),
        store: new InMemoryProgressStore(),
        embeddings,
      }),
    );
    const { token } = await register(api.baseUrl, 'embeddings@ejemplo.com');

    const response = await fetch(`${api.baseUrl}/embed`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ texts: ['uno', 'dos'] }),
    });
    const body = (await response.json()) as { vectors: number[][]; model: string };

    expect(response.status).toBe(200);
    expect(body.model).toBe('modelo-de-prueba');
    expect(body.vectors).toHaveLength(2);
    await api.close();
  });

  it('exige sesión: es un recurso con coste', async () => {
    const api = await startApi(
      createApiServer({
        auth: new AuthService(),
        store: new InMemoryProgressStore(),
        embeddings,
      }),
    );

    const response = await fetch(`${api.baseUrl}/embed`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ texts: ['uno'] }),
    });

    expect(response.status).toBe(401);
    await api.close();
  });

  it('rechaza lotes vacíos o desmedidos', async () => {
    const api = await startApi(
      createApiServer({
        auth: new AuthService(),
        store: new InMemoryProgressStore(),
        embeddings,
      }),
    );
    const { token } = await register(api.baseUrl, 'limites@ejemplo.com');

    const response = await fetch(`${api.baseUrl}/embed`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ texts: [] }),
    });

    expect(response.status).toBe(400);
    await api.close();
  });

  it('responde 503 sin proveedor configurado', async () => {
    const api = await startApi(
      createApiServer({ auth: new AuthService(), store: new InMemoryProgressStore() }),
    );
    const { token } = await register(api.baseUrl, 'sin-proveedor@ejemplo.com');

    const response = await fetch(`${api.baseUrl}/embed`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ texts: ['uno'] }),
    });

    expect(response.status).toBe(503);
    await api.close();
  });
});

describe('createEmbeddingService', () => {
  it('sin clave no hay servicio', () => {
    expect(createEmbeddingService({})).toBeNull();
  });

  it('llama al endpoint de embeddings y devuelve los vectores en orden', async () => {
    const calls: { url: string; body: unknown; auth: string | null }[] = [];
    const fakeFetch = (async (url: string, init: RequestInit) => {
      calls.push({
        url: String(url),
        body: JSON.parse(String(init.body)),
        auth: (init.headers as Record<string, string>).Authorization ?? null,
      });
      return {
        ok: true,
        status: 200,
        json: async () => ({ data: [{ embedding: [1, 2] }, { embedding: [3, 4] }] }),
      };
    }) as unknown as typeof fetch;

    const service = createEmbeddingService({ GEMINI_API_KEY: 'clave' }, fakeFetch);
    const result = await service?.embed(['a', 'b']);

    expect(result?.ok).toBe(true);
    if (result?.ok) {
      expect(result.value).toEqual([
        [1, 2],
        [3, 4],
      ]);
    }
    expect(calls[0]?.auth).toBe('Bearer clave');
    expect(calls[0]?.body).toMatchObject({ input: ['a', 'b'] });
  });

  it('una respuesta incompleta es un fallo, no un vector vacío', async () => {
    const fakeFetch = (async () => ({
      ok: true,
      status: 200,
      json: async () => ({ data: [{ embedding: [1, 2] }] }),
    })) as unknown as typeof fetch;

    const service = createEmbeddingService({ GEMINI_API_KEY: 'clave' }, fakeFetch);
    const result = await service?.embed(['a', 'b']);

    expect(result?.ok).toBe(false);
  });
});
