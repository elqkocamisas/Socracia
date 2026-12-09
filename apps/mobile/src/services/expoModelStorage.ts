import { Directory, File, Paths } from 'expo-file-system';

import type { ModelStoragePort } from './semanticModel';

/**
 * Directorio de documentos de la app; ahí vive el modelo descargado.
 *
 * En web `Paths.document` no existe: se degrada a cadena vacía y el gestor
 * informa de que el modelo no está instalado, que es la verdad en esa
 * plataforma.
 */
export const MODEL_BASE_DIRECTORY = ((): string => {
  try {
    return Paths.document.uri.replace(/\/$/, '');
  } catch {
    return '';
  }
})();

/**
 * Almacenamiento del modelo sobre `expo-file-system`.
 *
 * La descarga escribe directamente en el destino. En Android, si se corta a
 * medias, queda un archivo parcial: el gestor compara tamaños antes de dar el
 * modelo por bueno, así que un archivo truncado se vuelve a pedir en lugar de
 * intentar cargarse.
 */
export class ExpoModelStorage implements ModelStoragePort {
  public async ensureDirectory(path: string): Promise<void> {
    const directory = new Directory(path);
    if (!directory.exists) {
      directory.create({ intermediates: true, idempotent: true });
    }
  }

  public async size(path: string): Promise<number | null> {
    const file = new File(path);
    if (!file.exists) {
      return null;
    }
    return file.size;
  }

  public async download(url: string, path: string): Promise<void> {
    const target = new File(path);
    if (target.exists) {
      target.delete();
    }
    await File.downloadFileAsync(url, target);
  }

  public async remove(path: string): Promise<void> {
    const file = new File(path);
    if (file.exists) {
      file.delete();
    }
  }

  public async removeDirectory(path: string): Promise<void> {
    const directory = new Directory(path);
    if (directory.exists) {
      directory.delete();
    }
  }

  public async readText(path: string): Promise<string> {
    return new File(path).text();
  }

  public async writeText(path: string, text: string): Promise<void> {
    const file = new File(path);
    if (!file.exists) {
      file.create();
    }
    await file.write(text);
  }
}
