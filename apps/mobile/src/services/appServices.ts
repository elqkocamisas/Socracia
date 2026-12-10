import type { SQLiteDatabase } from 'expo-sqlite';

import type { ProcessingPolicy, StoragePort } from '@socracia/core';

import { RemoteEmbeddingProvider } from './remoteEmbedding';
import {
  DEFAULT_PROCESSING_POLICY,
  DEFAULT_STUDY_OPTIONS,
  DocumentIngestionService,
  ProcessingPolicyHolder,
  FallbackEmbeddingProvider,
  HashingEmbeddingProvider,
  InMemoryVectorStore,
  MayeuticSessionController,
  RagEngine,
  StudyService,
  createEdgeLlmProvider,
  defaultRegistry,
  extractCurriculum,
  fflateInflate,
  isOcrImage,
  allowsCloudProcessing,
  assertProcessingAllowed,
  type EdgeLlmNativeModule,
  type EmbeddingProvider,
  type IngestOptions,
  type KnowledgeChunk,
  type KnowledgeDocument,
  type MayeuticSemanticProvider,
  type OcrPort,
  type OcrRequest,
  type Result,
  type VectorStore,
} from '@socracia/core';

import { buildLlmEngine, withLlmEngine, type LlmEngineBundle } from './llmEngine';
import { HttpHealthProbe, type HealthProbe } from './healthProbe';
import { HttpOcrPort } from './ocrPort';
import { InMemoryThemeStore, SqliteThemeStore, type ThemeStore } from '../theme/themePreference';
import { InMemoryOnboardingStore, SqliteOnboardingStore, type OnboardingStore } from './onboarding';

import { openLocalDatabase } from '../storage/sqliteStorage';
import { AccountService } from './accountService';
import {
  InMemoryCredentialStore,
  SqliteCredentialStore,
  type CredentialStore,
} from './credentialStore';
import { HttpSyncClient } from './httpSyncClient';
import {
  InMemoryProcessingPolicyStore,
  SqliteProcessingPolicyStore,
  type ProcessingPolicyStore,
} from './processingPolicyStore';
import {
  readPickedFile,
  type DocumentPickerPort,
  type FileBytesReader,
  type ImportError,
  type PickedFile,
} from './documentImport';

/** Handle de base de datos que el runtime necesita; compatible con `SQLiteDatabase`. */
export interface SqliteHandle {
  runAsync(source: string, params?: readonly unknown[]): Promise<unknown>;
  getAllAsync<T>(source: string, params?: readonly unknown[]): Promise<T[]>;
  getFirstAsync<T>(source: string, params?: readonly unknown[]): Promise<T | null>;
  execAsync(source: string): Promise<void>;
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
}

/** Identificador de usuario local hasta que exista cuenta (Sprint 4). */
export const LOCAL_USER_ID = 'local-user';

/**
 * Proveedor de embeddings resuelto, con el motivo de la decisión.
 *
 * `degradedReason` se propaga a la UI para poder explicar al usuario por qué la
 * recuperación es léxica y no semántica; sin ese dato, la degradación sería
 * invisible y parecería un fallo de la app.
 */
export interface ResolvedEmbeddingProvider {
  readonly provider: EmbeddingProvider;
  readonly onDeviceModel: boolean;
  readonly degradedReason: string | null;
}

/**
 * Elige el mejor proveedor de embeddings disponible en el dispositivo.
 *
 * Intenta el modelo on-device (`edge-llm`) y, si no está utilizable, degrada al
 * proveedor léxico local. **Nunca lanza**: estudiar con recuperación léxica es
 * preferible a no poder estudiar. El módulo nativo se inyecta en lugar de
 * importarse para que la app no dependa de él en las pruebas ni en Node.
 */
export async function resolveEmbeddingProvider(options: {
  readonly nativeModule?: EdgeLlmNativeModule | null;
  readonly fallback?: EmbeddingProvider;
}): Promise<ResolvedEmbeddingProvider> {
  const fallback = options.fallback ?? new HashingEmbeddingProvider(256);
  if (options.nativeModule === undefined) {
    return {
      provider: fallback,
      onDeviceModel: false,
      degradedReason: null,
    };
  }

  const built = await createEdgeLlmProvider({ nativeModule: options.nativeModule });
  if (!built.ok) {
    return {
      provider: fallback,
      onDeviceModel: false,
      degradedReason: built.error.message,
    };
  }

  return {
    provider: new FallbackEmbeddingProvider(built.value, fallback),
    onDeviceModel: true,
    degradedReason: null,
  };
}

