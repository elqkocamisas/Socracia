/**
 * Firma el APK de pruebas con una clave propia y estable.
 *
 * Expo genera el proyecto Android firmando `release` con la clave de depuración,
 * que cada máquina (y cada runner de CI) recrea distinto: instalar una versión
 * nueva obligaría a desinstalar la anterior y perder los datos del banco de
 * pruebas. Este plugin añade una configuración `testRelease` con la clave
 * versionada en `keystore/` y la usa solo cuando la app se compila con
 * `APP_VARIANT=test`.
 *
 * La contraseña es pública a propósito: la clave no firma nada publicable y el
 * identificador `es.socracia.test` no existe en ninguna consola de tienda.
 */
const { withAppBuildGradle } = require('expo/config-plugins');

const SIGNING_CONFIG = `
        testRelease {
            storeFile file('../../keystore/socracia-test.keystore')
            storePassword 'socracia-test'
            keyAlias 'socracia-test'
            keyPassword 'socracia-test'
        }`;

module.exports = function withTestSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    if (cfg.modResults.language !== 'groovy') {
      throw new Error('withTestSigning: se esperaba un build.gradle en Groovy');
    }

    let source = cfg.modResults.contents;
    if (source.includes('testRelease')) {
      return cfg;
    }

    source = source.replace('signingConfigs {', `signingConfigs {${SIGNING_CONFIG}`);

    // El primer `signingConfigs.debug` es el de `debug`; el segundo, el de
    // `release`, que es el que hay que sustituir.
    const marker = 'signingConfig signingConfigs.debug';
    const first = source.indexOf(marker);
    const second = source.indexOf(marker, first + marker.length);
    if (first === -1 || second === -1) {
      throw new Error('withTestSigning: no se encontró la firma de release que sustituir');
    }
    source = `${source.slice(0, second)}signingConfig signingConfigs.testRelease${source.slice(second + marker.length)}`;

    cfg.modResults.contents = source;
    return cfg;
  });
};
