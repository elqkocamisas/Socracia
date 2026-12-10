#!/usr/bin/env python3
"""Resume un informe JUnit de Maestro como tabla Markdown.

Uso: junit-summary.py <ruta-al-xml>
"""

from __future__ import annotations

import sys
from xml.etree import ElementTree


def main(ruta: str) -> int:
    try:
        arbol = ElementTree.parse(ruta)
    except (OSError, ElementTree.ParseError) as error:
        print(f"No se pudo leer el informe ({error}).")
        return 0

    casos = list(arbol.iter("testcase"))
    if not casos:
        print("El informe no contiene casos.")
        return 0

    print("| Caso | Resultado |")
    print("| --- | --- |")
    for caso in casos:
        fallo = caso.find("failure") is not None or caso.find("error") is not None
        estado = "❌ fallo" if fallo else "✅ ok"
        print(f"| {caso.get('name', 'sin nombre')} | {estado} |")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1] if len(sys.argv) > 1 else "smoke-junit.xml"))
