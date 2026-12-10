/**
 * Configuración de la app con dos canales: producción y banco de pruebas.
 *
 * `APP_VARIANT=test` produce un paquete distinto (`es.socracia.test` en Android)
 * que convive instalado con el de producción, con icono propio y firma propia.
 * Ese APK sirve para probar la app a mano y no es válido para las tiendas: la
 * clave de firma es pública y el identificador no está registrado en ninguna
 * consola.
 */
const base = require('./app.json').expo;

const VARIANT = process.env.APP_VARIANT === 'test' ? 'test' : 'prod';
const IS_TEST = VARIANT === 'test';

/** Identificador del canal de pruebas: cuelga del de producción. */
const TEST_PACKAGE = 'es.socracia.test';

const testBuild = process.env.TEST_BUILD ?? 'dev';
const testVersionCode = Number(process.env.TEST_VERSION_CODE ?? 1000);

module.exports = {
  ...base,
  name: IS_TEST ? 'Socracia Test' : base.name,
  scheme: IS_TEST ? 'socracia-test' : base.scheme,
  icon: IS_TEST ? './assets/icon-test.png' : base.icon,
  android: {
    ...base.android,
    package: IS_TEST ? TEST_PACKAGE : base.android.package,
    versionCode: IS_TEST ? testVersionCode : base.android.versionCode,
    ...(IS_TEST
      ? {
          icon: './assets/icon-test.png',
          adaptiveIcon: {
            ...base.android.adaptiveIcon,
            foregroundImage: './assets/adaptive-icon-test.png',
          },
        }
      : {}),
  },
  ios: {
    ...base.ios,
    ...(IS_TEST ? { bundleIdentifier: 'es.socracia.test' } : {}),
  },
  plugins: IS_TEST ? [...base.plugins, './plugins/withTestSigning'] : base.plugins,
  extra: {
    ...base.extra,
    variant: VARIANT,
    testBuild,
  },
};
