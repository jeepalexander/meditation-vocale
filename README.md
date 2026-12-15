# meditation-vocale
Application PWA de lecture audio de séance de méditation

Lecteur de méditations guidées, paragraphe par paragraphe, installable sur le téléphone.

Adresse : https://jeepalexander.github.io/meditation-vocale/

- Bibliothèque de textes enregistrée sur l'appareil
- Ajout d'un texte par photo (transcription Tesseract, sur l'appareil, hors ligne)
- Lecture avec la voix du téléphone, ou avec un audio importé (généré sur le Mac, découpé phrase par phrase)
- ✦ Voix Google : génère l'audio avec les voix françaises Chirp 3 HD de Google Cloud Text-to-Speech, via le relais du dossier `relais/` (la clé Google est le secret `GOOGLE_TTS_KEY` du Worker Cloudflare, jamais dans l'app)
- Fonctionne hors ligne une fois installée

Licences des composants : Tesseract.js (Apache 2.0).
