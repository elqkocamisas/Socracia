import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { deleteDatabaseAsync } from 'expo-sqlite';

import { BUILD_INFO, IS_DEMO_BUILD } from '../services/appVariant';
import {
  createTestSettingsStore,
  DEFAULT_TEST_SETTINGS,
  defaultTestSettingsPath,
  parseApiBaseUrl,
  type TestSettings,
  type TestSettingsStore,
} from '../services/testSettings';
import { useTheme } from '../theme/ThemeProvider';
import { minTouchTarget, radius, spacing, type ThemeColors } from '../theme/tokens';

/** Base de datos local que borra el botón de reinicio. */
const LOCAL_DATABASE = 'socracia.db';

export interface TestEnvironmentCardProps {
  /** Rehace los servicios para que el arranque lea los ajustes nuevos. */
  readonly onReload: () => void;
  /** Almacén de ajustes; en la app es el archivo, en pruebas uno en memoria. */
  readonly store?: TestSettingsStore;
}

/**
 * Panel del banco de pruebas: backend, modo local y borrado de datos.
 *
 * Solo se monta en el canal de pruebas. Existe para poder probar el motor
 * contra un servidor local o de producción sin recompilar el APK, y para dejar
 * el dispositivo como recién instalado sin pasar por Ajustes de Android.
 */
export function TestEnvironmentCard({
  onReload,
  store: injectedStore,
}: TestEnvironmentCardProps): React.JSX.Element {
  const { theme } = useTheme();
  const styles = makeStyles(theme.colors);
  const store = useMemo(
    () => injectedStore ?? createTestSettingsStore(defaultTestSettingsPath()),
    [injectedStore],
  );

  const [settings, setSettings] = useState<TestSettings>(DEFAULT_TEST_SETTINGS);
  const [draft, setDraft] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void store.load().then((loaded) => {
      if (!cancelled) {
        setSettings(loaded);
        setDraft(loaded.apiBaseUrl ?? '');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [store]);

  const persist = useCallback(
    async (next: TestSettings) => {
      setBusy(true);
      try {
        await store.save(next);
        setSettings(next);
        setNotice('Guardado. Reiniciando servicios…');
        onReload();
      } catch {
        setNotice('No se pudo guardar el ajuste.');
      } finally {
        setBusy(false);
      }
    },
    [onReload, store],
  );

  const onSaveUrl = useCallback(() => {
    const parsed = parseApiBaseUrl(draft);
    if (!parsed.ok) {
      setNotice(parsed.reason);
      return;
    }
    setNotice(null);
    void persist({ ...settings, apiBaseUrl: parsed.value });
  }, [draft, persist, settings]);

  const onToggleOffline = useCallback(
    (offline: boolean) => {
      void persist({ ...settings, offline });
    },
    [persist, settings],
  );

  const onToggleRemoteEmbeddings = useCallback(
    (remoteEmbeddings: boolean) => {
      void persist({ ...settings, remoteEmbeddings });
    },
    [persist, settings],
  );

  const onWipe = useCallback(() => {
    setBusy(true);
    void deleteDatabaseAsync(LOCAL_DATABASE)
      .then(() => {
        setNotice('Datos locales borrados. La biblioteca empezará vacía.');
        onReload();
      })
      .catch(() => setNotice('No se pudo borrar la base local.'))
      .finally(() => setBusy(false));
  }, [onReload]);

  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>
        {IS_DEMO_BUILD ? 'Versión de demostración' : 'Banco de pruebas'}
      </Text>
      <Text style={styles.cardBody}>
        Compilación {BUILD_INFO.version} · {BUILD_INFO.build}.{' '}
        {IS_DEMO_BUILD
          ? 'Demostración: no es la app publicada en las tiendas.'
          : 'Este APK no es publicable.'}
      </Text>

      <Text style={styles.label}>Backend</Text>
      <TextInput
        value={draft}
        onChangeText={setDraft}
        placeholder="Vacío = el de la compilación"
        placeholderTextColor={theme.colors.textSecondary}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        style={styles.input}
        testID="test-api-url"
      />
      <Pressable
        accessibilityRole="button"
        onPress={onSaveUrl}
        disabled={busy}
        style={[styles.button, busy && styles.buttonDisabled]}
      >
        <Text style={styles.buttonLabel}>Guardar backend</Text>
      </Pressable>

      <View style={styles.switchRow}>
        <View style={styles.switchText}>
          <Text style={styles.label}>Forzar modo local</Text>
          <Text style={styles.hint}>Ningún contenido sale del dispositivo.</Text>
        </View>
        <Switch
          value={settings.offline}
          onValueChange={onToggleOffline}
          disabled={busy}
          testID="test-offline"
        />
      </View>

      <View style={styles.switchRow}>
        <View style={styles.switchText}>
          <Text style={styles.label}>Embeddings en el servidor</Text>
          <Text style={styles.hint}>
            Exige sesión y permiso de nube. Sin ellos se usa la recuperación por palabras.
          </Text>
        </View>
        <Switch
          value={settings.remoteEmbeddings}
          onValueChange={onToggleRemoteEmbeddings}
          disabled={busy || settings.offline}
          testID="test-remote-embeddings"
        />
      </View>

      <Pressable
        accessibilityRole="button"
        onPress={onWipe}
        disabled={busy}
        style={[styles.button, styles.dangerButton, busy && styles.buttonDisabled]}
      >
        <Text style={[styles.buttonLabel, styles.dangerLabel]}>Borrar datos locales</Text>
      </Pressable>

      {notice ? (
        <Text style={styles.notice} testID="test-notice">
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
    label: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
    hint: { color: colors.textSecondary, fontSize: 13 },
    input: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.sm,
      color: colors.textPrimary,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
      minHeight: minTouchTarget,
    },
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
    dangerButton: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.danger },
    dangerLabel: { color: colors.danger },
    switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    switchText: { flex: 1, gap: 2 },
    notice: { color: colors.textSecondary, fontSize: 13 },
  });
