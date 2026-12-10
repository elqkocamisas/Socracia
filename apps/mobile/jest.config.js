/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  testMatch: ['**/*.test.tsx', '**/*.test.ts'],
  // El primer render de un fichero de interfaz puede superar los 5 s por defecto
  // en un runner de CI compartido: la suite se volvía intermitente. 20 s deja
  // margen de sobra sin ocultar un cuelgue real.
  testTimeout: 20000,
  // `onnxruntime-react-native` enlaza código nativo y no carga en Node: en las
  // pruebas se sustituye por un doble que responde con tensores vacíos.
  moduleNameMapper: {
    '^onnxruntime-react-native$': '<rootDir>/src/__mocks__/onnxruntimeReactNative.ts',
  },
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|@sentry/react-native|native-base|react-native-svg|@socracia/.*))',
  ],
};