/** URL base del backend; configurable por entorno en el build de producción. */
export const DEFAULT_API_BASE_URL = process.env.EXPO_PUBLIC_API_BASE_URL ?? 'http://localhost:8787';

/**
 * ¿Existe hoy un camino real de procesamiento en la nube?
 *
 * El modo local es siempre el único garantizado. El ajuste de nube se muestra
 * solo cuando hay backend de corpus desplegado (`EXPO_PUBLIC_CLOUD_PROCESSING`).
 * Enseñar un interruptor que no cambia nada sería un mando muerto, y en la
 * revisión de tienda una promesa que el código no cumple.
 */
export const CLOUD_PROCESSING_AVAILABLE = process.env.EXPO_PUBLIC_CLOUD_PROCESSING === '1';

/** Servicios que consume la UI. */
export interface AppServices {
  readonly storage: StoragePort;
  readonly rag: RagEngine;
  readonly study: StudyService;
  readonly session: MayeuticSessionController;
  readonly ingestion: DocumentIngestionService;
  readonly picker: DocumentPickerPort;
  readonly reader: FileBytesReader;
  readonly account: AccountService;
  /** Diagnóstico del proveedor de embeddings en uso. */
  readonly embedding: ResolvedEmbeddingProvider;
  /** Política de procesamiento vigente: local o con permiso de nube. */
  readonly policy: ProcessingPolicyHolder;
  /** Persistencia de la política, para el ajuste de privacidad. */
  readonly policyStore: ProcessingPolicyStore;
  /** `true` si este build tiene backend de corpus en la nube. */
  readonly cloudAvailable: boolean;
  /**
   * Comprueba en tiempo real todos los requisitos de procesamiento remoto:
   * build con backend, sesión iniciada y política que lo autoriza. Es lo que la
   * UI consulta antes de ofrecer la nube y lo que decide, junto al
   * consentimiento por documento, si una respuesta se evalúa con Gemini.
   */
  readonly cloudProcessingEnabled: () => boolean;
  /** Sonda de salud del backend, para el calentamiento y el diagnóstico. */
  readonly health: HealthProbe;
  /**
   * OCR del servidor. `null` si este build no tiene backend: la importación de
   * imágenes se rechaza con un mensaje claro en vez de intentar una ruta que no
   * existe.
   */
  readonly ocr: OcrPort | null;
  /** `true` si hay sesión de cuenta activa (la nube la exige). */
  readonly hasSession: () => boolean;
  /** Lee el consentimiento de nube de un documento. */
  readonly documentConsent: (documentId: string) => Promise<boolean>;
  /**
   * Fija el consentimiento de nube de un documento y lo persiste.
   *
   * No cambia la semántica del campo `cloudConsent`: solo permite concederlo o
   * retirarlo después de importar, que es lo que la interfaz necesita para el
   * control por documento. Autorizar exige que la nube esté disponible y la
   * sesión iniciada; sin eso, el documento se queda sin permiso.
   */
  readonly setDocumentConsent: (documentId: string, consent: boolean) => Promise<boolean>;
  /** Persistencia de la preferencia de tema. */
  readonly themeStore: ThemeStore;
  /** Persistencia del estado del onboarding. */
  readonly onboardingStore: OnboardingStore;
}

