/* Transcription locale (Tesseract) — tout reste sur l'appareil */
const OCR = (() => {
  let workerP = null;
  function base(){ return new URL('.', location.href).href; }
  function getWorker(onProgress){
    if (!workerP){
      workerP = Tesseract.createWorker('fra', 1, {
        workerPath: base() + 'vendor/tesseract/worker.min.js',
        corePath: base() + 'vendor/tesseract/core',
        langPath: base() + 'lang',
        workerBlobURL: false, // CSP stricte : le moteur tourne depuis son propre fichier, pas depuis une adresse blob:
        gzip: true,
        cacheMethod: 'none',
        logger: m => { if (OCR._onProgress) OCR._onProgress(m); }
      }).catch(e => { workerP = null; throw e; });
    }
    return workerP;
  }
  function loadImage(blob){
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => { res(img); };
      img.onerror = rej;
      img.src = url;
    });
  }
  // Reconstitue le texte à partir de la géométrie des lignes :
  // écarte le « bruit » (bord de page, ombres, doigts, page voisine) mot par mot,
  // et retrouve les paragraphes grâce aux espaces entre lignes et aux retraits.
  const letterRatio = s => (s.match(/\p{L}/gu) || []).length / Math.max(1, s.replace(/\s/g,'').length);
  function isJunk(w){
    const t = w.text.trim();
    if (!t) return true;
    const lr = letterRatio(t);
    if (lr < 0.5 && !/^[«»—–\-:;!?…"'’.,()]+$/.test(t)) return true;   // ni lettres ni ponctuation
    return w.confidence < 35 || (t.length <= 2 && w.confidence < 60 && !/^(à|a|y|ô|ce|de|en|et|il|la|le|ne|on|ou|où|sa|se|si|ta|te|tu|un|je|me|ma|mon|ni|ça|du|au|l'|d'|n'|s'|c'|j'|qu'|m'|t')$/i.test(t));
  }
  function cleanLine(l){
    const ws = (l.words || []).filter(w => w.text.trim());
    if (!ws.length) return null;
    const h = Math.max(4, median(ws.map(w => w.bbox.y1 - w.bbox.y0)));
    // retire les débris en bout de ligne, surtout s'ils sont isolés par un grand blanc
    let a = 0, b = ws.length - 1;
    const gap = (i, j) => Math.abs(ws[j].bbox.x0 - ws[i].bbox.x1);
    while (a <= b && (isJunk(ws[a]) || (a < b && gap(a, a+1) > 2.5*h && ws[a].confidence < 80))) a++;
    while (b >= a && (isJunk(ws[b]) || (b > a && gap(b-1, b) > 2.5*h && ws[b].confidence < 80))) b--;
    const kept = ws.slice(a, b + 1);
    if (!kept.length) return null;
    const text = kept.map(w => w.text.trim()).join(' ');
    const letters = (text.match(/\p{L}/gu) || []).length;
    const conf = kept.reduce((s, w) => s + w.confidence, 0) / kept.length;
    if (letters < 2 || letterRatio(text) < 0.55 || conf < 40) return null;
    const yl = (kept[0].bbox.y0 + kept[0].bbox.y1) / 2, yr = (kept[kept.length-1].bbox.y0 + kept[kept.length-1].bbox.y1) / 2;
    return { text, yl, yr, x0: kept[0].bbox.x0, x1: kept[kept.length-1].bbox.x1, y0: Math.min(...kept.map(w=>w.bbox.y0)), y1: Math.max(...kept.map(w=>w.bbox.y1)), h };
  }
  function median(a){ if (!a.length) return 0; const s = [...a].sort((x,y)=>x-y); return s[Math.floor(s.length/2)]; }
  function fromBlocks(data){
    if (!data.blocks) return data.text || '';
    const lines = [];
    for (const b of data.blocks) for (const p of b.paragraphs) for (const l of p.lines){
      const c = cleanLine(l); if (c) lines.push(c);
    }
    if (!lines.length) return '';
    const h = median(lines.map(l => l.h));
    // page courbée : Tesseract coupe parfois une ligne en deux morceaux ; on les recolle
    for (let changed = true; changed;){
      changed = false;
      for (const f of lines){
        let best = null, bd = Infinity;
        for (const L of lines){
          if (L === f || f.x0 < L.x1 - h || f.x0 - L.x1 > 6*h) continue;
          const dy = Math.abs(f.yl - L.yr);
          if (dy < 0.6*h && dy < bd){ best = L; bd = dy; }
        }
        if (best){
          best.text += ' ' + f.text; best.x1 = f.x1; best.yr = f.yr;
          best.y0 = Math.min(best.y0, f.y0); best.y1 = Math.max(best.y1, f.y1);
          lines.splice(lines.indexOf(f), 1); changed = true; break;
        }
      }
    }
    lines.sort((a, b) => a.yl - b.yl);
    const steps = []; for (let i = 1; i < lines.length; i++){ const d = lines[i].yl - lines[i-1].yl; if (d > 0) steps.push(d); }
    const step = median(steps) || h * 1.5;
    const left = median(lines.map(l => l.x0)), right = median(lines.map(l => l.x1));
    const out = [];
    lines.forEach((l, i) => {
      const prev = lines[i-1];
      let brk = false;
      if (prev){
        const d = l.yl - prev.yl;
        if (d > step * 1.45) brk = true;                                                 // grand blanc entre deux lignes
        else if (l.x0 - left > 1.2*h && l.x0 - left < 6*h && prev.x0 - left < 0.8*h) brk = true;  // retrait de première ligne
        else if (right - prev.x1 > 4*h && /[.!?…»:]$/.test(prev.text)) brk = true;        // ligne précédente courte et finie
      }
      out.push((brk ? '\n\n' : (prev ? '\n' : '')) + l.text);
    });
    return out.join('');
  }
  const SIZE = 2000;   // côté le plus long de l'image lue : assez pour des lettres nettes, sans grossir le flou
  function canvasFor(img, rot, maxSide, crop){
    const w0 = img.naturalWidth, h0 = img.naturalHeight;
    const k = Math.min(1, maxSide / Math.max(w0, h0));
    const w = Math.round(w0*k), h = Math.round(h0*k);
    const c = document.createElement('canvas');
    const swap = rot % 180 !== 0;
    c.width = swap ? h : w; c.height = swap ? w : h;
    const g = c.getContext('2d');
    g.translate(c.width/2, c.height/2);
    g.rotate(rot * Math.PI/180);
    g.drawImage(img, -w/2, -h/2, w, h);
    let out = c;
    if (crop){
      const x = Math.round(crop.x*c.width), y = Math.round(crop.y*c.height);
      const cw = Math.max(10, Math.round(crop.w*c.width)), ch = Math.max(10, Math.round(crop.h*c.height));
      out = document.createElement('canvas'); out.width = cw; out.height = ch;
      out.getContext('2d').drawImage(c, x, y, cw, ch, 0, 0, cw, ch);
    }
    if (maxSide > 1500) flatten(out);   // aperçu et sens de lecture : image brute
    return out;
  }
  // Aplatit l'éclairage : divise chaque pixel par la luminosité moyenne autour de lui.
  // Les ombres et dégradés disparaissent, mais les lettres gardent leurs bords nuancés
  // (un seuillage noir/blanc les abîmait sur les photos un peu floues).
  function flatten(c){
    const g = c.getContext('2d', { willReadFrequently:true }), W = c.width, H = c.height;
    const im = g.getImageData(0,0,W,H), d = im.data;
    const gray = new Float32Array(W*H);
    for (let i=0,j=0;i<d.length;i+=4,j++) gray[j] = 0.299*d[i]+0.587*d[i+1]+0.114*d[i+2];
    const S = new Float64Array((W+1)*(H+1));
    for (let y=1;y<=H;y++){ let row=0; for (let x=1;x<=W;x++){ row += gray[(y-1)*W+x-1]; S[y*(W+1)+x] = S[(y-1)*(W+1)+x] + row; } }
    const r = Math.max(12, Math.round(Math.min(W,H)/25));
    const out = new Float32Array(W*H);
    for (let y=0;y<H;y++){ const y0=Math.max(0,y-r), y1=Math.min(H,y+r+1);
      for (let x=0;x<W;x++){ const x0=Math.max(0,x-r), x1=Math.min(W,x+r+1);
        const mean = (S[y1*(W+1)+x1]-S[y0*(W+1)+x1]-S[y1*(W+1)+x0]+S[y0*(W+1)+x0])/((x1-x0)*(y1-y0));
        out[y*W+x] = gray[y*W+x] / Math.max(1, mean); } }
    // fond de page → blanc, encre → noir, contraste renforcé
    for (let j=0,k=0;j<out.length;j++,k+=4){
      const v = Math.max(0, Math.min(255, (out[j] - 0.55) / 0.40 * 255));
      d[k]=d[k+1]=d[k+2]=v;
    }
    g.putImageData(im,0,0);
  }
  function score(data){
    const words = (data.words || data.blocks && data.blocks.flatMap(b=>b.paragraphs.flatMap(p=>p.lines.flatMap(l=>l.words))) || []);
    const good = words.filter(w => w.confidence > 70 && /[a-zàâçéèêëîïôûùüÿœ]{3,}/i.test(w.text));
    return good.length + (data.confidence || 0) / 100;
  }
  async function bestRotation(img){
    const w = await getWorker();
    let best = { rot:0, s:-1 };
    for (const rot of [0, 90, 270, 180]){
      const { data } = await w.recognize(canvasFor(img, rot, 1100), {}, { blocks:true });
      const s = score(data);
      if (s > best.s) best = { rot, s };
      if (best.s > 25 && rot === 0) break;
    }
    return best.rot;
  }
  function clean(raw){
    let t = raw.replace(/\r/g,'').replace(/[ \t]+/g,' ');
    t = t.replace(/(\p{L})[-‑–]\s*\n\s*(\p{Ll})/gu, '$1$2');   // mots coupés en fin de ligne
    const lines = t.split('\n').map(l => l.trim());
    const lens = lines.filter(l => l.length > 20).map(l => l.length).sort((a,b)=>a-b);
    const typical = lens.length ? lens[Math.floor(lens.length*0.7)] : 60;
    const paras = []; let cur = '';
    const flush = () => { if (cur.trim()) paras.push(cur.trim()); cur = ''; };
    for (let l of lines){
      if (!l){ flush(); continue; }
      if (/^\d{1,4}$/.test(l)) continue;                      // numéro de page
      if (l.length < 4 && !/[.!?…»]$/.test(l)) continue;       // débris (bord de page voisine)
      const bullet = /^[•·●▪◦*»\-–—]\s+/.test(l) || /^[eo©®]\s+[A-ZÀ-Ý]/.test(l);
      if (bullet){ flush(); l = l.replace(/^([•·●▪◦*»\-–—]|[eo©®])\s+/, ''); }
      cur += (cur ? ' ' : '') + l;
      if (/[.!?…»:]$/.test(l) && l.length < typical * 0.8) flush();   // ligne courte finie par un point : fin de paragraphe
    }
    flush();
    return paras.map(p => p.replace(/\s+([,.])/g,'$1').replace(/\s+([!?;:»])/g,' $1').replace(/«\s*/g,'« ').replace(/ {2,}/g,' ')).join('\n\n');
  }
  // Repère les colonnes de texte (ex. les deux pages d'un livre ouvert) d'après
  // la position des mots bien lus, pour ne pas mélanger les lignes des deux pages.
  function allWords(data){ return (data.blocks || []).flatMap(b => b.paragraphs.flatMap(p => p.lines.flatMap(l => l.words || []))); }
  function columns(data, W){
    const ws = allWords(data).filter(w => w.confidence > 55 && (w.text.match(/\p{L}/gu) || []).length >= 2);
    if (ws.length < 12) return null;
    const h = Math.max(4, median(ws.map(w => w.bbox.y1 - w.bbox.y0)));
    const B = 4, cov = new Uint16Array(Math.ceil(W / B) + 2);
    for (const w of ws) for (let x = Math.floor(w.bbox.x0 / B); x <= Math.floor(w.bbox.x1 / B); x++) cov[x]++;
    const runs = []; let cur = null;
    for (let i = 0; i < cov.length; i++){
      if (cov[i] >= 2){ if (cur && (i*B - cur.x1) < 2.5*h) cur.x1 = (i+1)*B; else { cur = { x0:i*B, x1:(i+1)*B }; runs.push(cur); } }
    }
    for (const r of runs) r.n = ws.filter(w => { const c = (w.bbox.x0 + w.bbox.x1)/2; return c >= r.x0 && c <= r.x1; }).length;
    const cols = runs.filter(r => r.n >= 4);
    if (cols.length < 2) return null;
    const maxN = Math.max(...cols.map(r => r.n)), maxW = Math.max(...cols.map(r => r.x1 - r.x0));
    // une page voisine coupée par le bord de la photo est écartée
    const kept = cols.filter(r => {
      if (r.n < 0.15 * maxN) return false;
      const edge = r.x0 < 0.03*W || r.x1 > 0.97*W;
      return !(edge && (r.x1 - r.x0 < 0.7*maxW || r.n < 0.5*maxN));
    });
    // chaque colonne s'étend jusqu'au milieu du blanc qui la sépare de ses voisines
    return kept.map(r => {
      const i = cols.indexOf(r), prev = cols[i-1], next = cols[i+1];
      return { x0: prev ? (prev.x1 + r.x0) / 2 : 0, x1: next ? (r.x1 + next.x0) / 2 : W };
    });
  }
  function slice(c, x0, x1){
    const o = document.createElement('canvas'); o.width = Math.round(x1 - x0); o.height = c.height;
    o.getContext('2d').drawImage(c, Math.round(x0), 0, o.width, c.height, 0, 0, o.width, c.height);
    return o;
  }
  async function transcribe(blobs, opts = {}){
    const w = await getWorker();
    const out = [];
    for (let i = 0; i < blobs.length; i++){
      const img = await loadImage(blobs[i]);
      if (opts.onStep) opts.onStep(`Page ${i+1}/${blobs.length} : recherche du sens de lecture…`);
      const rot = (opts.rotations && opts.rotations[i] != null) ? opts.rotations[i] : await bestRotation(img);
      if (opts.onStep) opts.onStep(`Page ${i+1}/${blobs.length} : lecture du texte…`);
      const crop = opts.crops && opts.crops[i];
      const c = canvasFor(img, rot, SIZE, crop);
      const { data } = await w.recognize(c, {}, { blocks:true, text:true });
      const cols = columns(data, c.width);
      if (cols && cols.length){
        const parts = [];
        for (let k = 0; k < cols.length; k++){
          if (opts.onStep) opts.onStep(`Page ${i+1}/${blobs.length} : lecture de la colonne ${k+1}/${cols.length}…`);
          const r = await w.recognize(slice(c, cols[k].x0, cols[k].x1), {}, { blocks:true, text:true });
          parts.push(clean(fromBlocks(r.data)));
        }
        out.push(parts.filter(Boolean).join('\n\n'));
      } else out.push(clean(fromBlocks(data)));
    }
    return out.join('\n\n');
  }
  return { transcribe, bestRotation: async blob => bestRotation(await loadImage(blob)), loadImage, canvasFor, warm: () => getWorker(), clean, _onProgress: null };
})();
