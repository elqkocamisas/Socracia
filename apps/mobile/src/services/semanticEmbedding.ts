import {
  OnnxEmbeddingProvider,
  vocabularyFromTokenizerJson,
  type EmbeddingProvider,
  type UnigramVocabulary,
} from '@socracia/core';

import { createOnnxSession } from './onnxSession';
import { SEMANTIC_MODEL, type ModelStoragePort, type SemanticModelManager } from './semanticModel';

/**
 * Vocabulario compacto.
 *
 * `tokenizer.json` pesa 17 MB y su árbol JSON ocupa varias veces eso en memoria
 * al parsearlo. En el dispositivo se convierte una sola vez en un archivo de
 * líneas «puntuación \t identificador \t pieza», que se lee en un parpadeo y no
 * dispara el pico de memoria del arranque.
 */
export const VOCABULARY_FILE = 'vocab.tsv';

/** Serializa el vocabulario al formato compacto. */
export function serializeVocabulary(vocabulary: UnigramVocabulary): string {
  const lines: string[] = [];
  for (const [piece, id] of vocabulary.ids) {
    lines.push(`${vocabulary.scores.get(piece) ?? 0}\t${id}\t${piece}`);
  }
  return lines.join('\n');
}

/** Reconstruye el vocabulario desde el formato compacto. */
export function parseVocabulary(serialized: string): UnigramVocabulary {
  const scores = new Map<string, number>();
  const ids = new Map<string, number>();
  let maxPieceLength = 0;

  for (const line of serialized.split('\n')) {
    if (line.length === 0) {
      continue;
    }
    const first = line.indexOf('\t');
    const second = line.indexOf('\t', first + 1);
    if (first < 0 || second < 0) {
      continue;
    }
    const score = Number(line.slice(0, first));
    const id = Number(line.slice(first + 1, second));
    const piece = line.slice(second + 1);
    if (!Number.isFinite(score) || !Number.isFinite(id)) {
      continue;
    }
    scores.set(piece, score);
    ids.set(piece, id);
    maxPieceLength = Math.max(maxPieceLength, piece.length);
  }

  return { scores, ids, unkId: ids.get('<unk>') ?? 0, maxPieceLength };
}

/** Carga el vocabulario, compactándolo la primera vez. */
export async function loadVocabulary(
  manager: SemanticModelManager,
  storage: ModelStoragePort,
): Promise<UnigramVocabulary> {
  const compactPath = manager.pathOf(VOCABULARY_FILE);
  const existing = await storage.size(compactPath);
  if (existing !== null && existing > 0) {
    return parseVocabulary(await storage.readText(compactPath));
  }

  const json = JSON.parse(await storage.readText(manager.pathOf('tokenizer.json'))) as Parameters<
    typeof vocabularyFromTokenizerJson
  >[0];
  const vocabulary = vocabularyFromTokenizerJson(json);
  await storage.writeText(compactPath, serializeVocabulary(vocabulary));
  return vocabulary;
}

/**
 * Monta el proveedor semántico si el modelo está completo en el dispositivo.
 *
 * Devuelve `null` cuando falta el modelo o cuando la sesión no se puede abrir:
 * la app sigue funcionando con la recuperación léxica, que es lo que ya hacía.
 */
export async function loadSemanticProvider(
  manager: SemanticModelManager,
  storage: ModelStoragePort,
): Promise<EmbeddingProvider | null> {
  const state = await manager.status();
  if (state.kind !== 'listo') {
    return null;
  }
  try {
    const vocabulary = await loadVocabulary(manager, storage);
    const config = JSON.parse(await storage.readText(manager.pathOf('config.json'))) as {
      readonly hidden_size?: number;
    };
    const session = await createOnnxSession(manager.pathOf('model_quantized.onnx'));
    return new OnnxEmbeddingProvider(session, vocabulary, {
      dimensions: config.hidden_size ?? SEMANTIC_MODEL.dimensions,
    });
  } catch {
    return null;
  }
}