/** Opciones de creación del runtime. */
export interface CreateServicesOptions {
  readonly storage: StoragePort;
  readonly picker: DocumentPickerPort;
  readonly reader: FileBytesReader;
  /** Proveedor de embeddings; por defecto, hashing local sin módulos nativos. */
  readonly provider?: EmbeddingProvider;
  readonly vectorStore?: VectorStore;
  /** Cliente de sincronización; por defecto, HTTP contra `apiBaseUrl`. */
  readonly syncClient?: HttpSyncClient;
  /** Almacén de credenciales; por defecto, en memoria. */
  readonly credentials?: CredentialStore;
  /** URL base del backend. */
  readonly apiBaseUrl?: string;
  /** Diagnóstico del proveedor ya resuelto; lo usa `bootstrap`. */
  readonly embedding?: ResolvedEmbeddingProvider;
  /** Política de procesamiento; por defecto, solo-dispositivo. */
  readonly policy?: ProcessingPolicy;
  /**
   * Contenedor de política ya creado. Lo usa `bootstrap` para compartir **una
   * sola** instancia entre los servicios y el motor con modelo: si cada uno
   * creara la suya, activar la nube en Ajustes no abriría el guardián de
   * consentimiento del motor y este seguiría denegando cada llamada.
   */
  readonly policyHolder?: ProcessingPolicyHolder;
  /** Persistencia de la política; por defecto, en memoria. */
  readonly policyStore?: ProcessingPolicyStore;
  /** `true` si este build ofrece procesamiento en la nube. */
  readonly cloudAvailable?: boolean;
  /**
   * Calcula los embeddings en el backend. Solo lo activa el banco de pruebas:
   * en producción la recuperación es léxica salvo modelo en el dispositivo.
   */
  readonly remoteEmbeddings?: boolean;
  /**
   * Paquete de puertos del modelo. Si se aporta, el modelo pasa a ser el motor
   * principal de la sesión (evaluación, generación, seguimiento y explicación),
   * con la heurística como respaldo. Ausente en los builds sin backend.
   */
  readonly llm?: LlmEngineBundle | null;
  /**
   * Módulo nativo `edge-llm` si está disponible en esta compilación.
   *
   * `undefined` (o ausente) significa «este build no incluye el modelo
   * on-device»: es el caso base y **no** se anuncia como degradación, porque no
   * hubo intento que fallara. Un objeto significa «se intentó»: se sondea y, si
   * no entrega vectores completos, se degrada al léxico con el motivo visible.
   */
  readonly nativeModule?: EdgeLlmNativeModule | null;
  /** `fetch` inyectable; lo usa el motor con modelo en las pruebas. */
  readonly fetchImpl?: typeof fetch;
  /** Sonda de salud inyectable; por defecto, HTTP contra `apiBaseUrl`. */
  readonly healthProbe?: HealthProbe;
  /** OCR inyectable; por defecto, HTTP contra `apiBaseUrl` si hay backend. */
  readonly ocr?: OcrPort | null;
  /** Persistencia de la preferencia de tema; por defecto, en memoria. */
  readonly themeStore?: ThemeStore;
  /** Persistencia del estado del onboarding; por defecto, en memoria. */
  readonly onboardingStore?: OnboardingStore;
}

/**
 * Compone los servicios de la app.
 *
 * El proveedor de embeddings es inyectable: hoy usa hashing local (sin módulos
 * nativos) y mañana puede sustituirse por un modelo on-device real sin tocar
 * el resto de la app, que solo conoce `EmbeddingProvider`.
 */
