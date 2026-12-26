#!/usr/bin/env python3
"""Génère backend/domain_catalogue.py depuis shared/countries.ts.

shared/countries.ts est la liste des pays proposés à l'inscription (234).
Le catalogue domaines en dérive : un ccTLD par pays, aucune extension
ouverte par défaut, aucun prix registrar inventé (le prix ne vient que
de la réponse Netim en direct). Relancer après tout changement de la
liste des pays : python3 scripts/generate_domain_catalogue.py
"""

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "shared" / "countries.ts"
TARGET = ROOT / "backend" / "domain_catalogue.py"

# ccTLD réel différent du code ISO du pays.
CCTLD_EXCEPTIONS = {"GB": "uk"}
# Second niveau déjà vendu par Stockman (connu, pas deviné pour les autres pays).
EXTRA_EXTENSIONS = {"SN": ("com.sn",)}

ROW_RE = re.compile(
    r"\{\s*name:\s*'(?P<name>(?:[^'\\]|\\')*)',\s*code:\s*'(?P<code>[A-Z]{2})',"
    r"\s*flag:\s*'[^']*',\s*dialCode:\s*'(?P<dial>\+\d+)',\s*currency:\s*'(?P<currency>[A-Z]{3})'\s*\}"
)


def main() -> None:
    rows = []
    seen = set()
    for match in ROW_RE.finditer(SOURCE.read_text(encoding="utf-8")):
        code = match.group("code")
        if code in seen:
            continue
        seen.add(code)
        rows.append({
            "code": code,
            "name": match.group("name").replace("\\'", "'"),
            "dial_code": match.group("dial"),
            "currency": match.group("currency"),
            "cctld": CCTLD_EXCEPTIONS.get(code, code.lower()),
            "extra_extensions": EXTRA_EXTENSIONS.get(code, ()),
        })
    if len(rows) != 234:
        raise SystemExit(f"234 pays attendus à l'inscription, {len(rows)} lus dans {SOURCE}")

    lines = [
        '"""Catalogue domaines généré — ne pas éditer à la main.',
        "",
        "Source : shared/countries.ts (pays proposés à l'inscription), via",
        "scripts/generate_domain_catalogue.py. Un ccTLD par pays ; aucune",
        "extension n'est ouverte par défaut et aucun prix registrar n'est",
        "stocké ici : le prix ne vient que de la réponse Netim en direct.",
        '"""',
        "",
        "CATALOGUE_VERSION = 1",
        "",
        "# (code, nom, indicatif téléphonique, devise, ccTLD, extensions supplémentaires connues)",
        "COUNTRIES = (",
    ]
    for row in rows:
        lines.append(
            "    ({code!r}, {name!r}, {dial!r}, {currency!r}, {cctld!r}, {extra!r}),".format(
                code=row["code"], name=row["name"], dial=row["dial_code"],
                currency=row["currency"], cctld=row["cctld"],
                extra=tuple(row["extra_extensions"]),
            )
        )
    lines += [")", ""]
    TARGET.write_text("\n".join(lines), encoding="utf-8")
    print(f"{TARGET} : {len(rows)} pays")


if __name__ == "__main__":
    main()
