import {
  formatModelBytes,
  SEMANTIC_MODEL,
  SEMANTIC_MODEL_BYTES,
  SemanticModelManager,
  type ModelStoragePort,
  type SemanticModelState,
} from '../services/semanticModel';
import { parseVocabulary, serializeVocabulary } from '../services/semanticEmbedding';

/** Sistema de archivos en memoria con descargas de tamaño controlado. */
class FakeStorage implements ModelStoragePort {
  public readonly files = new Map<string, string>();
  public readonly sizes = new Map<string, number>();
  public readonly downloads: string[] = [];
  public truncated = false;

  public async ensureDirectory(): Promise<void> {}

  public async size(path: string): Promise<number | null> {
    return this.sizes.has(path) ? (this.sizes.get(path) as number) : null;
  }

  public async download(url: string, path: string): Promise<void> {
    this.downloads.push(url);
    const spec = SEMANTIC_MODEL.files.find((file) => url === file.url);
    if (!spec) {
      throw new Error(`URL desconocida: ${url}`);
    }
    const written = this.truncated ? spec.bytes - 1 : spec.bytes;
    this.sizes.set(path, written);
    this.files.set(path, 'x');
  }

  public async remove(path: string): Promise<void> {
    this.sizes.delete(path);
    this.files.delete(path);
  }

  public async removeDirectory(path: string): Promise<void> {
    for (const key of [...this.sizes.keys()]) {
      if (key.startsWith(path)) {
        this.sizes.delete(key);
        this.files.delete(key);
      }
    }
  }

  public async readText(path: string): Promise<string> {
    const content = this.files.get(path);
    if (content === undefined) {
      throw new Error(`no existe: ${path}`);
    }
    return content;
  }

  public async writeText(path: string, text: string): Promise<void> {
    this.files.set(path, text);
    this.sizes.set(path, text.length);
  }
}

describe('gestor del modelo semántico', () => {
  const makeManager = (storage: FakeStorage): SemanticModelManager =>
    new SemanticModelManager(storage, '/docs');

  it('informa de que no está instalado cuando no hay archivos', async () => {
    const manager = makeManager(new FakeStorage());
    expect(await manager.status()).toEqual({ kind: 'ausente' });
  });

  it('descarga los tres archivos y queda listo', async () => {
    const storage = new FakeStorage();
    const manager = makeManager(storage);
    const states: SemanticModelState[] = [];
    const result = await manager.download((state) => states.push(state));

    expect(result.ok).toBe(true);
    expect(await manager.status()).toEqual({ kind: 'listo' });
    expect(storage.downloads).toHaveLength(SEMANTIC_MODEL.files.length);
    expect(states.at(-1)).toEqual({ kind: 'listo' });
  });

  it('reanuda sin volver a descargar lo que ya estaba completo', async () => {
    const storage = new FakeStorage();
    const manager = makeManager(storage);
    await manager.download();
    storage.downloads.length = 0;

    await manager.download();
    expect(storage.downloads).toHaveLength(0);
  });

  it('detecta una descarga truncada y la rechaza', async () => {
    const storage = new FakeStorage();
    storage.truncated = true;
    const result = await makeManager(storage).download();

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('tamano-incorrecto');
    }
  });

  it('informa de un estado incompleto con los archivos que faltan', async () => {
    const storage = new FakeStorage();
    const manager = makeManager(storage);
    await manager.download();
    await storage.remove(manager.pathOf(SEMANTIC_MODEL.files[0]!.name));

    const state = await manager.status();
    expect(state.kind).toBe('incompleto');
    if (state.kind === 'incompleto') {
      expect(state.missing).toEqual([SEMANTIC_MODEL.files[0]!.name]);
    }
  });

  it('borra el modelo del dispositivo', async () => {
    const storage = new FakeStorage();
    const manager = makeManager(storage);
    await manager.download();
    await manager.remove();

    expect(await manager.status()).toEqual({ kind: 'ausente' });
  });

  it('publica el tamaño total y lo formatea en español', () => {
    expect(formatModelBytes(SEMANTIC_MODEL_BYTES)).toBe('129,1 MB');
  });
});

describe('vocabulario compacto', () => {
  it('conserva piezas, puntuaciones e identificadores al serializar', () => {
    const original = {
      scores: new Map([
        ['<unk>', 0],
        ['\u2581recurso', -1.5],
      ]),
      ids: new Map([
        ['<unk>', 0],
        ['\u2581recurso', 7],
      ]),
      unkId: 0,
      maxPieceLength: 8,
    };

    const restored = parseVocabulary(serializeVocabulary(original));

    expect(restored.ids.get('\u2581recurso')).toBe(7);
    expect(restored.scores.get('\u2581recurso')).toBe(-1.5);
    expect(restored.unkId).toBe(0);
    expect(restored.maxPieceLength).toBe(8);
  });

  it('ignora líneas corruptas sin perder el resto', () => {
    const restored = parseVocabulary('basura\n-1\t5\t\u2581de\n');
    expect(restored.ids.size).toBe(1);
    expect(restored.ids.get('\u2581de')).toBe(5);
  });
});