export function createServices(options: CreateServicesOptions): AppServices {
  const provider = options.provider ?? new HashingEmbeddingProvider(256);
  const syncClient =
    options.syncClient ??
    new HttpSyncClient({ baseUrl: options.apiBaseUrl ?? DEFAULT_API_BASE_URL });
  const credentials = options.credentials ?? new InMemoryCredentialStore();
  const account = new AccountService(syncClient, credentials, options.storage, LOCAL_USER_ID);
  const policy =
    options.policyHolder ?? new ProcessingPolicyHolder(options.policy ?? DEFAULT_PROCESSING_POLICY);
  const cloudAvailable = options.cloudAvailable ?? CLOUD_PROCESSING_AVAILABLE;
  const cloudProcessingEnabled = (): boolean =>
    cloudAvailable && syncClient.hasSession() && allowsCloudProcessing(policy.current());
  // Sin modelo en el dispositivo, la semántica solo puede venir del backend
  // (D-089). Se monta únicamente con permiso y sesión: sin ellos manda el
  // proveedor léxico. No se envuelve en `FallbackEmbeddingProvider` porque
  // mezclar dimensiones a mitad de índice rompería la búsqueda.
  const remote =
    options.remoteEmbeddings === true && cloudAvailable && cloudProcessingEnabled()
      ? new RemoteEmbeddingProvider({
          baseUrl: options.apiBaseUrl ?? DEFAULT_API_BASE_URL,
          loadToken: async () => (await credentials.load())?.token ?? null,
          policy,
          ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
        })
      : null;
  // Sin diagnóstico explícito, el proveedor inyectado es el que manda: solo se
  // considera «modelo on-device» si no es el léxico por defecto.
  const embedding: ResolvedEmbeddingProvider =
    options.embedding ??
    (remote
      ? { provider: remote, onDeviceModel: false, degradedReason: null }
      : {
          provider,
          onDeviceModel: provider.isOnDevice && provider.id !== 'hashing-local',
          degradedReason: null,
        });
  const store = options.vectorStore ?? new InMemoryVectorStore();
  const rag = new RagEngine(store, embedding.provider);
  const ingestion = new DocumentIngestionService(defaultRegistry(fflateInflate), rag);
  const health =
    options.healthProbe ??
    new HttpHealthProbe({ baseUrl: options.apiBaseUrl ?? DEFAULT_API_BASE_URL });
  // El OCR solo existe si el build trae backend: sin él no hay ruta que llamar.
  // Un `options.ocr` explícito (incluido `null`) tiene prioridad, para las pruebas.
  const ocr: OcrPort | null =
    options.ocr !== undefined
      ? options.ocr
      : cloudAvailable
        ? new HttpOcrPort({ client: syncClient })
        : null;
  const hasSession = (): boolean => syncClient.hasSession();
  const documentConsent = async (documentId: string): Promise<boolean> => {
    const document = await options.storage.documents.getDocument(documentId);
    return document?.cloudConsent === true;
  };
  const setDocumentConsent = async (documentId: string, consent: boolean): Promise<boolean> => {
    const document = await options.storage.documents.getDocument(documentId);
    if (!document) {
      return false;
    }
    // Autorizar exige que la nube sea posible: sin backend, sin sesión o con
    // política local, un `true` no tendría efecto y la insignia mentiría.
    const granted = consent && cloudProcessingEnabled();
    if (document.cloudConsent === granted) {
      return granted;
    }
    await options.storage.documents.saveDocument({ ...document, cloudConsent: granted });
    return granted;
  };
  // Gemini es el motor principal cuando el documento está autorizado y hay
  // sesión; sin sesión o sin permiso, `canProcess` devuelve `false` y el estudio
  // cae a la heurística local sin cambiar de camino.
  const semanticProvider: MayeuticSemanticProvider = {
    canProcess: (document) => document.cloudConsent && cloudProcessingEnabled(),
    generateQuestions: async (concept, citation, questionOptions) => {
      const result = await syncClient.generateQuestions(concept, citation, questionOptions);
      return result.ok ? result : { ok: false, error: new Error(result.error.message) };
    },
    evaluateAnswer: async (question, answer) => {
      const result = await syncClient.evaluateAnswer(question, answer);
      return result.ok ? result : { ok: false, error: new Error(result.error.message) };
    },
  };
  // Con paquete de modelo, las opciones del estudio lo incorporan como respaldo
  // del generador; el proveedor semántico va aparte porque decide por documento.
  const studyOptions = options.llm
    ? withLlmEngine(DEFAULT_STUDY_OPTIONS, options.llm, rag)
    : DEFAULT_STUDY_OPTIONS;
  const study = new StudyService(rag, options.storage, studyOptions, semanticProvider);
  const session = new MayeuticSessionController(study, options.storage, LOCAL_USER_ID);

  return {
    storage: options.storage,
    rag,
    study,
    session,
    ingestion,
    picker: options.picker,
    reader: options.reader,
    account,
    embedding,
    policy,
    policyStore: options.policyStore ?? new InMemoryProcessingPolicyStore(),
    cloudAvailable,
    cloudProcessingEnabled,
    health,
    ocr,
    hasSession,
    documentConsent,
    setDocumentConsent,
    themeStore: options.themeStore ?? new InMemoryThemeStore(),
    onboardingStore: options.onboardingStore ?? new InMemoryOnboardingStore(),
  };
}

