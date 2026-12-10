# Clave de firma del canal de pruebas

`socracia-test.keystore` firma el APK que se compila con `APP_VARIANT=test`.

- Alias: `socracia-test`
- Contraseña del almacén y de la clave: `socracia-test`
- Formato: PKCS#12 (el JDK 17 lo lee sin configuración adicional)

Todo aquí es público a propósito. Esta clave **no** sirve para publicar: Google
Play rechaza identificadores no registrados y Apple exige un certificado de
desarrollador. Su único fin es que las actualizaciones del banco de pruebas se
instalen encima de la versión anterior sin desinstalar ni perder datos, cosa que
no ocurre si cada build se firma con la clave de depuración del runner.

Si alguna vez se publica, se genera una clave nueva y privada, y esta se queda
como está para los APK de prueba ya distribuidos.
