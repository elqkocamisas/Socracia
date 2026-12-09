# Despliegue web en Netlify (plan gratuito)

Este documento describe cómo publicar la **versión web** de Socracia en Netlify
sin coste y sin depender de la cola de EAS.

## Qué despliega y qué no

|                                                | Netlify                  | EAS / compilación local                 |
| ---------------------------------------------- | ------------------------ | --------------------------------------- |
| App usable en el móvil                         | Sí, desde el navegador   | Sí                                      |
| Instalable en la pantalla de inicio            | Sí, como PWA             | Sí, como app nativa                     |
| Acceso a las tiendas (App Store / Google Play) | **No**                   | **Sí**                                  |
| Coste                                          | Gratuito dentro del plan | Cuota gratuita limitada o equipo propio |
| Tiempo hasta tener algo usable                 | Minutos                  | Cola de compilación o SDK de Android    |

Las tiendas exigen un binario nativo (AAB/IPA) firmado. Netlify **no** produce
ese binario: es un CDN de estáticos. Sirve para tener la app operativa hoy, para
enseñarla y para probar el flujo completo en un teléfono real, no para publicar
en tiendas.

## Configuración incluida

`netlify.toml` en la raíz del repositorio:

- **build:** `npm ci` en el monorepo y `expo export --platform web` dentro de
  `apps/mobile`.
- **publish:** `apps/mobile/dist` (ignorado por Git).
- **SPA:** cualquier ruta sirve `index.html`, para que recargar en una pantalla
  interna no dé 404.
- **caché:** los bundles con hash se cachean un año; el `.wasm` de SQLite se
  sirve como `application/wasm`.

## Variables de entorno

En **Site settings → Environment variables**:

| Variable                   | Valor                          | Efecto si falta                                                             |
| -------------------------- | ------------------------------ | --------------------------------------------------------------------------- |
| `EXPO_PUBLIC_API_BASE_URL` | URL pública de la API (Render) | La app arranca en solo-dispositivo; cuenta y sincronización quedan apagadas |

`EXPO_PUBLIC_*` se incrusta en el bundle en tiempo de compilación: cambiarla
exige volver a desplegar.

## Pasos

### Con la interfaz de Netlify

1. Entrar en <https://app.netlify.com> y «Add new site → Import an existing
   project».
2. Autorizar GitHub y elegir `elqkocamisas/Socracia`.
3. Netlify detecta `netlify.toml`: no hay que rellenar comando ni directorio.
4. Añadir `EXPO_PUBLIC_API_BASE_URL` y desplegar.

Cada push a `main` vuelve a desplegar; las ramas generan _deploy previews_.

### Con la CLI

```bash
npx netlify-cli login
npx netlify-cli init            # vincula el directorio con el sitio
npx netlify-cli deploy --build --prod
```

Requiere un token personal (`NETLIFY_AUTH_TOKEN`) para uso no interactivo.

## Comprobar que funciona

En local, con la misma orden del build:

```bash
npm ci --no-audit --no-fund
cd apps/mobile && npx expo export --platform web --output-dir dist
cd dist && python3 -m http.server 8099
```

Abrir <http://localhost:8099>: debe verse el onboarding, y al omitirlo la
pantalla principal con «Adjuntar temario» y las pestañas Biblioteca, Progreso y
Cuenta. Ese recorrido se verificó en esta sesión sobre el commit `899d580`.

## Límites del plan gratuito

- 100 GB de tráfico y 300 minutos de build al mes.
- Un build concurrente.
- El sitio duerme solo si se usa Netlify Functions; los estáticos no.

Suficiente para uso personal, demos y revisión de tiendas.

## Privacidad en la versión web

- Los documentos y el progreso se guardan en el almacenamiento del navegador
  (OPFS/SQLite de `expo-sqlite`), no en Netlify.
- **Limpiar los datos del sitio borra el progreso.** En la app nativa el
  almacenamiento es del sistema y sobrevive a la limpieza del navegador.
- Sin `EXPO_PUBLIC_API_BASE_URL` no sale ningún dato del dispositivo.

## Por qué no sustituye a EAS

Un PWA no se puede subir a App Store ni a Google Play. Para las tiendas hace
falta:

- Android: un AAB firmado (`eas build --profile production` o Gradle local, ver
  `docs/build-apk-local.md`).
- iOS: un IPA firmado, que exige macOS o los servidores de EAS y una cuenta de
  desarrollador de Apple.

## Siguiente paso natural

El mismo sitio puede alojar la **política de privacidad y los términos** como
páginas HTML públicas, que es un requisito de las dos tiendas y hoy sigue
pendiente (`docs/store-release-checklist.md`, anexo final). Requiere generar
HTML desde `docs/privacy-policy.md` y `docs/terms-of-use.md`; no está hecho.