/**
 * Arranca el runtime sobre SQLite.
 *
 * `openDatabase` se inyecta para no acoplar el runtime a `expo-sqlite` en las
 * pruebas. Si la apertura falla, el error sube al llamante, que decide entre
 * reintentar o degradar a almacenamiento en memoria.
 *
 * Tras abrir la base se rehidrata el índice vectorial desde los fragmentos
 * guardados: sin este paso, el índice arrancaría vacío y no se podrían generar
 * preguntas sobre un temario ya importado (los fragmentos son el único estado
 * del RAG que vive en disco).
 */
export async function bootstrap(
  options: Omit<CreateServicesOptions, 'storage' | 'credentials'> & {
    openDatabase: (name: string) => Promise<SQLiteDatabase>;
    databaseName?: string;
  },
): Promise<AppServices> {
  const { db, storage } = await openLocalDatabase(
    options.openDatabase,
    options.databaseName ?? 'socracia.db',
  );
  // Se resuelve aquí, y no en `createServices`, porque el sondeo del módulo
  // nativo es asíncrono. Si el modelo on-device no está utilizable, se degrada
  // al proveedor léxico y el motivo queda visible en `services.embedding`.
  //
  // `nativeModule` se pasa **sin** coercionar a `null`: `undefined` significa
  // «este build no incluye el modelo on-device» y no debe anunciarse como una
  // degradación (no hubo intento que fallara). Solo cuando se aporta un módulo
  // (aunque sea `null` explícito) se sondea y, si no sirve, se explica por qué.
  const embedding =
    options.embedding ??
    (await resolveEmbeddingProvider({
      nativeModule: options.nativeModule,
      fallback: options.provider ?? new HashingEmbeddingProvider(256),
    }));
  const policyStore = options.policyStore ?? new SqliteProcessingPolicyStore(db);
  const credentials = new SqliteCredentialStore(db);
  const initialPolicy = options.policy ?? (await policyStore.load());
  const policy = new ProcessingPolicyHolder(initialPolicy);
  // El motor con modelo se monta aquí, y solo si este build tiene backend de
  // corpus. Comparte el almacén de credenciales para leer el token en cada
  // llamada: así el motor entra en juego en cuanto el usuario inicia sesión,
  // sin reconstruir los servicios. Sin backend, `llm` queda en `null` y el
  // estudio usa su camino heurístico.
  //
  // El contenedor de política se comparte con `createServices` (más abajo) para
  // que el guardián de consentimiento del motor vea el mismo valor que cambia
  // el ajuste de privacidad: con dos contenedores distintos, activar la nube no
  // abría el guardián y el motor denegaba toda llamada con `sin-consentimiento`.
  const llm =
    options.llm !== undefined
      ? options.llm
      : (options.cloudAvailable ?? CLOUD_PROCESSING_AVAILABLE)
        ? buildLlmEngine({
            baseUrl: options.apiBaseUrl ?? DEFAULT_API_BASE_URL,
            policy,
            loadToken: async () => (await credentials.load())?.token ?? null,
            fetchImpl: options.fetchImpl,
          })
        : null;
  const services = createServices({
    ...options,
    storage,
    credentials,
    embedding,
    policyStore,
    policyHolder: policy,
    llm,
    themeStore: options.themeStore ?? new SqliteThemeStore(db),
    onboardingStore: options.onboardingStore ?? new SqliteOnboardingStore(db),
  });
  await rehydrateIndex(services);
  await services.account.restore();
  return services;
}

/**
 * Reconstruye el índice vectorial a partir de los fragmentos persistidos.
 *
 * Los embeddings se recalculan en el dispositivo; el texto nunca sale de la
 * app. Si la rehidratación falla, la app sigue arrancando: el usuario podrá
 * volver a adjuntar el documento.
 */
export async function rehydrateIndex(services: AppServices): Promise<number> {
  const chunks = await services.storage.documents.listAllChunks();
  const result = await services.rag.rehydrate(chunks);
  return result.ok ? result.value : 0;
}

