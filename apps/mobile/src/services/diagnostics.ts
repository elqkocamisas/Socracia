import type { AppServices } from './appServices';
import type { BuildInfo } from './appVariant';

/**
 * Informe de diagnóstico del banco de pruebas.
 *
 * Existe para que quien prueba pueda enviar, en un solo texto, lo que hace
 * falta para juzgar si la app es operable: qué motor está activo, cuánto
 * material hay indexado y cuánto tarda una búsqueda real en este teléfono. Sin
 * ese dato, un «va lento» no se puede ni confirmar ni descartar.
 */
export interface DiagnosticProbe {
  readonly query: string;
  readonly hits: number;
  readonly topScore: number | null;
  readonly elapsedMs: number;
}

export interface DiagnosticsReport {
  readonly generatedAt: string;
  readonly build: BuildInfo;
  readonly engine: {
    readonly providerId: string;
    readonly onDeviceModel: boolean;
    readonly degradedReason: string | null;
  };
  readonly index: {
    readonly documents: number;
    readonly chunks: number;
  };
  readonly probe: DiagnosticProbe | null;
  readonly probeError: string | null;
}

export interface DiagnosticsInput {
  readonly build: BuildInfo;
  readonly engine: DiagnosticsReport['engine'];
  readonly documents: number;
  readonly chunks: number;
  readonly probe: DiagnosticProbe | null;
  readonly probeError: string | null;
  readonly now: Date;
}

/** Compone el informe a partir de lo que se pudo medir. */
export function buildDiagnosticsReport(input: DiagnosticsInput): DiagnosticsReport {
  return {
    generatedAt: input.now.toISOString(),
    build: input.build,
    engine: input.engine,
    index: { documents: input.documents, chunks: input.chunks },
    probe: input.probe,
    probeError: input.probeError,
  };
}

/** Consulta con la que se mide la recuperación. */
export const PROBE_QUERY = 'silencio administrativo';

/**
 * Mide una recuperación real contra el índice del dispositivo.
 *
 * Devuelve siempre un resultado, con error incluido: un informe que se calla
 * porque la búsqueda falló es peor que uno que lo dice.
 */
export async function runRetrievalProbe(
  services: AppServices,
  clock: () => number = () => Date.now(),
): Promise<{ probe: DiagnosticProbe | null; error: string | null }> {
  const started = clock();
  const result = await services.rag.retrieve(PROBE_QUERY, 3);
  const elapsedMs = Math.max(0, clock() - started);
  if (!result.ok) {
    return { probe: null, error: result.error.message };
  }
  const top = result.value[0];
  return {
    probe: {
      query: PROBE_QUERY,
      hits: result.value.length,
      topScore: top ? Number(top.score.toFixed(3)) : null,
      elapsedMs,
    },
    error: null,
  };
}

/** Informe en Markdown, listo para pegar en una incidencia. */
export function formatDiagnosticsReport(report: DiagnosticsReport): string {
  const lines = [
    '## Informe de Socracia (banco de pruebas)',
    '',
    `- Generado: ${report.generatedAt}`,
    `- Versión: ${report.build.version} · compilación ${report.build.build} · canal ${report.build.variant}`,
    `- Motor: ${report.engine.providerId}${report.engine.onDeviceModel ? ' (modelo en el dispositivo)' : ''}`,
    report.engine.degradedReason ? `- Degradación: ${report.engine.degradedReason}` : null,
    `- Biblioteca: ${report.index.documents} documentos, ${report.index.chunks} fragmentos`,
    '',
    '### Recuperación',
  ].filter((line): line is string => line !== null);

  if (report.probe) {
    const score = report.probe.topScore === null ? 'sin resultados' : `mejor ${report.probe.topScore}`;
    lines.push(
      `- Consulta «${report.probe.query}»: ${report.probe.hits} fragmentos, ${score}, ${report.probe.elapsedMs} ms`,
    );
  } else {
    lines.push(`- La consulta de prueba falló: ${report.probeError ?? 'motivo desconocido'}`);
  }

  return lines.join('\n');
}
