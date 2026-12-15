/* Relais Cloudflare pour « Méditation vocale ».
   Transmet la demande de voix à Google Cloud Text-to-Speech et autorise uniquement l'application à lire la réponse.
   La clé Google est gardée ici, dans le secret GOOGLE_TTS_KEY du Worker : elle n'est jamais dans l'application.
   Seules les voix françaises Chirp 3 HD sont acceptées, et un texte de 4 800 octets au plus par demande. */
const APP = 'https://jeepalexander.github.io';
const CORS = {
  'Access-Control-Allow-Origin': APP,
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400'
};
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    // Vérification rapide depuis un navigateur : ouvre l'adresse du relais
    if (req.method === 'GET') return json({ relais: 'ok', cle_google: !!env.GOOGLE_TTS_KEY });
    if (req.method !== 'POST' || req.headers.get('Origin') !== APP) return json({ error: 'acces_refuse' }, 403);
    if (!env.GOOGLE_TTS_KEY) return json({ error: 'cle_absente' }, 500);

    let q;
    try { q = await req.json(); } catch (e) { return json({ error: 'demande_illisible' }, 400); }
    const text = String(q.text || '').trim();
    const voice = String(q.voice || '');
    if (!/^fr-FR-Chirp3-HD-[A-Za-z]+$/.test(voice)) return json({ error: 'voix_refusee' }, 400);
    if (!text || new TextEncoder().encode(text).length > 4800) return json({ error: 'texte_trop_long' }, 400);
    const rate = Math.min(1.2, Math.max(0.7, Number(q.rate) || 1));

    const r = await fetch('https://texttospeech.googleapis.com/v1/text:synthesize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': env.GOOGLE_TTS_KEY },
      body: JSON.stringify({
        input: { text },
        voice: { languageCode: 'fr-FR', name: voice },
        audioConfig: { audioEncoding: 'MP3', speakingRate: rate }
      })
    });
    return new Response(r.body, { status: r.status, headers: { ...CORS, 'Content-Type': r.headers.get('Content-Type') || 'application/json' } });
  }
};