/** Flujo completo de importación: elegir archivo, leer bytes, ingerir y guardar. */
export async function importDocument(
  services: AppServices,
  picked: PickedFile,
  now: number,
): Promise<Result<{ documentId: string; title: string; conceptCount: number }, ImportError>> {
  const bytes = await readPickedFile(picked, services.reader);
  if (!bytes.ok) {
    return bytes;
  }

  // En modo solo-dispositivo, la ingesta no puede requerir nube. La comprobación
  // se hace aquí, en la capa que decide, y no en la pantalla: si mañana alguien
  // añade un camino que suba el documento, esto lo detiene.
  const allowed = assertProcessingAllowed(services.policy.current(), {
    requiresCloud: false,
    label: 'Importar un documento',
  });
  if (!allowed.ok) {
    return { ok: false, error: { code: 'ingesta-fallida', message: allowed.error.message } };
  }

  const id = `doc-${now}`;
  const mimeType = picked.mimeType || 'text/plain';
  const ingestOptions = {
    chunkOptions: { maxChars: 900, overlapChars: 150, minChars: 40 },
    // Queda registrado en el documento si el usuario autorizó la nube, para
    // poder auditar después qué material se procesó fuera del dispositivo.
    // Se exige también sesión iniciada: sin cuenta no hay nube posible.
    cloudConsent: services.cloudProcessingEnabled(),
    id,
    now,
  };

  const ingested = await services.ingestion.ingest(
    { fileName: picked.name, mimeType, bytes: bytes.value, uri: picked.uri },
    ingestOptions,
  );

  // Camino OCR: una imagen, o un PDF escaneado sin capa de texto, no tienen
  // texto que el extractor local pueda leer. Si el build tiene OCR y hay
  // consentimiento, se reconoce en el servidor y el texto entra en el mismo
  // pipeline. Si no, se propaga el error original del extractor, que ya explica
  // al usuario qué ocurre.
  if (!ingested.ok) {
    const needsOcr = isOcrImage(mimeType, picked.name) || ingested.error.code === 'pdf-sin-texto';
    if (needsOcr) {
      if (!services.ocr) {
        return {
          ok: false,
          error: {
            code: 'ocr-no-disponible',
            message: 'Este build no puede leer imágenes ni PDF escaneados.',
          },
        };
      }
      if (!services.cloudProcessingEnabled()) {
        return {
          ok: false,
          error: {
            code: 'ocr-no-disponible',
            message:
              'Para leer una imagen o un PDF escaneado hace falta iniciar sesión y activar la nube.',
          },
        };
      }
      return importWithOcr(services, picked, bytes.value, mimeType, now, ingestOptions);
    }
    return { ok: false, error: { code: 'ingesta-fallida', message: ingested.error.message } };
  }

  return persistIngested(services, ingested.value, now);
}

/**
 * Importa un documento que viaja dentro de la app.
 *
 * Lo usa el banco de pruebas para cargar el temario de ejemplo sin pasar por el
 * selector de archivos: mismos extractores, mismo troceado y misma persistencia
 * que una importación normal, solo que los bytes no vienen de un archivo.
 */
export async function importBundledText(
  services: AppServices,
  input: { readonly fileName: string; readonly text: string },
  now: number,
): Promise<Result<{ documentId: string; title: string; conceptCount: number }, ImportError>> {
  const allowed = assertProcessingAllowed(services.policy.current(), {
    requiresCloud: false,
    label: 'Cargar el temario de ejemplo',
  });
  if (!allowed.ok) {
    return { ok: false, error: { code: 'ingesta-fallida', message: allowed.error.message } };
  }

  const ingested = await services.ingestion.ingest(
    {
      fileName: input.fileName,
      mimeType: 'text/markdown',
      bytes: new TextEncoder().encode(input.text),
      uri: `bundled://${input.fileName}`,
    },
    {
      chunkOptions: { maxChars: 900, overlapChars: 150, minChars: 40 },
      cloudConsent: false,
      id: `doc-${now}`,
      now,
    },
  );
  if (!ingested.ok) {
    return { ok: false, error: { code: 'ingesta-fallida', message: ingested.error.message } };
  }

  return persistIngested(services, ingested.value, now);
}

