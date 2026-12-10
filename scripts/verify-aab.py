#!/usr/bin/env python3
"""Comprueba que un AAB tiene lo mínimo para subirse a Google Play.

No valida la firma: eso lo hace `jarsigner -verify`. Aquí se revisa que el
paquete contenga manifiesto, código y el bundle de JavaScript, que es donde
aparecen los fallos de una compilación mal configurada.

Uso: verify-aab.py <ruta-al-aab>
"""

from __future__ import annotations

import sys
import zipfile

REQUERIDOS = (
    'BundleConfig.pb',
    'base/manifest/AndroidManifest.xml',
    'base/dex/classes.dex',
    'base/assets/index.android.bundle',
    'base/resources.pb',
)


def main(ruta: str) -> int:
    try:
        with zipfile.ZipFile(ruta) as aab:
            nombres = set(aab.namelist())
            tamano = aab.getinfo('base/assets/index.android.bundle').file_size
    except (OSError, KeyError, zipfile.BadZipFile) as error:
        print(f'❌ El AAB no se pudo leer: {error}')
        return 1

    faltan = [nombre for nombre in REQUERIDOS if nombre not in nombres]
    print('| Elemento | Estado |')
    print('| --- | --- |')
    for nombre in REQUERIDOS:
        estado = '✅' if nombre in nombres else '❌ falta'
        print(f'| `{nombre}` | {estado} |')
    print()
    if 'base/assets/index.android.bundle' in nombres:
        print(f'Bundle de JavaScript: **{tamano / 1024 / 1024:.1f} MB**')
    if faltan:
        print(f'❌ Faltan {len(faltan)} elementos obligatorios.')
        return 1
    print('✅ Estructura válida para subir.')
    return 0


if __name__ == '__main__':
    raise SystemExit(main(sys.argv[1] if len(sys.argv) > 1 else 'app-release.aab'))
