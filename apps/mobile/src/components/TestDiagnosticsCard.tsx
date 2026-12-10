import { useCallback, useState } from 'react';
import { Pressable, Share, StyleSheet, Text, View } from 'react-native';

import { BUILD_INFO, IS_DEMO_BUILD } from '../services/appVariant';
import {
  buildDiagnosticsReport,
  formatDiagnosticsReport,
  runRetrievalProbe,
} from '../services/diagnostics';
import type { AppServices } from '../services/appServices';
import { useTheme } from '../theme/ThemeProvider';
import { minTouchTarget, radius, spacing, type ThemeColors } from '../theme/tokens';

export interface TestDiagnosticsCardProps {
  readonly services: AppServices;
  /** Reloj inyectable para pruebas deterministas. */
  readonly now?: () => number;
  /** Abre la hoja de compartir; en pruebas se sustituye. */
  readonly share?: (message: string) => Promise<void>;
}

/**
 * Informe de diagnóstico en un toque.
 *
 * El tester no debería tener que conectar el teléfono a un ordenador para
 * contar qué motor tiene, cuánto material indexó y cuánto tarda una búsqueda.
 * Con esto envía el informe por el mismo canal por el que reporta la incidencia.
 */
export function TestDiagnosticsCard({
  services,
  now = Date.now,
  share,
}: TestDiagnosticsCardProps): React.JSX.Element {
  const { theme } = useTheme();
  const styles = makeStyles(theme.colors);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const onShare = useCallback(async () => {
    setBusy(true);
    setNotice(null);
    try {
      const documents = await services.storage.documents.listDocuments();
      const { probe, error } = await runRetrievalProbe(services, now);
      const report = buildDiagnosticsReport({
        build: BUILD_INFO,
        engine: {
          providerId: services.embedding.provider.id,
          onDeviceModel: services.embedding.onDeviceModel,
          degradedReason: services.embedding.degradedReason,
        },
        documents: documents.length,
        chunks: services.rag.indexedChunks(),
        probe,
        probeError: error,
        now: new Date(now()),
      });
      const text = formatDiagnosticsReport(report);
      if (share) {
        await share(text);
      } else {
        await Share.share({ message: text });
      }
      setNotice('Informe generado.');
    } catch {
      setNotice('No se pudo generar el informe.');
    } finally {
      setBusy(false);
    }
  }, [services, now, share]);

  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>
        {IS_DEMO_BUILD ? 'Diagnóstico de la demostración' : 'Diagnóstico del banco de pruebas'}
      </Text>
      <Text style={styles.cardBody}>
        Mide una búsqueda real en este teléfono y compone un informe con el motor, el material
        indexado y el tiempo de respuesta.
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={onShare}
        disabled={busy}
        style={[styles.button, busy && styles.buttonDisabled]}
      >
        <Text style={styles.buttonLabel}>{busy ? 'Midiendo…' : 'Generar y compartir informe'}</Text>
      </Pressable>
      {notice ? (
        <Text style={styles.notice} testID="test-diagnostics-notice">
          {notice}
        </Text>
      ) : null}
    </View>
  );
}

const makeStyles = (colors: ThemeColors): ReturnType<typeof StyleSheet.create> =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.surface,
      borderRadius: radius.md,
      padding: spacing.md,
      gap: spacing.sm,
      borderWidth: 1,
      borderColor: colors.border,
    },
    cardTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: '700' },
    cardBody: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
    button: {
      backgroundColor: colors.primary,
      borderRadius: radius.sm,
      paddingVertical: spacing.sm,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: minTouchTarget,
    },
    buttonDisabled: { opacity: 0.5 },
    buttonLabel: { color: colors.primaryContrast, fontWeight: '700', fontSize: 15 },
    notice: { color: colors.textSecondary, fontSize: 13 },
  });
