#!/usr/bin/env python3
"""Publie une nouvelle version de Méditation vocale.

  python3 tools/release.py 1.0.1 "Phrase de nouveauté" ["Autre phrase" ...]

Met le numéro dans sw.js et app.js (APP_VERSION), ajoute les phrases à nouveautes.json,
fait le commit et l'envoie sur main. Sans changement de sw.js, le téléphone ne voit pas la mise à jour.
"""
import json, re, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

def main():
    if len(sys.argv) < 3 or not re.fullmatch(r"\d+\.\d+\.\d+", sys.argv[1]):
        sys.exit(__doc__)
    version, news = sys.argv[1], sys.argv[2:]
    subprocess.run(["git", "-C", str(ROOT), "pull", "-q", "--rebase", "origin", "main"], check=True)
    for name in ("sw.js", "app.js"):
        p = ROOT / name
        text, n = re.subn(r"const APP_VERSION = '[^']*';", f"const APP_VERSION = '{version}';", p.read_text())
        if n != 1:
            sys.exit(f"APP_VERSION introuvable dans {name}")
        p.write_text(text)
    nj = ROOT / "nouveautes.json"
    data = json.loads(nj.read_text())
    data[version] = news
    nj.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    subprocess.run(["git", "-C", str(ROOT), "add", "sw.js", "app.js", "nouveautes.json"], check=True)
    subprocess.run(["git", "-C", str(ROOT), "commit", "-q", "-m", f"Version {version}"], check=True)
    subprocess.run(["git", "-C", str(ROOT), "push", "-q", "origin", "HEAD:main"], check=True)
    print(f"Version {version} publiée.")

if __name__ == "__main__":
    main()
