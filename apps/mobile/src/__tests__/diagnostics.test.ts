import { buildDiagnosticsReport, formatDiagnosticsReport } from '../services/diagnostics';

const BUILD = { variant: 'test' as const, build: '7', version: '1.0.0' };

describe('informe de diagnóstico', () => {
  it('resume motor, biblioteca y prueba de recuperación', () => {
    const report = buildDiagnosticsReport({
      build: BUILD,
      engine: { providerId: 'minilm-onnx', onDeviceModel: true, degradedReason: null },
      documents: 2,
      chunks: 14,
      probe: { query: 'silencio administrativo', hits: 3, topScore: 0.612, elapsedMs: 48 },
      probeError: null,
      now: new Date('2026-12-09T10:00:00.000Z'),
    });

    const text = formatDiagnosticsReport(report);
    expect(text).toContain('compilación 7 · canal test');
    expect(text).toContain('minilm-onnx (modelo en el dispositivo)');
    expect(text).toContain('2 documentos, 14 fragmentos');
    expect(text).toContain('3 fragmentos, mejor 0.612, 48 ms');
    expect(text).not.toContain('Degradación');
  });

  it('deja constancia de la degradación del motor', () => {
    const report = buildDiagnosticsReport({
      build: BUILD,
      engine: { providerId: 'hash', onDeviceModel: false, degradedReason: 'modelo no instalado' },
      documents: 0,
      chunks: 0,
      probe: null,
      probeError: 'índice vacío',
      now: new Date('2026-12-09T10:00:00.000Z'),
    });

    const text = formatDiagnosticsReport(report);
    expect(text).toContain('Degradación: modelo no instalado');
    expect(text).toContain('La consulta de prueba falló: índice vacío');
  });

  it('dice «sin resultados» cuando la búsqueda no devuelve nada', () => {
    const report = buildDiagnosticsReport({
      build: BUILD,
      engine: { providerId: 'hash', onDeviceModel: false, degradedReason: null },
      documents: 1,
      chunks: 2,
      probe: { query: 'x', hits: 0, topScore: null, elapsedMs: 3 },
      probeError: null,
      now: new Date('2026-12-09T10:00:00.000Z'),
    });
    expect(formatDiagnosticsReport(report)).toContain('0 fragmentos, sin resultados, 3 ms');
  });
});
