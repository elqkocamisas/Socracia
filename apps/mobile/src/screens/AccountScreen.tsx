import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { ErrorNotice } from '../components/States';
import { TestDiagnosticsCard } from '../components/TestDiagnosticsCard';
import { TestEnvironmentCard } from '../components/TestEnvironmentCard';
import { IS_TEST_BUILD } from '../services/appVariant';
import { onnxRuntimeDisponible } from '../services/onnxSession';
import {
  describeCurrentPolicy,
  isCloudToggleVisible,
  readPrivacySettings,
  setProcessingPolicy,
  type PrivacySettings,
} from '../services/privacySettings';
import { describeCloudConditions } from '../services/engineStatus';
import {
  formatModelBytes,
  SEMANTIC_MODEL,
  SEMANTIC_MODEL_BYTES,
  type SemanticModelManager,
  type SemanticModelState,
} from '../services/semanticModel';
import type { HealthReport } from '../services/healthProbe';
import type { AppServices } from '../services/appServices';
import type { AccountSession } from '../services/httpSyncClient';
import { useTheme } from '../theme/ThemeProvider';
import type { ThemePreference } from '../theme/themePreference';
import { minTouchTarget, radius, spacing, type ThemeColors } from '../theme/tokens';

/** Propiedades de la pantalla de cuenta. */
export interface AccountScreenProps {
  readonly services: AppServices;
  /** Reloj inyectable para pruebas deterministas. */
  readonly now?: () => number;
  /** Abre un documento legal dentro de la app (`privacidad` o `terminos`). */
  readonly onOpenLegal?: (documentId: string) => void;
  /** Gestor del modelo semántico on-device; ausente en pruebas y en web. */
  readonly modelManager?: SemanticModelManager;
  /** Se llama cuando el modelo termina de descargarse para recargar servicios. */
  readonly onModelInstalled?: () => void;
  /** Rehace los servicios desde cero; lo usa el panel del banco de pruebas. */
  readonly onReload?: () => void;
}

type ScreenState =
  | { readonly kind: 'cargando' }
  | { readonly kind: 'sin-sesion' }
  | { readonly kind: 'sesion'; readonly session: AccountSession }
  | { readonly kind: 'enviando' };

type Notice = { readonly tone: 'ok' | 'error'; readonly message: string } | null;

/**
 * Pantalla de cuenta, ajustes y diagnóstico.
 *
 * La cuenta es opcional: la app funciona sin ella y el progreso vive en el
 * dispositivo. Aquí el usuario también elige el tema, ajusta la privacidad y ve
 * el diagnóstico del motor: las cuatro condiciones que habilitan la nube y el
 * estado real del backend (`/health`), sin exponer ninguna clave.
 */
