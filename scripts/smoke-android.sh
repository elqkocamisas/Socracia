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

log "Instalando el APK"
adb install -r "$APK"
adb shell pm list packages | grep -q "$APP_ID"
adb shell am force-stop "$APP_ID"

log "Ejecutando el recorrido"
set +e
maestro test .maestro/smoke.yaml \
  --format junit \
  --output "$OUT/smoke-junit.xml" \
  --test-output-dir "$OUT" 2>&1 | tee "$OUT/smoke-maestro.log"
estado=${PIPESTATUS[0]}
set -e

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
