#!/usr/bin/env node
/**
 * Verifica el modelo de embeddings on-device con el artefacto real.
 *
 * Descarga (si falta) y ejecuta el mismo pipeline que la app: tokenizador
 * Unigram, inferencia ONNX, media ponderada y normalización. Las pruebas
 * unitarias usan sesiones falsas; este script comprueba que el modelo real
 * produce similitudes con sentido en español, que es lo que no se puede
 * verificar en un entorno sin dispositivo.
 *
 * Uso:
 *   MODEL_DIR=.cache/embedding-model node scripts/verify-embedding-model.mjs
 *
 * Requiere `onnxruntime-node` (no es dependencia del proyecto):
 *   npm i --no-save onnxruntime-node
 */
import { createRequire } from 'node:module';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

const require = createRequire(import.meta.url);
const ort = require('onnxruntime-node');
const core = require('../packages/core/dist/index.js');

const MODEL_BASE =
  'https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2/resolve/main';
const FILES = {
  'model_quantized.onnx': 'onnx/model_quantized.onnx',
  'tokenizer.json': 'tokenizer.json',
  'config.json': 'config.json',
};

const modelDir = process.env.MODEL_DIR ?? '.cache/embedding-model';

async function ensureFiles() {
  await mkdir(modelDir, { recursive: true });
  for (const [local, remote] of Object.entries(FILES)) {
    const target = path.join(modelDir, local);
    try {
      const info = await stat(target);
      if (info.size > 0) {
        continue;
      }
    } catch {
      // falta: se descarga
    }
    process.stdout.write(`descargando ${local}… `);
    const response = await fetch(`${MODEL_BASE}/${remote}`);
    if (!response.ok) {
      throw new Error(`No se pudo descargar ${remote}: ${response.status}`);
    }
    await writeFile(target, Buffer.from(await response.arrayBuffer()));
    console.log('ok');
  }
}

function adaptSession(session) {
  const int64 = (values) => BigInt64Array.from(values, (value) => BigInt(value));
  return {
    inputNames: session.inputNames,
    async run(feeds) {
      const tensors = {};
      for (const [name, tensor] of Object.entries(feeds)) {
        const values = Array.from(tensor.data);
        const isInteger = name !== 'last_hidden_state' && values.every((v) => Number.isInteger(v));
        tensors[name] = new ort.Tensor(
          isInteger ? 'int64' : 'float32',
          isInteger ? int64(values) : Float32Array.from(values),
          [...tensor.dims],
        );
      }
      const outputs = await session.run(tensors);
      const result = {};
      for (const [name, tensor] of Object.entries(outputs)) {
        result[name] = { data: tensor.data, dims: tensor.dims };
      }
      return result;
    },
  };
}

function cosine(a, b) {
  let dot = 0;
  for (let index = 0; index < a.length; index += 1) dot += a[index] * b[index];
  return dot;
}

const PAIRS = [
  {
    name: 'sinónimos administrativos',
    a: 'El recurso de alzada se interpone ante el órgano superior',
    b: 'Se apela la resolución ante el superior jerárquico',
    unrelated: 'La fotosíntesis convierte la luz en energía química',
  },
  {
    name: 'paráfrasis de definición',
    a: 'La caducidad del procedimiento extingue la actuación',
    b: 'El procedimiento se extingue por el paso del tiempo',
    unrelated: 'El teorema de Pitágoras relaciona los catetos',
  },
];

await ensureFiles();

const tokenizerJson = JSON.parse(await readFile(path.join(modelDir, 'tokenizer.json'), 'utf8'));
const config = JSON.parse(await readFile(path.join(modelDir, 'config.json'), 'utf8'));
const vocabulary = core.vocabularyFromTokenizerJson(tokenizerJson);
const session = await ort.InferenceSession.create(path.join(modelDir, 'model_quantized.onnx'));
const provider = new core.OnnxEmbeddingProvider(adaptSession(session), vocabulary, {
  dimensions: config.hidden_size ?? 384,
});

console.log(`vocabulario: ${vocabulary.ids.size} piezas · dimensiones: ${config.hidden_size}`);
console.log('entradas del modelo:', session.inputNames.join(', '));

let failures = 0;
for (const pair of PAIRS) {
  const result = await provider.embedBatch([pair.a, pair.b, pair.unrelated]);
  if (!result.ok) {
    throw result.error;
  }
  const [a, b, unrelated] = result.value;
  const related = cosine(a, b);
  const noise = cosine(a, unrelated);
  const ok = related > noise + 0.1;
  if (!ok) failures += 1;
  console.log(
    `${ok ? 'OK  ' : 'FALLO'} ${pair.name}: relacionadas ${related.toFixed(3)} · ajenas ${noise.toFixed(3)}`,
  );
}

const tokens = core.segment('El recurso de alzada', vocabulary);
console.log('segmentación:', tokens.join(' | '));

if (failures > 0) {
  console.error(`\n${failures} comprobación(es) fallida(s)`);
  process.exit(1);
}
console.log('\nModelo verificado.');
