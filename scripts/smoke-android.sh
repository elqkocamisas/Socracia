#!/usr/bin/env bash
# Smoke del APK de pruebas sobre un emulador Android.
#
# Instala el APK, recorre el flujo mayéutico con Maestro y guarda capturas.
# Pensado para ejecutarse dentro del emulador de CI, no en un portátil con
# teléfono conectado (para eso basta `adb install` y abrir la app).
set -euo pipefail

APK="${1:?Uso: smoke-android.sh <ruta-del-apk> [salida]}"
OUT="${2:-artifacts}"
APP_ID="es.socracia.test"
MAESTRO_VERSION="2.13.0"
MAESTRO_DIR="/tmp/maestro-cli"

mkdir -p "$OUT"

log() { printf '\n== %s ==\n' "$*"; }

log "Instalando Maestro ${MAESTRO_VERSION}"
if [ ! -x "$MAESTRO_DIR/maestro/bin/maestro" ]; then
  mkdir -p "$MAESTRO_DIR"
  curl -fsSL -o /tmp/maestro.zip \
    "https://github.com/mobile-dev-inc/maestro/releases/download/cli-${MAESTRO_VERSION}/maestro.zip"
  # El checksum viene del mismo release: detecta una descarga corrupta o manipulada.
  curl -fsSL -o /tmp/maestro-checksums.txt \
    "https://github.com/mobile-dev-inc/maestro/releases/download/cli-${MAESTRO_VERSION}/checksums_sha256.txt"
  esperado=$(grep ' maestro.zip$' /tmp/maestro-checksums.txt | awk '{print $1}')
  obtenido=$(sha256sum /tmp/maestro.zip | awk '{print $1}')
  if [ -n "$esperado" ] && [ "$esperado" != "$obtenido" ]; then
    echo "Checksum de Maestro distinto: esperado $esperado, obtenido $obtenido" >&2
    exit 1
  fi
  unzip -q /tmp/maestro.zip -d "$MAESTRO_DIR"
fi
export PATH="$MAESTRO_DIR/maestro/bin:$PATH"
maestro --version

# El emulador de CI es lento y el lanzador del sistema se atasca: sus diálogos
# de «no responde» tapan la app y hacen fallar aserciones que sí se cumplen.
log "Silenciando diálogos del sistema y animaciones"
adb shell settings put global hide_error_dialogs 1
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0

log "Instalando el APK"
adb install -r "$APK"
adb shell pm list packages | grep -q "$APP_ID"
adb shell am force-stop "$APP_ID"

log "Ejecutando el recorrido"
# Un reintento: el primer arranque en frío del emulador tarda y agota esperas
# que en el segundo intento sobran. El fallo se registra igual si persiste.
for intento in 1 2; do
  set +e
  maestro test .maestro/smoke.yaml \
    --format junit \
    --output "$OUT/smoke-junit.xml" \
    --test-output-dir "$OUT" 2>&1 | tee "$OUT/smoke-maestro.log"
  estado=${PIPESTATUS[0]}
  set -e
  [ "$estado" -eq 0 ] && break
  [ "$intento" -eq 1 ] && log "Reintento del recorrido"
done

if [ "$estado" -ne 0 ]; then
  log "El recorrido falló; se guarda el log del sistema"
  adb logcat -d -t 800 > "$OUT/logcat.txt" || true
  adb shell screencap -p /sdcard/fallo.png || true
  adb pull /sdcard/fallo.png "$OUT/fallo.png" || true
  exit "$estado"
fi

log "Capturas"
find "$OUT" -name '*.png' -print | sort
echo "Smoke correcto."
