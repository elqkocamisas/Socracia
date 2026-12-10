# APK de demostración

Paquete instalable para enseñar la app en cualquier teléfono Android, sin
publicar en tiendas ni pedir cuentas. Convive con la app de producción porque
usa un identificador propio.

## Descarga

| Dato | Valor |
| --- | --- |
| Enlace | <https://github.com/elqkocamisas/Socracia/releases/download/demo-1.0.0-b15/socracia-demo-1.0.0-b15.apk> |
| Publicación | prepublicación `demo-1.0.0-b15` |
| Paquete | `es.socracia.demo` |
| Nombre en el cajón de apps | Socracia Demo |
| Versión | 1.0.0 (versionCode 15) |
| Arquitecturas | arm64-v8a, armeabi-v7a, x86_64 |
| Tamaño | 54,2 MB (56 846 839 bytes) |
| Firma | clave de release del repositorio, esquema v2/v3 |
| SHA-256 | `89022effc3a4ef01e71ee3668bed72a50baab0407251456e6bd025343040bc57` |
| Mínimo | Android 7.0 (API 24) |

El repositorio es público: el enlace se abre directamente en el teléfono y el
navegador descarga el APK. No hace falta cuenta de GitHub.

## Instalación

1. Abrir el enlace en el teléfono.
2. Aceptar el aviso de Android sobre instalar aplicaciones de origen
   desconocido («Instalar de todos modos»).
3. Abrir «Socracia Demo» desde el cajón de aplicaciones.

Si ya hay una versión anterior instalada, se actualiza encima sin borrar el
progreso: la firma no cambia.

## Recorrido de demostración (10 minutos)

1. **Onboarding.** Tres pantallas explican el método. «Omitir» salta.
2. **Biblioteca.** «Cargar temario de ejemplo» indexa un temario de muestra de
   procedimiento administrativo. Aparece con su nombre y su tamaño.
3. **Estudiar.** La app formula una pregunta mayéutica anclada a un fragmento:
   «¿Por qué existe «procedimiento administrativo»? Explica la causa o
   necesidad que lo origina». Debajo, la fuente exacta.
4. **Responder mal a propósito.** Escribir algo vago. La app no castiga:
   devuelve una pista que reformula el problema y ofrece reintentar.
5. **Progreso.** La pestaña de progreso recoge la laguna detectada y propone
   qué repasar primero.
6. **Cuenta.** En este canal aparecen el banco de pruebas y el diagnóstico: mide
   una búsqueda real en el teléfono y compone un informe para compartir.

Todo ocurre en el dispositivo. La app solo usa la red para el modelo semántico
opcional y para el backend de sincronización si se inicia sesión.

## Qué funciona sin conexión

- Importar documentos (PDF, TXT, MD) y consultarlos.
- Indexar, buscar y generar preguntas sobre el material.
- Evaluar respuestas, detectar lagunas y programar repasos.
- Ver el progreso y el historial.

## Qué está desactivado en esta compilación

- **Modelo semántico (ONNX).** El paquete nativo
  `onnxruntime-react-native` es de la arquitectura antigua de React Native y
  React Native 0.88 ya no lo expone en Android: su binding lanza al importarse.
  Se excluyó del enlazado (D-086) para no arrastrar 36 MB por arquitectura que
  no podían usarse. La app lo detecta y avisa en la tarjeta del modelo; la
  búsqueda sigue funcionando por palabras (D-084).
- **Publicación en tiendas.** Este APK no es publicable: usa la firma del
  repositorio y un paquete propio. Para Play está el AAB de `android-aab.yml`.

El canal de demostración no incluye el panel del banco de pruebas, así que el
interruptor «Embeddings en el servidor» (D-089) solo aparece en la compilación
`es.socracia.test`.

## Cómo se genera

```bash
gh workflow run android-apk.yml \
  --ref mvp/m1-smoke-emulador \
  -f variante=release -f canal=demo
```

El flujo `android-apk.yml` hace prebuild, compila las tres arquitecturas
(`-PreactNativeArchitectures=arm64-v8a,armeabi-v7a,x86_64`), localiza el APK y
lo deja como artefacto. El canal `demo` fija `APP_VARIANT=demo`:
`app.config.js` cambia el paquete, el nombre, el esquema y el icono.

## Verificación sobre el binario

| Comprobación | Resultado |
| --- | --- |
| Paquete y versión en `AndroidManifest.xml` | `es.socracia.demo`, 1.0.0 (14) |
| Arquitecturas presentes | arm64-v8a, armeabi-v7a, x86_64 |
| Firma v2/v3 | presente |
| `assets/index.android.bundle` incluido | sí |
| `scripts/scan-apk.mjs` | 0 secretos; apunta a `socracia.onrender.com` |
| Bibliotecas ONNX | ausentes (excluidas a propósito) |
| Descarga anónima | `HTTP 200`, 56 846 807 bytes |

El comportamiento en pantalla se comprueba con el recorrido de
`.maestro/smoke.yaml` sobre el APK gemelo del canal de pruebas, que comparte
código y solo cambia el identificador (`docs/test-bench.md`).

## Limitaciones conocidas

- El diálogo de instalación de origen desconocido lo pinta Android; en algunos
  fabricantes hay que esperar unos segundos a que el antivirus del sistema
  termine de revisar el archivo.
- El APK no incluye el modelo semántico: la primera respuesta tras importar un
  documento tarda un par de segundos en indexar.
- Las capturas de tienda de `apps/mobile/store/` no salen de este binario; se
  generan por separado con `npm run generate:screenshots`.
