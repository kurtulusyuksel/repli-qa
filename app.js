const get = (id) => document.getElementById(id);
const form = get('question-form');
const waiting = get('waiting');
const audio = get('clip-audio');
const status = get('status');
const button = get('play');
const labels = {keyword: 'Anahtar kelime', llm: 'LLM', fallback: 'Güvenli fallback'};
const sources = {
  'gorus-ve-kabin': 'Görüş ve kabin',
  'tekerlek-ve-guvenlik': 'Tekerlek ve güvenlik',
  'motor-ve-elektrik': 'Motor ve elektrik'
};
const sourceId = row => row.source_url.split('/').pop().replace(/\.mp3$/, '');
const normalize = text => text.toLocaleLowerCase('tr').replaceAll('ı', 'i')
  .normalize('NFKD').replace(/\p{M}/gu, '').trim().replace(/\s+/g, ' ');
const catalog = fetch('./catalog.json?v=tarif4').then(response => {
  if (!response.ok) throw new Error('Katalog alınamadı.');
  return response.json();
});
catalog.catch(() => { status.textContent = 'KATALOG YÜKLENEMEDİ'; });
let clip;
let stopTimer;
let selectedVideo;
const videos = fetch('./videos.json?v=all20').then(response => response.ok ? response.json() : {}).catch(() => ({}));

const selectionEndpoint = document.querySelector('meta[name="selection-endpoint"]')?.content || './api/route';
const staticMode = location.hostname.endsWith('.github.io') && selectionEndpoint === './api/route';
const localRules = staticMode
  ? fetch('./rules.json?v=tarif4').then(response => {
      if (!response.ok) throw new Error('Yerel kurallar bulunamadı.');
      return response.json();
    })
  : null;
localRules?.catch(() => {});


