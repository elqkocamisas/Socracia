import Constants from 'expo-constants';

/** Canal de distribución de la compilación. */
export type AppVariant = 'prod' | 'test' | 'demo';

/** Datos de compilación que la interfaz muestra en el canal de pruebas. */
export interface BuildInfo {
  readonly variant: AppVariant;
  readonly build: string;
  readonly version: string;
}

/**
 * Lee el canal desde `extra` de la configuración de Expo.
 *
 * Un `extra` vacío, ausente o con un valor desconocido se trata como producción:
 * ante la duda, la app no debe anunciarse como banco de pruebas ni mostrar
 * herramientas que solo existen para probar.
 */
export function parseBuildInfo(
  extra: Record<string, unknown> | null | undefined,
  version: string,
): BuildInfo {
  const variant: AppVariant =
    extra?.variant === 'test' ? 'test' : extra?.variant === 'demo' ? 'demo' : 'prod';
  const rawBuild = extra?.testBuild;
  return {
    variant,
    build: typeof rawBuild === 'string' && rawBuild.length > 0 ? rawBuild : 'dev',
    version,
  };
}

const extra = Constants.expoConfig?.extra as Record<string, unknown> | undefined;

/** Información de esta compilación, resuelta una sola vez al cargar el módulo. */
export const BUILD_INFO: BuildInfo = parseBuildInfo(extra, Constants.expoConfig?.version ?? '0.0.0');

/** `true` si este APK es el de demostración (contenido y panel incluidos). */
export const IS_DEMO_BUILD = BUILD_INFO.variant === 'demo';

/**
 * `true` si este APK no es el publicable: banco de pruebas o demostración.
 *
 * Ambos canales comparten las herramientas de diagnóstico y el temario de
 * ejemplo; lo que cambia es la identidad del paquete y el texto que se muestra.
 */
export const IS_TEST_BUILD = BUILD_INFO.variant !== 'prod';
