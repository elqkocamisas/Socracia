import {
  DEFAULT_TEST_SETTINGS,
  InMemoryTestSettingsStore,
  parseApiBaseUrl,
  parseTestSettings,
  testSettingsPath,
} from '../services/testSettings';

describe('validación del backend de pruebas', () => {
  it('acepta una URL http y quita la barra final', () => {
    expect(parseApiBaseUrl('http://192.168.1.10:8787/')).toEqual({
      ok: true,
      value: 'http://192.168.1.10:8787',
    });
  });

  it('acepta https', () => {
    expect(parseApiBaseUrl(' https://socracia.onrender.com ')).toEqual({
      ok: true,
      value: 'https://socracia.onrender.com',
    });
  });

  it('interpreta el campo vacío como «la URL de la compilación»', () => {
    expect(parseApiBaseUrl('   ')).toEqual({ ok: true, value: null });
  });

  it('rechaza lo que no es una URL', () => {
    const result = parseApiBaseUrl('socracia.onrender.com');
    expect(result.ok).toBe(false);
  });

  it('rechaza otros esquemas', () => {
    expect(parseApiBaseUrl('ftp://servidor').ok).toBe(false);
  });
});

describe('lectura de los ajustes guardados', () => {
  it('devuelve los valores por defecto si no hay archivo', () => {
    expect(parseTestSettings(null)).toEqual(DEFAULT_TEST_SETTINGS);
  });

  it('devuelve los valores por defecto si el JSON está roto', () => {
    expect(parseTestSettings('{no es json')).toEqual(DEFAULT_TEST_SETTINGS);
  });

  it('devuelve los valores por defecto si el JSON no es un objeto', () => {
    expect(parseTestSettings('42')).toEqual(DEFAULT_TEST_SETTINGS);
  });

  it('descarta una URL guardada que ya no es válida', () => {
    expect(parseTestSettings(JSON.stringify({ apiBaseUrl: 'sin esquema', offline: true }))).toEqual({
      apiBaseUrl: null,
      offline: true,
      remoteEmbeddings: false,
    });
  });

  it('conserva la URL y el modo local', () => {
    expect(
      parseTestSettings(JSON.stringify({ apiBaseUrl: 'http://10.0.2.2:8787', offline: true })),
    ).toEqual({ apiBaseUrl: 'http://10.0.2.2:8787', offline: true, remoteEmbeddings: false });
  });

  it('lee el interruptor de embeddings en el servidor', () => {
    expect(parseTestSettings(JSON.stringify({ remoteEmbeddings: true })).remoteEmbeddings).toBe(
      true,
    );
  });

  it('no considera offline un valor que no sea true', () => {
    expect(parseTestSettings(JSON.stringify({ offline: 'sí' })).offline).toBe(false);
  });
});

describe('almacén en memoria', () => {
  it('guarda y devuelve lo guardado', async () => {
    const store = new InMemoryTestSettingsStore();
    expect(await store.load()).toEqual(DEFAULT_TEST_SETTINGS);
    await store.save({ apiBaseUrl: 'http://localhost:8787', offline: true, remoteEmbeddings: true });
    expect(await store.load()).toEqual({
      apiBaseUrl: 'http://localhost:8787',
      offline: true,
      remoteEmbeddings: true,
    });
  });
});

describe('ruta del archivo de ajustes', () => {
  it('cuelga del directorio de documentos sin doble barra', () => {
    expect(testSettingsPath('file:///data/app/')).toBe('file:///data/app/test-settings.json');
  });
});