async function localDecision(question) {
  const rules = await localRules;
  const started = performance.now();
  const query = normalize(question);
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

function stopVideo() {
  get('video-panel').hidden = true;
  get('video-frame').removeAttribute('src');
}

function showVideo() {
  if (!selectedVideo) return;
  audio.pause();
  const video = selectedVideo;
  const original = new URL(video.source_url);
  const id = original.searchParams.get('v');
  if (original.hostname !== 'www.youtube.com' || !id || !/^[A-Za-z0-9_-]{11}$/.test(id)) return;
  const embed = new URL('https://www.youtube-nocookie.com/embed/' + id);
  embed.search = new URLSearchParams({
    start: video.start_s, end: video.end_s, autoplay: 1, rel: 0, playsinline: 1,
    enablejsapi: 1, origin: location.origin
  }).toString();
  original.searchParams.set('t', video.start_s);
  get('video-title').textContent = video.title;
  get('video-chapter').textContent = video.chapter;
  get('video-credit').textContent = video.credit + ' · ' + clock(video.start_s) + ' – ' + clock(video.end_s);
  get('video-source').href = original.href;
  get('video-frame').title = video.title;
  get('video-frame').src = embed.href;
  get('audio-panel').hidden = true;
  get('video-option').hidden = true;
  get('video-panel').hidden = false;
  get('video-panel').scrollIntoView({block: 'nearest'});
}

get('switch-audio').addEventListener('click', () => {
  stopVideo();
  get('audio-panel').hidden = false;
  get('video-option').hidden = !selectedVideo;
  void startClip();
});
get('switch-video').addEventListener('click', showVideo);

function present(row, label, reason, video = null, playAudio = true) {
  stopVideo();
  selectedVideo = video;
  get('audio-panel').hidden = false;
  get('video-option').hidden = !selectedVideo;
  if (selectedVideo) {
    const original = new URL(selectedVideo.source_url);
    original.searchParams.set('t', selectedVideo.start_s);
    get('direct-video').href = original.href;
    get('video-option-time').textContent = selectedVideo.credit + ' · ' +
      clock(selectedVideo.start_s) + ' – ' + clock(selectedVideo.end_s);
  } else {
    get('direct-video').removeAttribute('href');
  }
  clip = row;
  const source = new URL(row.source_url, document.baseURI);
  source.searchParams.set('v', 'all20');
  audio.src = source.href;
  audio.currentTime = row.start_s;
  get('source').href = source.href;
  get('clip-title').textContent = row.title;
  get('times').textContent = clock(row.start_s) + ' – ' + clock(row.end_s);
  get('metrics').textContent = label;
  get('transcript').textContent = row.transcript;
  get('reason').textContent = reason;
  get('progress').value = 0;
  get('source-range').style.left = '0%';
  get('source-range').style.width = '0%';
  get('source-caption').textContent = sources[sourceId(row)] + ' · ' +
    (row.end_s - row.start_s).toFixed(1).replace('.', ',') + ' saniyelik bölüm';
  status.textContent = 'SEÇİLEN KAYIT BÖLÜMÜ';
  get('details').hidden = false;
  if (playAudio) void startClip();
}

audio.addEventListener('loadedmetadata', () => {
  if (!clip || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
  get('source-range').style.left = (clip.start_s / audio.duration * 100) + '%';
  get('source-range').style.width = ((clip.end_s - clip.start_s) / audio.duration * 100) + '%';
});

Promise.all([catalog, videos]).then(([rows, media]) => {
  const topics = rows.filter(row => row.clip_id !== 'yardim');
  const search = get('catalog-search');
  const container = get('catalog-list');
  get('catalog-count').textContent = topics.length + ' konu';

  function openTopic(row, video, videoFirst = false) {
    if (get('submit').disabled) return;
    audio.pause();
    present(row, 'Katalog önizlemesi', 'Bu konuyu listeden doğrudan açtın.', video, !videoFirst);
    if (videoFirst) showVideo();
    else get('clip-title').scrollIntoView({block: 'nearest'});
  }

  function render() {
    const query = normalize(search.value);
    const matches = topics.filter(row =>
      normalize([row.title, media[row.clip_id]?.title || '', ...row.tags].join(' ')).includes(query));
    container.replaceChildren(...matches.map(row => {
      const video = media[row.clip_id];
      const card = document.createElement('article');
      card.className = 'topic-card';
      const title = document.createElement('h3');
      title.textContent = row.title;
      const note = document.createElement('p');
      note.textContent = sources[sourceId(row)] + ' · ' + Math.round(row.end_s - row.start_s) + ' sn ses';
      const actions = document.createElement('div');
      actions.className = 'topic-actions';
      const listen = document.createElement('button');
      listen.type = 'button';
      listen.textContent = 'Dinle';
      listen.addEventListener('click', () => openTopic(row, video));
      actions.append(listen);
      if (video) {
        const watch = document.createElement('button');
        watch.type = 'button';
        watch.textContent = 'Videoyu izle';
        watch.addEventListener('click', () => openTopic(row, video, true));
        const link = document.createElement('a');
        const url = new URL(video.source_url);
        url.searchParams.set('t', video.start_s);
        link.href = url.href;
        link.textContent = 'YouTube ↗';
        link.setAttribute('aria-label', row.title + ' konusunu YouTube’da aç');
        actions.append(watch, link);
      }
      card.append(title, note, actions);
      return card;
    }));
    get('search-status').textContent = query ? matches.length + ' eşleşme' : '';
    if (!matches.length) container.textContent = 'Bu aramayla eşleşen konu bulunamadı.';
  }

  search.addEventListener('input', render);
  get('catalog-search-form').addEventListener('submit', event => {
    event.preventDefault();
    get('catalog-title').focus();
  });
  render();
}).catch(() => {});

document.querySelectorAll('[data-question], [data-featured-question]').forEach(button => {
  button.addEventListener('click', () => {
    get('question').value = button.dataset.question || button.dataset.featuredQuestion;
    form.requestSubmit();
  });
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (get('submit').disabled) return;
  get('submit').disabled = true;
  audio.pause();
  stopVideo();
  clip = null;
  get('details').hidden = true;
  status.textContent = 'BEKLEME DÖNGÜSÜ';
  get('clip-title').textContent = 'Katalog taranıyor…';
  waiting.currentTime = 0;
  void waiting.play().catch(() => {});
  const submittedAt = performance.now();
  let decision;
  try {
    const [rows, media] = await Promise.all([catalog, videos]);
    try {
      const question = get('question').value;
      if (staticMode) {
        decision = await localDecision(question);
      } else {
        const response = await fetch(selectionEndpoint, {
          method: 'POST', headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({question}),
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
    present(clip, labels[decision.layer] + ' · ' + decision.latency_ms + ' ms', decision.reason, media[clip.clip_id]);
  } catch {
    status.textContent = 'KATALOG HATASI';
    get('clip-title').textContent = 'Katalog şu anda açılamıyor.';
  } finally {
    waiting.pause();
    get('submit').disabled = false;
  }
});
