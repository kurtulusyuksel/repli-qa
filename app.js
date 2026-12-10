const get = (id) => document.getElementById(id);
const form = get('question-form');
const waiting = get('waiting');
const audio = get('clip-audio');
const status = get('status');
const button = get('play');
const labels = {keyword: 'Anahtar kelime', llm: 'LLM', fallback: 'Güvenli fallback'};
const catalog = fetch('./catalog.json').then(response => {
  if (!response.ok) throw new Error('Katalog alınamadı.');
  return response.json();
});
catalog.catch(() => { status.textContent = 'KATALOG YÜKLENEMEDİ'; });
let clip;
let stopTimer;

const selectionEndpoint = document.querySelector('meta[name="selection-endpoint"]')?.content || './api/route';

async function localDecision(question) {
  const started = performance.now();
  const response = await fetch('./rules.json');
  if (!response.ok) throw new Error('Yerel kurallar bulunamadı.');
  const rules = await response.json();
  const query = question.toLocaleLowerCase('tr').replaceAll('ı', 'i')
    .normalize('NFKD').replace(/\p{M}/gu, '').trim().replace(/\s+/g, ' ');
  const decide = (clipId, reason) => {
    const fallback = clipId === 'yardim';
    return {clip_id: clipId, confidence: fallback ? 0 : 1, reason, fallback,
      layer: fallback ? 'fallback' : 'keyword',
      latency_ms: Math.round((performance.now() - started) * 1000) / 1000};
  };
  if (!query || question.length > 500 || new RegExp(rules.blocked).test(query)) {
    return decide('yardim', 'Girdi araç parçası seçimi kapsamında işlenemedi.');
  }
  let hits = Object.entries(rules.patterns)
    .filter(([, patterns]) => patterns.some(pattern => new RegExp(pattern).test(query)))
    .map(([id]) => id);
  if (hits.length === 2 && hits.includes('basinc') && hits.includes('tpms') && query.includes('uyari')) hits = ['tpms'];
  if (hits.length === 2 && hits.includes('aku') && hits.includes('sarj') && /isaret|simge/.test(query)) hits = ['sarj'];
  if (hits[0] === 'far' && hits.length === 1 && new RegExp(rules.procedure).test(query)) {
    return decide('yardim', 'Araç modeline özgü değişim adımları katalogda yok.');
  }
  return hits.length === 1 ? decide(hits[0], 'Katalogdaki parça ifadesi eşleşti.')
    : decide('yardim', hits.length > 1 ? 'Birden fazla parça eşleşti. Tek bir parçayı tarif et.'
      : 'Açık bir katalog eşleşmesi bulunamadı.');
}


const clock = seconds => {
  const whole = Math.floor(seconds);
  return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0');
};

function showProgress() {
  if (clip) get('progress').value = Math.max(0, Math.min(1,
    (audio.currentTime - clip.start_s) / (clip.end_s - clip.start_s)));
}

function checkEnd() {
  clearTimeout(stopTimer);
  if (!clip || audio.paused) return;
  const remaining = clip.end_s - audio.currentTime;
  if (remaining <= 0.025) {
    audio.pause();
    audio.currentTime = clip.end_s;
    get('progress').value = 1;
    return;
  }
  stopTimer = setTimeout(checkEnd, Math.max(10, remaining * 1000));
}

async function startClip() {
  if (!clip) return;
  if (audio.currentTime < clip.start_s || audio.currentTime >= clip.end_s - 0.05) {
    audio.currentTime = clip.start_s;
  }
  try {
    await audio.play();
  } catch {
    status.textContent = 'SESİ BAŞLATMAK İÇİN OYNAT DÜĞMESİNE BAS';
  }
}

audio.addEventListener('play', () => { button.textContent = 'Duraklat'; checkEnd(); });
audio.addEventListener('pause', () => {
  clearTimeout(stopTimer);
  button.textContent = 'Bölümü oynat';
});
audio.addEventListener('timeupdate', () => { showProgress(); checkEnd(); });
audio.addEventListener('seeked', checkEnd);
button.addEventListener('click', () => { if (audio.paused) void startClip(); else audio.pause(); });

document.querySelectorAll('[data-question]').forEach(button => {
  button.addEventListener('click', () => {
    get('question').value = button.dataset.question;
    get('question').focus();
  });
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  get('submit').disabled = true;
  audio.pause();
  clip = null;
  get('details').hidden = true;
  status.textContent = 'BEKLEME DÖNGÜSÜ';
  get('clip-title').textContent = 'Katalog taranıyor…';
  waiting.currentTime = 0;
  void waiting.play().catch(() => {});
  const submittedAt = performance.now();
  let decision;
  try {
    const rows = await catalog;
    try {
      const question = get('question').value;
      if (location.hostname.endsWith('.github.io') && selectionEndpoint === './api/route') {
        decision = await localDecision(question);
      } else {
      const response = await fetch(selectionEndpoint, {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({question: get('question').value}),
        signal: AbortSignal.timeout(4000)
      });
      if (!response.ok) throw new Error('Servis hatası');
      decision = await response.json();
      }
      clip = rows.find(row => row.clip_id === decision.clip_id);
      if (!clip || !Object.hasOwn(labels, decision.layer)) throw new Error('Geçersiz katalog seçimi');
    } catch {
      clip = rows.find(row => row.clip_id === 'yardim');
      decision = {reason: 'Bağlantı sorunu nedeniyle hazır yardım bölümü seçildi.',
        layer: 'fallback', latency_ms: Math.round(performance.now() - submittedAt)};
    }
    const delay = 500 - (performance.now() - submittedAt);
    if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
    waiting.pause();
    const source = new URL(clip.source_url, document.baseURI);
    audio.src = source.href;
    audio.currentTime = clip.start_s;
    get('source').href = source.href;
    get('clip-title').textContent = clip.title;
    get('times').textContent = clock(clip.start_s) + ' – ' + clock(clip.end_s);
    get('metrics').textContent = labels[decision.layer] + ' · ' + decision.latency_ms + ' ms';
    get('transcript').textContent = clip.transcript;
    get('reason').textContent = decision.reason;
    get('progress').value = 0;
    status.textContent = 'SEÇİLEN KAYIT BÖLÜMÜ';
    get('details').hidden = false;
    void startClip();
  } catch {
    status.textContent = 'KATALOG HATASI';
    get('clip-title').textContent = 'Katalog şu anda açılamıyor.';
  } finally {
    waiting.pause();
    get('submit').disabled = false;
  }
});
