/**
 * Ajustes de enlazado automático de módulos nativos.
 *
 * `onnxruntime-react-native` es un paquete de la arquitectura antigua
 * (`ReactPackage.createNativeModules`): React Native 0.88 ya no lo expone en
 * `NativeModules`, así que su binding lanza al importarse y el modelo semántico
 * no se puede ejecutar en Android. Mantener el enlazado solo añadía 36 MB de
 * `libonnxruntime.so` por arquitectura a un APK que no podía usarlos.
 *
 * Se excluye en Android hasta que exista un paquete compatible con la
 * arquitectura nueva. La app no depende de él: `onnxSession` lo carga bajo
 * demanda y, si no está, sigue con la recuperación léxica.
 */
module.exports = {
  dependencies: {
    'onnxruntime-react-native': {
      platforms: {
        android: null,
      },
    },
  },
};