/** Texto ya extraído o reconocido, listo para indexar y persistir. */
interface IngestedForPersistence {
  readonly document: KnowledgeDocument;
  readonly text: string;
  readonly chunks: readonly KnowledgeChunk[];
}

/**
 * Reconoce el texto de una imagen o PDF escaneado y lo indexa.
 *
 * El OCR ocurre en el servidor; aquí solo se orquesta: reconocer, meter el
 * texto por `ingestText` (que salta la extracción) y persistir. Cualquier fallo
 * del OCR se traduce a un `ImportError` accionable sin romper la importación.
 */
async function importWithOcr(
  services: AppServices,
  picked: PickedFile,
  bytes: Uint8Array,
  mimeType: string,
  now: number,
  ingestOptions: IngestOptions,
): Promise<Result<{ documentId: string; title: string; conceptCount: number }, ImportError>> {
  const ocr = services.ocr;
  if (!ocr) {
    return {
      ok: false,
      error: { code: 'ocr-no-disponible', message: 'El OCR no está disponible en este build.' },
    };
  }

  const recognized = await ocr.recognize({
    fileName: picked.name,
    mimeType,
    bytes,
  } satisfies OcrRequest);
  if (!recognized.ok) {
    return {
      ok: false,
      error: {
        code: recognized.error.code === 'no-disponible' ? 'ocr-no-disponible' : 'ocr-fallido',
        message: recognized.error.message,
      },
    };
  }

  const ingested = await services.ingestion.ingestText(
    { fileName: picked.name, mimeType, uri: picked.uri, sizeBytes: bytes.length },
    recognized.value.text,
    ingestOptions,
  );
  if (!ingested.ok) {
    return { ok: false, error: { code: 'ingesta-fallida', message: ingested.error.message } };
  }
  return persistIngested(services, ingested.value, now);
}

/** Persiste documento, temario y fragmentos, y devuelve el resumen de la importación. */
async function persistIngested(
  services: AppServices,
  ingested: IngestedForPersistence,
  now: number,
): Promise<Result<{ documentId: string; title: string; conceptCount: number }, ImportError>> {
  const curriculum = extractCurriculum(ingested.text);
  await services.storage.documents.saveDocument(ingested.document);
  await services.storage.documents.saveCurriculum({
    id: ingested.document.id,
    title: ingested.document.title,
    topics: curriculum.topics,
    concepts: curriculum.concepts,
    createdAt: now,
  });
  // Los fragmentos se persisten para poder rehidratar el índice en el próximo
  // arranque; sin ellos el temario quedaría ilegible tras cerrar la app.
  await services.storage.documents.saveChunks(ingested.chunks);

  return {
    ok: true,
    value: {
      documentId: ingested.document.id,
      title: ingested.document.title,
      conceptCount: curriculum.concepts.length,
    },
  };
}

/**
 * Elimina un documento y todo lo derivado de él.
 *
 * El usuario es dueño de su material y debe poder retirarlo: la política de
 * privacidad se lo promete y la app no redistribuye documentos, así que no hay
 * razón para conservar nada. Borra en cascada documento, temario, fragmentos,
 * índice vectorial, progreso de sus conceptos y preguntas generadas, en ese
 * orden: dejar cualquiera de esas piezas produciría datos huérfanos que la
 * pantalla de progreso mostraría como repasos de conceptos inexistentes.
 */
export async function deleteDocument(
  services: AppServices,
  documentId: string,
): Promise<Result<{ readonly deletedConcepts: number }, ImportError>> {
  const curriculum = await services.storage.documents.getCurriculum(documentId);
  const conceptIds = (curriculum?.concepts ?? []).map((concept) => concept.id);

  try {
    await services.storage.progress.removeConcepts(LOCAL_USER_ID, conceptIds);
    await services.storage.documents.deleteDocument(documentId);
    services.rag.removeDocument(documentId);
    return { ok: true, value: { deletedConcepts: conceptIds.length } };
  } catch (error) {
    return {
      ok: false,
      error: {
        code: 'borrado-fallido',
        message:
          error instanceof Error
            ? `No se pudo eliminar el documento: ${error.message}`
            : 'No se pudo eliminar el documento.',
      },
    };
  }
}
