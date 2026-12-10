# Banco de pruebas de Socracia

Guía para instalar el APK de pruebas y recorrer el servicio mayéutico de punta a
punta. Este canal **no es publicable**: sirve para decidir si el producto es
operable antes de invertir en la distribución en tiendas.

## Qué es y qué no es

| | APK de pruebas | App publicable |
| --- | --- | --- |
| Identificador | `es.socracia.test` | `com.socracia.app` |
| Nombre | Socracia Test | Socracia |
| Convive con la app real | Sí, se instalan las dos | — |
| Firma | `keystore/socracia-test.keystore` (pública) | Clave privada de producción |
| Backend conmutable desde la app | Sí | No |
| Temario de ejemplo | Sí | No |
| Informe de diagnóstico | Sí | No |
| Aviso en pantalla | Banner «Banco de pruebas» | — |

Como la firma es fija, **las actualizaciones se instalan encima** y conservan
documentos, progreso y modelo descargado. Si algún día cambia la clave, Android
pedirá desinstalar antes de instalar.

## Instalación

1. Descarga el artefacto `socracia-test-apk` de la última ejecución del flujo
   [APK Android](https://github.com/elqkocamisas/Socracia/actions/workflows/android-apk.yml)
   con `canal = test`.
2. Pasa el `.apk` al teléfono (cable, Drive, Telegram…).
3. En el teléfono, abre el archivo y acepta «instalar desde esta fuente» cuando
   Android lo pida.
4. Abre **Socracia Test**: verás el banner ámbar de banco de pruebas.

Requisitos: Android 8 o superior, ARM64. El modelo semántico (unos 23 MB) se
descarga la primera vez desde Ajustes → Modelo semántico; sin él la app funciona
en modo básico, con búsqueda por palabras.

## Recorrido de prueba (20 minutos)

Marca cada paso y anota lo que falle. El objetivo no es que «funcione», es
detectar dónde deja de ser usable.

| # | Paso | Qué observar |
| --- | --- | --- |
| 1 | Pantalla inicial → **Cargar temario de ejemplo** | Aparece «temario-ejemplo» en la biblioteca en menos de 5 s |
| 2 | Abrir el documento → empezar sesión | La primera pregunta cita el tema del fragmento, no una definición de diccionario |
| 3 | Responder **bien** (usa el texto del temario) | El feedback reconoce lo acertado y avanza |
| 4 | Responder **a medias** | Señala la parte que falta en vez de decir solo «incorrecto» |
| 5 | Responder **mal a propósito** | La laguna aparece registrada con su concepto |
| 6 | Volver a la biblioteca y adjuntar tu propio PDF | Se indexa y las preguntas citan **tu** documento como fuente |
| 7 | Progreso | Las lagunas del paso 5 están ahí y hay una recomendación de repaso |
| 8 | Ajustes → **Generar y compartir informe** | El texto incluye motor, fragmentos y milisegundos de la búsqueda |
| 9 | Ajustes → Banco de pruebas → **Forzar modo local** | Tras reiniciar servicios, todo sigue funcionando sin red (activa modo avión para comprobarlo) |
| 10 | Ajustes → **Borrar datos locales** | La biblioteca queda vacía y el modelo descargado se conserva |

### Qué anotar en cada fallo

- Paso del guion y qué esperabas ver.
- Texto exacto del mensaje de error, si lo hay.
- El informe de diagnóstico del paso 8.
- Modelo de teléfono y versión de Android.

## Panel de pruebas (Ajustes)

Solo existe en este canal.

| Control | Efecto |
| --- | --- |
| **Backend** | Cambia la URL del servidor sin recompilar. Vacío = la de la compilación. |
| **Forzar modo local** | Apaga la nube por completo: nada sale del dispositivo. |
| **Borrar datos locales** | Vacía la biblioteca y el progreso; conserva el modelo. |
| **Generar y compartir informe** | Mide una búsqueda real y compone el informe. |

## Cómo se construye

```bash
# Local, con Android SDK instalado
cd apps/mobile
APP_VARIANT=test TEST_BUILD=7 npx expo prebuild --platform android --no-install
cd android && ./gradlew assembleRelease

# En CI: Actions → APK Android → Run workflow
#   variante = release, canal = test
```

El flujo publica el APK como artefacto durante 30 días y verifica la firma antes
de subirlo.

## Decisiones que este canal deja fuera

- **No hay publicación en tiendas**: sin cuenta de desarrollador, sin revisión,
  sin metadatos. Eso llega cuando el servicio demuestre ser operable.
- **No hay actualizaciones automáticas**: cada compilación se descarga a mano.
  Si el banco de pruebas crece, el siguiente paso es Firebase App Distribution.
- **La clave de firma es pública a propósito**: no protege nada publicable y
  permite que cualquiera del equipo firme builds intercambiables.
