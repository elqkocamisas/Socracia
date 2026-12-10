/**
 * Configuración de la app con tres canales: producción, demostración y pruebas.
 *
 * - `APP_VARIANT=test` → `es.socracia.test`, «Socracia Test», esquina ámbar.
 * - `APP_VARIANT=demo` → `es.socracia.demo`, «Socracia Demo», esquina verde.
 * - sin variable → producción.
 *
 * Los dos canales extra conviven instalados con el de producción porque el
 * identificador es distinto, y sus compilaciones se instalan encima de sí
 * mismas porque la firma es estable (`plugins/withTestSigning.js`). Ninguno de
 * los dos es válido para las tiendas: la clave de firma es pública y sus
 * identificadores no están registrados en ninguna consola.
 */
const base = require('./app.json').expo;

/** Canales no publicables y su identidad visible. */
const CHANNELS = {
  test: {
    package: 'es.socracia.test',
    name: 'Socracia Test',
    scheme: 'socracia-test',
    icon: './assets/icon-test.png',
    adaptive: './assets/adaptive-icon-test.png',
  },
  demo: {
    package: 'es.socracia.demo',
    name: 'Socracia Demo',
    scheme: 'socracia-demo',
    icon: './assets/icon-demo.png',
    adaptive: './assets/adaptive-icon-demo.png',
  },
};

const VARIANT =
  process.env.APP_VARIANT === 'test'
    ? 'test'
    : process.env.APP_VARIANT === 'demo'
      ? 'demo'
      : 'prod';
const channel = CHANNELS[VARIANT];

const buildNumber = process.env.TEST_BUILD ?? 'dev';
const versionCode = Number(process.env.TEST_VERSION_CODE ?? 1000);

module.exports = {
  ...base,
  name: channel ? channel.name : base.name,
  scheme: channel ? channel.scheme : base.scheme,
  icon: channel ? channel.icon : base.icon,
  android: {
    ...base.android,
    package: channel ? channel.package : base.android.package,
    versionCode: channel ? versionCode : base.android.versionCode,
    ...(channel
      ? {
          icon: channel.icon,
          adaptiveIcon: {
            ...base.android.adaptiveIcon,
            foregroundImage: channel.adaptive,
          },
        }
      : {}),
  },
  ios: {
    ...base.ios,
    ...(channel ? { bundleIdentifier: channel.package } : {}),
  },
  plugins: channel ? [...base.plugins, './plugins/withTestSigning'] : base.plugins,
  extra: {
    ...base.extra,
    variant: VARIANT,
    testBuild: buildNumber,
  },
};
