import { File, Paths } from 'expo-file-system';

/**
 * Ajustes que solo existen en el banco de pruebas.
 *
 * Permiten cambiar de backend y apagar la red sin recompilar, que es lo que
 * hace falta para probar el motor contra un servidor local, contra el de
 * producción o sin ninguno. En el canal de producción no se leen ni se ofrecen.
 */
export interface TestSettings {
  /** URL del backend; `null` significa «la compilada por defecto». */
  readonly apiBaseUrl: string | null;
  /** `true` fuerza el modo local: nada sale del dispositivo. */
  readonly offline: boolean;
  /**
   * `true` calcula los embeddings en el backend cuando hay sesión y permiso de
   * nube (D-089). Apagado por defecto: es una prueba, no el comportamiento de
   * producción.
   */
  readonly remoteEmbeddings: boolean;
}

export const DEFAULT_TEST_SETTINGS: TestSettings = {
  apiBaseUrl: null,
  offline: false,
  remoteEmbeddings: false,
};

/** Resultado de validar lo que el usuario escribió en el campo de URL. */
export type ApiBaseUrlParse =
  | { readonly ok: true; readonly value: string | null }
  | { readonly ok: false; readonly reason: string };

/**
 * Valida una URL de backend.
 *
 * Vacío es válido y significa «volver a la de la compilación»: borrar el campo
 * tiene que servir para deshacer un cambio, no para dejar la app sin backend.
 */
export function parseApiBaseUrl(input: string): ApiBaseUrlParse {
  const trimmed = input.trim();
  if (trimmed.length === 0) {
    return { ok: true, value: null };
  }
  if (!/^https?:\/\/[^\s/]+/i.test(trimmed)) {
    return { ok: false, reason: 'La dirección debe empezar por http:// o https://' };
  }
  return { ok: true, value: trimmed.replace(/\/+$/, '') };
}

/** Lee los ajustes de un JSON guardado, tolerando archivos corruptos o ausentes. */
export function parseTestSettings(raw: string | null): TestSettings {
  if (raw === null) {
    return DEFAULT_TEST_SETTINGS;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      return DEFAULT_TEST_SETTINGS;
    }
    const record = parsed as Record<string, unknown>;
    const url = typeof record.apiBaseUrl === 'string' ? parseApiBaseUrl(record.apiBaseUrl) : null;
    return {
      apiBaseUrl: url?.ok ? url.value : null,
      offline: record.offline === true,
      remoteEmbeddings: record.remoteEmbeddings === true,
    };
  } catch {
    return DEFAULT_TEST_SETTINGS;
  }
}

/** Persistencia de los ajustes de prueba. */
export interface TestSettingsStore {
  load(): Promise<TestSettings>;
  save(next: TestSettings): Promise<void>;
}

/** Implementación en memoria, para pruebas y para plataformas sin disco. */
export class InMemoryTestSettingsStore implements TestSettingsStore {
  private settings: TestSettings = DEFAULT_TEST_SETTINGS;

  public async load(): Promise<TestSettings> {
    return this.settings;
  }

  public async save(next: TestSettings): Promise<void> {
    this.settings = next;
  }
}

/** Ruta del archivo de ajustes dentro del directorio de documentos. */
export function testSettingsPath(baseDirectory: string): string {
  return `${baseDirectory.replace(/\/$/, '')}/test-settings.json`;
}

/**
 * Implementación sobre un archivo JSON.
 *
 * Se guarda fuera de la base de datos a propósito: los ajustes deciden con qué
 * backend se abre la base y cómo se arranca el motor, así que tienen que poder
 * leerse antes de que exista la base.
 */
export class FileTestSettingsStore implements TestSettingsStore {
  public constructor(private readonly path: string) {}

  public async load(): Promise<TestSettings> {
    if (this.path.length === 0) {
      return DEFAULT_TEST_SETTINGS;
    }
    try {
      const file = new File(this.path);
      if (!file.exists) {
        return DEFAULT_TEST_SETTINGS;
      }
      return parseTestSettings(await file.text());
    } catch {
      return DEFAULT_TEST_SETTINGS;
    }
  }

  public async save(next: TestSettings): Promise<void> {
    if (this.path.length === 0) {
      return;
    }
    const file = new File(this.path);
    file.write(JSON.stringify(next));
  }
}

/** Almacén por defecto del canal de pruebas. */
export function createTestSettingsStore(baseDirectory: string): TestSettingsStore {
  if (baseDirectory.length === 0) {
    return new InMemoryTestSettingsStore();
  }
  return new FileTestSettingsStore(testSettingsPath(baseDirectory));
}

/** Ruta absoluta del archivo de ajustes en este dispositivo (para mostrarla). */
export function defaultTestSettingsPath(): string {
  try {
    return testSettingsPath(Paths.document.uri);
  } catch {
    return '';
  }
}
