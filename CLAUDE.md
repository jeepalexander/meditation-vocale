# Méditation vocale — règles de travail

- Une seule branche, `main`, servie par GitHub Pages (https://jeepalexander.github.io/meditation-vocale/). Plusieurs conversations peuvent travailler en même temps : `git pull` avant de commencer.
- Mises à jour : même principe que Belvédère. Chaque changement publié doit changer `APP_VERSION` dans `sw.js` **et** `app.js` et ajouter une entrée à `nouveautes.json` (phrases simples, en français, pour l'utilisatrice). Utiliser `python3 tools/release.py X.Y.Z "phrase" ...`.
- Le service worker télécharge la nouvelle version mais garde l'ancienne servie jusqu'à « Installer maintenant » ; la bibliothèque affiche un bandeau « Nouvelle version disponible » et le numéro de version en bas.
- Tout nouveau fichier servi doit être ajouté à `FILES` dans `sw.js`.