export function AccountScreen({
  services,
  now = Date.now,
  onOpenLegal,
  modelManager,
  onModelInstalled,
  onReload,
}: AccountScreenProps): React.JSX.Element {
  const { theme, preference, setPreference } = useTheme();
  const colors = theme.colors;
  const styles = makeStyles(colors);
  const [state, setState] = useState<ScreenState>({ kind: 'cargando' });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [notice, setNotice] = useState<Notice>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [privacy, setPrivacy] = useState<PrivacySettings>(() => readPrivacySettings(services));
  const [privacyBusy, setPrivacyBusy] = useState(false);
  const [modelState, setModelState] = useState<SemanticModelState | null>(null);
  const [modelBusy, setModelBusy] = useState(false);
  const [hasConsentDocument, setHasConsentDocument] = useState(false);
  const [health, setHealth] = useState<HealthReport | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [healthBusy, setHealthBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void services.account.restore().then((session) => {
      if (!cancelled) {
        setState(session ? { kind: 'sesion', session } : { kind: 'sin-sesion' });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [services]);

  const refreshConsent = useCallback(async () => {
    const documents = await services.storage.documents.listDocuments();
    setHasConsentDocument(documents.some((document) => document.cloudConsent));
  }, [services]);

  useEffect(() => {
    void refreshConsent();
  }, [refreshConsent]);

  const onToggleCloud = useCallback(
    async (mode: 'local-only' | 'allow-cloud') => {
      setPrivacyBusy(true);
      try {
        await setProcessingPolicy(services, mode);
      } finally {
        setPrivacy(readPrivacySettings(services));
        setPrivacyBusy(false);
      }
    },
    [services],
  );

  const checkHealth = useCallback(async () => {
    setHealthBusy(true);
    setHealthError(null);
    const result = await services.health.check();
    if (result.ok) {
      setHealth(result.value);
    } else {
      setHealth(null);
      setHealthError(result.error.message);
    }
    setHealthBusy(false);
  }, [services]);

  const withAuth = useCallback(
    async (action: 'login' | 'register') => {
      setNotice(null);
      setState({ kind: 'enviando' });
      const result =
        action === 'login'
          ? await services.account.login(email.trim(), password)
          : await services.account.register(email.trim(), password);
      if (!result.ok) {
        setState({ kind: 'sin-sesion' });
        setNotice({ tone: 'error', message: result.error.message });
        return;
      }
      setState({ kind: 'sesion', session: result.value });
      setPassword('');
      // Con sesión, la recuperación puede pasar a semántica en el servidor
      // (D-089); sin sesión, vuelve a la léxica. Los servicios se rehacen para
      // que el índice no mezcle vectores de distinta dimensión.
      onReload?.();
      const outcome = await services.account.sync(now());
      setNotice(
        outcome.ok
          ? { tone: 'ok', message: 'Sesión iniciada. Tu progreso está sincronizado.' }
          : {
              tone: 'error',
              message: `Sesión iniciada, pero no se pudo sincronizar: ${outcome.error.message}`,
            },
      );
    },
    [services, email, password, now],
  );

  const onSync = useCallback(async () => {
    setNotice(null);
    const outcome = await services.account.sync(now());
    setNotice(
      outcome.ok
        ? {
            tone: 'ok',
            message: outcome.value.pulledChanges
              ? 'Progreso sincronizado. Se han recuperado avances de otro dispositivo.'
              : 'Progreso sincronizado.',
          }
        : { tone: 'error', message: outcome.error.message },
    );
  }, [services, now]);

  const onLogout = useCallback(async () => {
    setNotice(null);
    await services.account.logout();
    setState({ kind: 'sin-sesion' });
    onReload?.();
    setNotice({ tone: 'ok', message: 'Sesión cerrada. Tu progreso sigue en este dispositivo.' });
  }, [services]);

  const onDeleteAccount = useCallback(async () => {
    setNotice(null);
    setState({ kind: 'enviando' });
    const result = await services.account.deleteAccount();
    setConfirmDelete(false);
    if (!result.ok) {
      const session = await services.account.restore();
      setState(session ? { kind: 'sesion', session } : { kind: 'sin-sesion' });
      setNotice({ tone: 'error', message: result.error.message });
      return;
    }
    setState({ kind: 'sin-sesion' });
    setNotice({
      tone: 'ok',
      message: 'Cuenta eliminada. Tu progreso sigue en este dispositivo.',
    });
  }, [services]);

  useEffect(() => {
    if (!modelManager) {
      return;
    }
    let cancelled = false;
    void modelManager.status().then((state) => {
      if (!cancelled) {
        setModelState(state);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [modelManager]);

  const onDownloadModel = useCallback(async (): Promise<void> => {
    if (!modelManager) {
      return;
    }
    setModelBusy(true);
    const result = await modelManager.download((state) => setModelState(state));
    setModelBusy(false);
    setModelState(await modelManager.status());
    if (!result.ok) {
      setNotice({ tone: 'error', message: result.error.message });
      return;
    }
    onModelInstalled?.();
    setNotice({ tone: 'ok', message: 'Modelo descargado. La recuperación ya es semántica.' });
  }, [modelManager, onModelInstalled]);

  const onRemoveModel = useCallback(async (): Promise<void> => {
    if (!modelManager) {
      return;
    }
    setModelBusy(true);
    await modelManager.remove();
    setModelState(await modelManager.status());
    setModelBusy(false);
    setNotice({ tone: 'ok', message: 'Modelo borrado del dispositivo.' });
  }, [modelManager]);

  if (state.kind === 'cargando') {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={colors.primary} />
        <Text style={styles.muted}>Comprobando tu cuenta…</Text>
      </View>
    );
  }

  const busy = state.kind === 'enviando';

  const privacyDescription = describeCurrentPolicy(privacy.policy);
  const cloudToggleVisible = isCloudToggleVisible(services) && state.kind === 'sesion';
  const conditions = describeCloudConditions({
    buildWithEngine: services.cloudAvailable,
    signedIn: state.kind === 'sesion',
    policyAllowsCloud: privacy.policy.mode === 'allow-cloud',
    documentConsent: hasConsentDocument,
  });

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Cuenta y ajustes</Text>
      <Text style={styles.subtitle}>
        Sin cuenta, tu progreso vive solo en este dispositivo. Con cuenta, puedes continuar en otro.
      </Text>

      {notice ? (
        notice.tone === 'error' ? (
          <View style={styles.notice}>
            <ErrorNotice message={notice.message} />
          </View>
        ) : (
          <View style={styles.okBox}>
            <Text style={styles.okText}>{notice.message}</Text>
          </View>
        )
      ) : null}

      {state.kind === 'sesion' ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Sesión activa</Text>
          <Text style={styles.cardBody}>{state.session.email}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={onSync}
            disabled={busy}
            style={[styles.button, busy && styles.buttonDisabled]}
          >
            <Text style={styles.buttonLabel}>Sincronizar ahora</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={onLogout} style={styles.secondaryButton}>
            <Text style={styles.secondaryLabel}>Cerrar sesión</Text>
          </Pressable>

          {confirmDelete ? (
            <View style={styles.dangerBox}>
              <Text style={styles.dangerText}>
                Se eliminará tu cuenta y el progreso guardado en el servidor. Esta acción no se
                puede deshacer. El progreso de este dispositivo se conserva.
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => void onDeleteAccount()}
                disabled={busy}
                style={[styles.dangerButton, busy && styles.buttonDisabled]}
              >
                <Text style={styles.dangerButtonLabel}>Sí, eliminar mi cuenta</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => setConfirmDelete(false)}
                style={styles.secondaryButton}
              >
                <Text style={styles.secondaryLabel}>Cancelar</Text>
              </Pressable>
            </View>
          ) : (
            <Pressable
              accessibilityRole="button"
              onPress={() => setConfirmDelete(true)}
              style={styles.secondaryButton}
            >
              <Text style={styles.dangerLabel}>Eliminar cuenta</Text>
            </Pressable>
          )}
        </View>
      ) : (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Iniciar sesión o crear cuenta</Text>
          <TextInput
            accessibilityLabel="Correo electrónico"
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            placeholder="tu@correo.com"
            placeholderTextColor={colors.textSecondary}
            style={styles.input}
            value={email}
            onChangeText={setEmail}
          />
          <TextInput
            accessibilityLabel="Contraseña"
            autoCapitalize="none"
            placeholder="Contraseña (mínimo 8 caracteres)"
            placeholderTextColor={colors.textSecondary}
            secureTextEntry
            style={styles.input}
            value={password}
            onChangeText={setPassword}
          />
          <Pressable
            accessibilityRole="button"
            onPress={() => void withAuth('login')}
            disabled={busy}
            style={[styles.button, busy && styles.buttonDisabled]}
          >
            <Text style={styles.buttonLabel}>{busy ? 'Un momento…' : 'Iniciar sesión'}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => void withAuth('register')}
            disabled={busy}
            style={[styles.secondaryButton, busy && styles.buttonDisabled]}
          >
            <Text style={styles.secondaryLabel}>Crear cuenta</Text>
          </Pressable>
        </View>
      )}

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Qué se sincroniza</Text>
        <Text style={styles.cardBody}>
          La sincronización de cuenta incluye solo tu progreso. Al activar el modo nube, los
          documentos que importes mientras esté activo quedan autorizados: se envían al backend y a
          Gemini API fragmentos citados y tus respuestas para generar preguntas y evaluarlas. En la
          cuota gratuita Google puede usar ese contenido para mejorar sus productos: no la uses con
          material sensible. El documento completo no se envía.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Tema</Text>
        <Text style={styles.cardBody}>Elige el aspecto de la app.</Text>
        <View style={styles.themeRow}>
          {(
            [
              ['system', 'Sistema'],
              ['light', 'Claro'],
              ['dark', 'Oscuro'],
            ] as const
          ).map(([value, label]) => (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityState={{ selected: preference === value }}
              onPress={() => setPreference(value as ThemePreference)}
              style={[styles.themeChip, preference === value && styles.themeChipActive]}
            >
              <Text
                style={[styles.themeChipLabel, preference === value && styles.themeChipLabelActive]}
              >
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Privacidad</Text>
        <Text style={styles.cardBody}>{privacyDescription}</Text>
        <Text style={styles.providerLine}>
          Procesamiento en el dispositivo:{' '}
          {privacy.embedding.onDeviceModel ? 'modelo local' : 'modo básico'} ({privacy.embedding.id}
          )
        </Text>
        {privacy.embedding.degradedReason ? (
          <Text style={styles.providerWarn}>
            Modelo local no disponible: {privacy.embedding.degradedReason}
          </Text>
        ) : null}
        {services.cloudAvailable && state.kind !== 'sesion' ? (
          <Text style={styles.cardBody}>
            Inicia sesión para habilitar el procesamiento semántico en la nube. Sigue desactivado
            hasta que lo autorices.
          </Text>
        ) : null}
        {cloudToggleVisible ? (
          <Pressable
            accessibilityRole="switch"
            accessibilityLabel="Permitir procesamiento en la nube"
            accessibilityState={{ checked: privacy.policy.mode === 'allow-cloud' }}
            disabled={privacyBusy}
            onPress={() =>
              void onToggleCloud(
                privacy.policy.mode === 'allow-cloud' ? 'local-only' : 'allow-cloud',
              )
            }
            style={styles.legalLink}
          >
            <Text style={styles.legalLinkLabel}>
              {privacy.policy.mode === 'allow-cloud'
                ? 'Desactivar procesamiento en la nube'
                : 'Permitir procesamiento en la nube'}
            </Text>
          </Pressable>
        ) : null}
      </View>

      {modelManager ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Modelo semántico</Text>
          <Text style={styles.cardBody}>
            {SEMANTIC_MODEL.label}: {formatModelBytes(SEMANTIC_MODEL_BYTES)} de descarga única.
            Busca por significado en lugar de por palabras, siempre en el dispositivo y sin enviar
            nada a ningún servidor.
          </Text>
          <Text style={styles.providerLine}>{describeModelState(modelState)}</Text>
          {!onnxRuntimeDisponible() ? (
            <Text style={styles.providerWarn}>
              Este dispositivo no expone el motor ONNX, así que el modelo no se puede ejecutar
              aquí. La búsqueda por significado queda desactivada; el resto de la app funciona
              igual con la recuperación por palabras.
            </Text>
          ) : modelState?.kind === 'descargando' ? (
            <Text style={styles.providerLine}>
              {formatModelBytes(modelState.receivedBytes)} de{' '}
              {formatModelBytes(SEMANTIC_MODEL_BYTES)}
            </Text>
          ) : null}
          {!onnxRuntimeDisponible() ? null : modelState?.kind === 'listo' ? (
            <Pressable
              accessibilityRole="button"
              disabled={modelBusy}
              onPress={() => void onRemoveModel()}
              style={styles.legalLink}
            >
              <Text style={styles.legalLinkLabel}>Borrar modelo del dispositivo</Text>
            </Pressable>
          ) : (
            <Pressable
              accessibilityRole="button"
              disabled={modelBusy}
              onPress={() => void onDownloadModel()}
              style={styles.legalLink}
            >
              <Text style={styles.legalLinkLabel}>
                {modelBusy ? 'Descargando…' : 'Descargar modelo (Wi-Fi recomendado)'}
              </Text>
            </Pressable>
          )}
        </View>
      ) : null}

      {IS_TEST_BUILD ? <TestEnvironmentCard onReload={onReload ?? (() => undefined)} /> : null}
      {IS_TEST_BUILD ? <TestDiagnosticsCard services={services} now={now} /> : null}

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Diagnóstico del motor</Text>
        <Text style={styles.cardBody}>
          El motor semántico (IA en la nube) se activa solo si se cumplen las cuatro condiciones:
        </Text>
        {conditions.map((condition) => (
          <Text key={condition.label} style={styles.conditionLine}>
            {condition.met ? '✓' : '✗'} {condition.label}
          </Text>
        ))}
        <Pressable
          accessibilityRole="button"
          onPress={() => void checkHealth()}
          disabled={healthBusy}
          style={[styles.secondaryButton, healthBusy && styles.buttonDisabled]}
        >
          <Text style={styles.secondaryLabel}>
            {healthBusy ? 'Comprobando…' : 'Comprobar conexión con la API'}
          </Text>
        </Pressable>
        {health ? (
          <Text style={styles.providerLine}>
            Servidor: {health.status} · versión {health.version ?? '—'} · proveedor{' '}
            {health.providerConfigured
              ? `configurado (${health.providerModel ?? 'modelo'})`
              : 'sin configurar'}
          </Text>
        ) : null}
        {healthError ? <Text style={styles.providerWarn}>{healthError}</Text> : null}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Legal y privacidad</Text>
        <Text style={styles.cardBody}>
          Consulta aquí mismo qué datos trata la app. No hace falta conexión.
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => onOpenLegal?.('privacidad')}
          style={styles.legalLink}
        >
          <Text style={styles.legalLinkLabel}>Política de privacidad</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => onOpenLegal?.('terminos')}
          style={styles.legalLink}
        >
          <Text style={styles.legalLinkLabel}>Términos de uso</Text>
        </Pressable>
      </View>

      <Text style={styles.versionLine}>Socracia 1.0.0</Text>
    </ScrollView>
  );
}

function describeModelState(state: SemanticModelState | null): string {
  if (state === null) {
    return 'Comprobando el modelo…';
  }
  switch (state.kind) {
    case 'listo':
      return 'Instalado: recuperación semántica activa.';
    case 'descargando':
      return 'Descargando…';
    case 'incompleto':
      return `Descarga incompleta (faltan ${state.missing.length} archivo(s)).`;
    case 'error':
      return state.message;
    default:
      return 'No instalado: la búsqueda usa coincidencia de palabras.';
  }
}

const makeStyles = (colors: ThemeColors): ReturnType<typeof StyleSheet.create> =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    content: {
      padding: spacing.lg,
      paddingTop: spacing.xl,
    },
    centered: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.background,
      gap: spacing.sm,
    },
    muted: {
      color: colors.textSecondary,
      fontSize: 15,
    },
    title: {
      color: colors.textPrimary,
      fontSize: 32,
      fontWeight: '700',
    },
    subtitle: {
      color: colors.textSecondary,
      fontSize: 15,
      marginTop: spacing.sm,
      lineHeight: 22,
    },
    notice: {
      marginTop: spacing.md,
    },
    okBox: {
      marginTop: spacing.md,
      backgroundColor: colors.surface,
      borderLeftWidth: 3,
      borderLeftColor: colors.primary,
      borderRadius: radius.sm,
      padding: spacing.md,
    },
    okText: {
      color: colors.textPrimary,
      fontSize: 15,
    },
    card: {
      marginTop: spacing.md,
      backgroundColor: colors.surface,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.lg,
    },
    cardTitle: {
      color: colors.accent,
      fontSize: 14,
      fontWeight: '600',
      textTransform: 'uppercase',
      letterSpacing: 1,
    },
    cardBody: {
      color: colors.textPrimary,
      fontSize: 15,
      marginTop: spacing.sm,
      lineHeight: 22,
    },
    input: {
      marginTop: spacing.md,
      backgroundColor: colors.background,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      color: colors.textPrimary,
      fontSize: 15,
      minHeight: minTouchTarget,
    },
    button: {
      marginTop: spacing.md,
      backgroundColor: colors.primary,
      borderRadius: radius.md,
      paddingVertical: spacing.md,
      alignItems: 'center',
      minHeight: minTouchTarget,
      justifyContent: 'center',
    },
    buttonDisabled: {
      opacity: 0.6,
    },
    buttonLabel: {
      color: colors.primaryContrast,
      fontSize: 16,
      fontWeight: '600',
    },
    secondaryButton: {
      marginTop: spacing.sm,
      paddingVertical: spacing.sm,
      alignItems: 'center',
      minHeight: minTouchTarget,
      justifyContent: 'center',
    },
    secondaryLabel: {
      color: colors.primary,
      fontSize: 15,
      fontWeight: '600',
    },
    dangerLabel: {
      color: colors.danger,
      fontSize: 15,
      fontWeight: '600',
    },
    dangerBox: {
      marginTop: spacing.md,
      borderWidth: 1,
      borderColor: colors.danger,
      borderRadius: radius.md,
      padding: spacing.md,
      backgroundColor: colors.background,
    },
    dangerText: {
      color: colors.textSecondary,
      fontSize: 14,
      lineHeight: 20,
    },
    dangerButton: {
      marginTop: spacing.md,
      backgroundColor: colors.danger,
      borderRadius: radius.md,
      paddingVertical: spacing.md,
      alignItems: 'center',
      minHeight: minTouchTarget,
      justifyContent: 'center',
    },
    dangerButtonLabel: {
      color: colors.dangerContrast,
      fontSize: 16,
      fontWeight: '700',
    },
    legalLink: {
      paddingVertical: spacing.sm,
      minHeight: minTouchTarget,
      justifyContent: 'center',
    },
    legalLinkLabel: {
      color: colors.primary,
      fontSize: 15,
      fontWeight: '600',
    },
    providerLine: {
      color: colors.textSecondary,
      fontSize: 13,
      marginTop: spacing.sm,
    },
    providerWarn: {
      color: colors.danger,
      fontSize: 13,
      marginTop: spacing.xs,
    },
    conditionLine: {
      color: colors.textPrimary,
      fontSize: 15,
      marginTop: spacing.xs,
    },
    themeRow: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginTop: spacing.md,
    },
    themeChip: {
      flex: 1,
      paddingVertical: spacing.sm,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.background,
      minHeight: minTouchTarget,
    },
    themeChipActive: {
      backgroundColor: colors.primary,
      borderColor: colors.primary,
    },
    themeChipLabel: {
      color: colors.textPrimary,
      fontSize: 15,
      fontWeight: '600',
    },
    themeChipLabelActive: {
      color: colors.primaryContrast,
    },
    versionLine: {
      color: colors.textSecondary,
      fontSize: 13,
      textAlign: 'center',
      marginTop: spacing.lg,
    },
  });
