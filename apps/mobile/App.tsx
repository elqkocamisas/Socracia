import { useCallback, useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { openDatabaseAsync } from 'expo-sqlite';
import { requireOptionalNativeModule } from 'expo';
import {
  FallbackEmbeddingProvider,
  HashingEmbeddingProvider,
  inMemoryStorage,
  type EdgeLlmNativeModule,
} from '@socracia/core';

import { ImportScreen } from './src/screens/ImportScreen';
import { ProgressScreen } from './src/screens/ProgressScreen';
import { StudyScreen } from './src/screens/StudyScreen';
import { AccountScreen } from './src/screens/AccountScreen';
import { LegalScreen } from './src/screens/LegalScreen';
import { Onboarding } from './src/screens/Onboarding';
import { bootstrap, createServices, type AppServices } from './src/services/appServices';
import { ExpoDocumentPicker, ExpoFileReader } from './src/services/expoAdapters';
import { ExpoModelStorage, MODEL_BASE_DIRECTORY } from './src/services/expoModelStorage';
import { SemanticModelManager } from './src/services/semanticModel';
import { loadSemanticProvider } from './src/services/semanticEmbedding';
import { BUILD_INFO, IS_TEST_BUILD } from './src/services/appVariant';
import { createTestSettingsStore, DEFAULT_TEST_SETTINGS } from './src/services/testSettings';
import { ThemeProvider, useTheme } from './src/theme/ThemeProvider';
import { setProcessingPolicy } from './src/services/privacySettings';
import { minTouchTarget, radius, spacing, type ThemeColors } from './src/theme/tokens';

/**
 * Carga el módulo nativo on-device (`edge-llm`) si esta compilación lo incluye.
 *
 * `requireOptionalNativeModule` devuelve `null` en lugar de lanzar cuando el
 * módulo no existe, así que un build sin `edge-llm` (el actual: el paquete no
 * está instalado) sigue arrancando. Se devuelve `undefined` en ese caso para que
 * `bootstrap` lo trate como «no incluido» y no anuncie una degradación que nunca
 * ocurrió. Si en el futuro se instala un `edge-llm` funcional, se detectará aquí
 * y `bootstrap` lo sondeará antes de aceptarlo, sin tocar nada más.
 */
function loadEdgeLlmModule(): EdgeLlmNativeModule | undefined {
  try {
    return requireOptionalNativeModule<EdgeLlmNativeModule>('Mediapipe') ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * Arranca los servicios sobre SQLite y cae a memoria si la base no abre.
 *
 * Nunca se bloquea el arranque de la app por un fallo de almacenamiento: en el
 * peor caso el usuario puede trabajar sin persistencia y verá la advertencia.
 */
export const semanticModelManager = new SemanticModelManager(
  new ExpoModelStorage(),
  MODEL_BASE_DIRECTORY,
);

async function startServices(): Promise<{ services: AppServices; degraded: boolean }> {
  const picker = new ExpoDocumentPicker();
  const reader = new ExpoFileReader();
  const nativeModule = loadEdgeLlmModule();
  // El modelo semántico se monta aquí: si sus archivos están completos, la
  // recuperación pasa a ser semántica; si no, se mantiene la léxica. Nunca
  // bloquea el arranque ni lanza: un modelo corrupto se trata como ausente.
  const storage = new ExpoModelStorage();
  const semantic = await loadSemanticProvider(semanticModelManager, storage);
  // En el banco de pruebas el backend y el modo local se eligen en la app, así
  // que se leen antes de arrancar los servicios. En producción no se toca nada.
  const testSettings = IS_TEST_BUILD
    ? await createTestSettingsStore(MODEL_BASE_DIRECTORY).load()
    : DEFAULT_TEST_SETTINGS;
  try {
    const services = await bootstrap({
      picker,
      reader,
      openDatabase: openDatabaseAsync,
      nativeModule,
      ...(testSettings.apiBaseUrl ? { apiBaseUrl: testSettings.apiBaseUrl } : {}),
      ...(testSettings.offline ? { cloudAvailable: false } : {}),
      ...(testSettings.remoteEmbeddings ? { remoteEmbeddings: true } : {}),
      ...(semantic
        ? {
            embedding: {
              provider: new FallbackEmbeddingProvider(semantic, new HashingEmbeddingProvider(256)),
              onDeviceModel: true,
              degradedReason: null,
            },
          }
        : {}),
    });
    return { services, degraded: false };
  } catch {
    return {
      services: createServices({ storage: inMemoryStorage(), picker, reader }),
      degraded: true,
    };
  }
}

type BootState =
  | { readonly kind: 'arrancando' }
  | { readonly kind: 'listo'; readonly services: AppServices; readonly degraded: boolean };

/** Pantalla activa. La navegación del MVP es una máquina de estados explícita. */
type Route =
  | { readonly name: 'biblioteca' }
  | { readonly name: 'estudio'; readonly documentId: string }
  | { readonly name: 'progreso' }
  | { readonly name: 'cuenta' }
  | { readonly name: 'legal'; readonly documentId: string };

export default function App(): React.JSX.Element {
  const [boot, setBoot] = useState<BootState>({ kind: 'arrancando' });
  const [route, setRoute] = useState<Route>({ name: 'biblioteca' });
  const [onboardingDone, setOnboardingDone] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    void startServices().then((result) => {
      if (!cancelled) {
        setBoot({ kind: 'listo', services: result.services, degraded: result.degraded });
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Descargar el modelo cambia el proveedor de embeddings, y el índice guardado
  // se generó con el anterior. Se rehacen los servicios para que la biblioteca
  // se reindexe con el modelo nuevo sin reiniciar la app.
  const reloadServices = useCallback(() => {
    setBoot({ kind: 'arrancando' });
    void startServices().then((result) => {
      setBoot({ kind: 'listo', services: result.services, degraded: result.degraded });
    });
  }, []);

  // El onboarding solo se muestra la primera vez. Mientras se lee la marca se
  // mantiene la pantalla de arranque para no parpadear.
  useEffect(() => {
    if (boot.kind !== 'listo') {
      return;
    }
    let cancelled = false;
    void boot.services.onboardingStore.load().then((seen) => {
      if (!cancelled) {
        setOnboardingDone(seen);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [boot]);

  const goTo = useCallback((next: Route) => setRoute(next), []);

  const finishOnboarding = useCallback(
    (mode?: 'local-only' | 'allow-cloud') => {
      if (boot.kind === 'listo') {
        if (mode) {
          void setProcessingPolicy(boot.services, mode);
        }
        void boot.services.onboardingStore.save(true);
      }
      setOnboardingDone(true);
    },
    [boot],
  );

  // El proveedor de áreas seguras va por fuera de todo: en Android 16 el
  // edge-to-edge es obligatorio, así que sin insets la barra de estado tapa la
  // cabecera y la barra de navegación tapa las pestañas.
  return (
    <SafeAreaProvider>
      {boot.kind === 'arrancando' || onboardingDone === null ? (
        <ThemeProvider>
          <BootScreen />
        </ThemeProvider>
      ) : !onboardingDone ? (
        <ThemeProvider store={boot.services.themeStore}>
          <Onboarding
            onDone={finishOnboarding}
            onChoosePrivacy={(mode) => finishOnboarding(mode)}
          />
        </ThemeProvider>
      ) : (
        <ThemeProvider store={boot.services.themeStore}>
          <AppShell
            services={boot.services}
            degraded={boot.degraded}
            route={route}
            goTo={goTo}
            onReload={reloadServices}
          />
        </ThemeProvider>
      )}
    </SafeAreaProvider>
  );
}

function BootScreen(): React.JSX.Element {
  const { theme } = useTheme();
  const styles = makeStyles(theme.colors);
  return (
    <SafeAreaView style={styles.centered}>
      <StatusBar style={theme.scheme} />
      <ActivityIndicator color={theme.colors.primary} />
      <Text style={styles.muted}>Preparando Socracia…</Text>
    </SafeAreaView>
  );
}

function AppShell({
  services,
  degraded,
  route,
  goTo,
  onReload,
}: {
  readonly services: AppServices;
  readonly degraded: boolean;
  readonly route: Route;
  readonly goTo: (next: Route) => void;
  readonly onReload: () => void;
}): React.JSX.Element {
  const { theme } = useTheme();
  const styles = makeStyles(theme.colors);
  // El cuerpo respeta la barra de estado y la barra de pestañas respeta la de
  // navegación: sin estos rellenos, el edge-to-edge obligatorio de Android 16
  // dejaría la cabecera y las pestañas bajo las barras del sistema.
  const insets = useSafeAreaInsets();

  return (
    <View style={styles.root}>
      <StatusBar style={theme.scheme} />
      {IS_TEST_BUILD ? (
        <View
          testID="test-build-banner"
          style={[styles.testBanner, { paddingTop: insets.top + spacing.xs }]}
        >
          <Text style={styles.testBannerText}>
            Banco de pruebas · {BUILD_INFO.version} · {BUILD_INFO.build} · no publicable
          </Text>
        </View>
      ) : null}
      {degraded ? (
        <View testID="app-banner" style={[styles.banner, { paddingTop: insets.top + spacing.sm }]}>
          <Text style={styles.bannerText}>
            Modo sin guardado: el progreso no se conservará al cerrar la app.
          </Text>
        </View>
      ) : null}

      <View
        testID="app-body"
        style={[styles.body, degraded || IS_TEST_BUILD ? null : { paddingTop: insets.top }]}
      >
        {route.name === 'biblioteca' ? (
          <ImportScreen
            services={services}
            onStudy={(documentId) => goTo({ name: 'estudio', documentId })}
          />
        ) : null}
        {route.name === 'estudio' ? (
          <StudyScreen
            services={services}
            documentId={route.documentId}
            onFinish={() => goTo({ name: 'progreso' })}
            onExit={() => goTo({ name: 'biblioteca' })}
          />
        ) : null}
        {route.name === 'progreso' ? (
          <ProgressScreen services={services} onBack={() => goTo({ name: 'biblioteca' })} />
        ) : null}
        {route.name === 'cuenta' ? (
          <AccountScreen
            services={services}
            onOpenLegal={(documentId) => goTo({ name: 'legal', documentId })}
            modelManager={semanticModelManager}
            onModelInstalled={onReload}
            onReload={onReload}
          />
        ) : null}
        {route.name === 'legal' ? (
          <LegalScreen documentId={route.documentId} onBack={() => goTo({ name: 'cuenta' })} />
        ) : null}
      </View>

      <View testID="app-tabs" style={[styles.tabs, { paddingBottom: insets.bottom }]}>
        <TabButton
          label="Biblioteca"
          active={route.name === 'biblioteca'}
          onPress={() => goTo({ name: 'biblioteca' })}
        />
        <TabButton
          label="Progreso"
          active={route.name === 'progreso'}
          onPress={() => goTo({ name: 'progreso' })}
        />
        <TabButton
          label="Cuenta"
          active={route.name === 'cuenta' || route.name === 'legal'}
          onPress={() => goTo({ name: 'cuenta' })}
        />
      </View>
    </View>
  );
}

function TabButton({
  label,
  active,
  onPress,
}: {
  readonly label: string;
  readonly active: boolean;
  readonly onPress: () => void;
}): React.JSX.Element {
  const { theme } = useTheme();
  const styles = makeStyles(theme.colors);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={styles.tab}
    >
      <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{label}</Text>
    </Pressable>
  );
}

const makeStyles = (colors: ThemeColors): ReturnType<typeof StyleSheet.create> =>
  StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: colors.background,
    },
    body: {
      flex: 1,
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
    banner: {
      backgroundColor: colors.surface,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.md,
    },
    bannerText: {
      color: colors.textSecondary,
      fontSize: 13,
    },
    testBanner: {
      backgroundColor: colors.surfaceAlt,
      paddingBottom: spacing.xs,
      paddingHorizontal: spacing.md,
    },
    testBannerText: {
      color: colors.primary,
      fontSize: 12,
      fontWeight: '600',
    },
    tabs: {
      flexDirection: 'row',
      borderTopWidth: 1,
      borderTopColor: colors.border,
      backgroundColor: colors.surface,
    },
    tab: {
      flex: 1,
      paddingVertical: spacing.md,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: minTouchTarget,
      borderRadius: radius.sm,
    },
    tabLabel: {
      color: colors.textSecondary,
      fontSize: 14,
      fontWeight: '600',
    },
    tabLabelActive: {
      color: colors.primary,
    },
  });
