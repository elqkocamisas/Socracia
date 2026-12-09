/**
 * @socracia/core — dominio agnóstico de plataforma de la app mayéutica.
 *
 * Sin dependencias de React Native ni de módulos nativos: toda la lógica de
 * negocio crítica (RAG, generación de preguntas, evaluación, lagunas y repaso
 * espaciado) se prueba aquí con Jest en Node.
 */
export * from './result';
export * from './math/vector';
export * from './domain/types';
export * from './rag/chunking';
export * from './rag/embeddings';
export * from './rag/delegatingProvider';
export * from './rag/fallbackProvider';
export * from './rag/edgeLlm';
export * from './rag/lexical';
export * from './rag/onnx/provider';
export * from './rag/onnx/unigram';
export * from './rag/vectorStore';
export * from './rag/engine';
export * from './ingest/conceptExtractor';
export * from './ingest/extractors';
export * from './ingest/ocr';
export * from './ingest/ingestionService';
export * from './ingest/inflate';
export * from './mayeu/cognitive';
export * from './mayeu/questionGenerator';
export * from './mayeu/questionQuality';
export * from './mayeu/evaluate';
export * from './mayeu/semanticProvider';
export * from './mayeu/gaps';
export * from './mayeu/itinerary';
export * from './mayeu/scaffolding';
export * from './mayeu/session';
export * from './llm/types';
export * from './llm/json';
export * from './llm/prompts';
export * from './llm/resilience';
export * from './llm/rotation';
export * from './llm/evaluator';
export * from './llm/fakeProvider';
export * from './llm/ports';
export * from './llm/generator';
export * from './llm/followUp';
export * from './llm/explainer';
export * from './llm/httpProvider';
export * from './llm/consent';
export * from './privacy/processingPolicy';
export * from './storage/ports';
export * from './storage/inMemory';
export * from './sync/contracts';
export * from './sync/merge';
export * from './sync/syncService';
export * from './app/progressService';
export * from './app/sessionController';
export * from './app/studyService';
