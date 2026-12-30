// Защита: сайт нельзя открыть внутри чужой страницы (подмена кнопок)
if (top !== self) {
  try { top.location.href = self.location.href; }
  catch { document.documentElement.hidden = true; }
}

// Публичная страница: релизы, пресейв, плеер, ссылки на релизы и цвета из обложек
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const ARTIST = 'Галина Провансаль';
const BASE_TITLE = document.title;
const DEFAULT = { c1: '#6b1a4d', c2: '#22041a' };
const FALLBACK_COVER = 'assets/artist.jpg';

// Ссылки из базы пускаем только на https (Supabase) и на свои файлы в assets/.
// Кавычки, скобки, пробелы и угловые скобки отсекаем: ссылка не сломает CSS или разметку.
const SAFE = /^(https:\/\/|assets\/)[^\s"'()\\<>]+$/;
const safeUrl = u => (typeof u === 'string' && u.length < 2048 && SAFE.test(u) ? u : '');
const coverUrl = u => safeUrl(u) || FALLBACK_COVER;

// Адрес релиза: #/release/ID. По нему сайт сразу открывает нужный релиз
const ROUTE = /^#\/release\/([A-Za-z0-9_-]{1,64})$/;
const releaseHash = id => `#/release/${id}`;
const releaseLink = id => `${location.origin}${location.pathname}${releaseHash(id)}`;

// Подключена ли база (если CDN Supabase не загрузился, страница не падает)
function hasDb() {
  try { return !!db; } catch { return false; }
}

// Иконки. currentColor берёт цвет кнопки
const ICONS = {
  play: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
  pause: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1.2"/><rect x="14" y="5" width="4" height="14" rx="1.2"/></svg>',
  shuffle: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7h3c4 0 5 10 9 10h3M3 17h3c2 0 3-2.5 4-5M14 7c-1 1.5-2 3-3 4.5M17 4l3 3-3 3M17 14l3 3-3 3"/></svg>',
  share: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M8 7l4-4 4 4M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>'
};

// Элементы, которые обновляются часто, находим один раз
const audio = $('audio');
audio.preload = 'metadata';
const pBar = $('pBar'), seek = $('seek'), tCur = $('tCur'), tDur = $('tDur'), topbar = $('topbar');

let releases = [], mainTracks = [], openedRel = null, openedTracks = [];
let queue = [], pos = 0, showAllSongs = false, lastIcon = '', scrubbing = false, topShown = false;
let loaded = false;

// ---------- утилиты ----------
const setText = (node, v) => { if (node.textContent !== v) node.textContent = v; };

function toast(text) {
  const t = $('toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('show'), 2600);
}
const dateRu = d => {
  const date = d ? new Date(d + 'T00:00') : null;
  return date && !isNaN(date)
    ? date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })
    : '';
};
const kind = r => r.type === 'album' ? 'Альбом' : 'Сингл';
const year = r => (r.date || '').slice(0, 4).replace(/\D/g, '');
const fmt = s => isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00';
const plural = (n, [one, few, many]) =>
  `${n} ${n % 10 === 1 && n % 100 !== 11 ? one : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) ? few : many}`;
const shuffled = a => [...a].sort(() => Math.random() - 0.5);
const sortReleases = list => list.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
// Отбрасываем испорченные записи, чтобы одна кривая запись не ломала страницу
const normalize = list => list
  .filter(r => r && typeof r.id === 'string' && Array.isArray(r.tracks))
  .map(r => ({ ...r, tracks: r.tracks.filter(t => t && typeof t.title === 'string') }));
// У каждого трека есть обложка и название релиза (нужно для экрана блокировки)
const tracksOf = list => list.filter(r => !r.upcoming).flatMap(r =>
  r.tracks.filter(t => safeUrl(t.file)).map(t => ({ ...t, cover: r.cover, rel: r.title })));
const saved = id => { try { return localStorage.getItem('ps_' + id); } catch { return null; } };

// ---------- цвета из обложки ----------
const cache = new Map();
const rgb = (r, g, b, k) => `rgb(${r * k | 0},${g * k | 0},${b * k | 0})`;

function paletteFrom(img) {
  const S = 32;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, S, S);
  const px = ctx.getImageData(0, 0, S, S).data;

  // группируем похожие цвета и ищем самый заметный
  const buckets = new Map();
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i], g = px[i + 1], b = px[i + 2];
    const lum = (r * 299 + g * 587 + b * 114) / 1000;
    if (lum < 30 || lum > 235) continue; // почти чёрное и белое пропускаем
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const sat = max ? (max - min) / max : 0;
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const v = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0, s: 0 };
    v.n++; v.r += r; v.g += g; v.b += b; v.s += sat;
    buckets.set(key, v);
  }
  let best = null, score = -1;
  for (const v of buckets.values()) {
    const s = v.n * (0.5 + v.s / v.n); // насыщенные цвета важнее серых
    if (s > score) { score = s; best = v; }
  }
  if (!best) return DEFAULT;
  const r = best.r / best.n, g = best.g / best.n, b = best.b / best.n;
  return { c1: rgb(r, g, b, 0.7), c2: rgb(r, g, b, 0.2) };
}

// Красит страницу, блок или плеер в цвета обложки (фон не размывается)
function tint(src, target = document.documentElement) {
  target.dataset.tint = src || '';
  const apply = p => {
    target.style.setProperty('--c1', p.c1);
    target.style.setProperty('--c2', p.c2);
  };
  if (!src) return apply(DEFAULT);
  if (cache.has(src)) return apply(cache.get(src));
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    let p;
    try { p = paletteFrom(img); } catch { p = DEFAULT; }
    cache.set(src, p);
    if (target.dataset.tint === src) apply(p);
  };
  img.onerror = () => {
    cache.set(src, DEFAULT);
    if (target.dataset.tint === src) apply(DEFAULT);
  };
  img.src = src;
}

// ---------- разметка ----------
const presaveBtn = (r, cls = 'btn') =>
  `<button class="${cls} accent" data-presave="${esc(r.id)}">${saved(r.id) ? 'В ожидании ✓' : 'Пресейв'}</button>`;

const trackRow = (t, i, numbered = false) => `<div class="row${numbered ? ' n' : ''}" data-track="${i}">
  ${numbered ? `<span class="num">${i + 1}</span>` : `<img src="${esc(coverUrl(t.cover))}" alt="" loading="lazy" decoding="async">`}
  <div class="grow"><b>${esc(t.title)}</b><small>${esc(t.artists)}</small></div>
</div>`;

const feature = (r, label) => `<section class="feature" data-open="${esc(r.id)}">
  <img src="${esc(coverUrl(r.cover))}" alt="" decoding="async">
  <div class="fmeta">
    <small>${label}</small>
    <b>${esc(r.title)}</b>
    <small>${esc(r.artists)}</small>
    ${r.upcoming ? presaveBtn(r) : ''}
  </div>
</section>`;

const tile = r => `<div class="tile" data-open="${esc(r.id)}">
  <img src="${esc(coverUrl(r.cover))}" alt="" loading="lazy" decoding="async">
  <div class="t-title">${esc(r.title)}</div>
  <div class="t-sub">${kind(r)} · ${esc(year(r))}</div>
</div>`;

function render() {
  const out = releases.filter(r => !r.upcoming);
  mainTracks = tracksOf(out);

  let html = releases.filter(r => r.upcoming).map(r => feature(r, `Скоро · ${esc(dateRu(r.date))}`)).join('');
  if (out[0]) html += feature(out[0], 'Новый релиз');

  if (mainTracks.length) {
    const shown = showAllSongs ? mainTracks : mainTracks.slice(0, 5);
    html += `<h2>Песни</h2><div class="list">${shown.map((t, i) => trackRow(t, i)).join('')}</div>`;
    if (!showAllSongs && mainTracks.length > 5) {
      html += `<div class="more"><button id="allSongs">Показать все</button></div>`;
    }
  }

  for (const [type, name] of [['album', 'Альбомы'], ['single', 'Синглы и выпуски']]) {
    const list = out.filter(r => r.type === type);
    if (list.length) html += `<h2>${name}</h2><div class="scroll">${list.map(tile).join('')}</div>`;
  }
  $('main').innerHTML = html || '<p class="center">Релизы скоро появятся.</p>';
}

// Экран релиза открывается без запуска музыки: играть начинает только кнопка
function openRelease(r) {
  if (!r) return;
  openedRel = r;
  openedTracks = r.upcoming ? [] : r.tracks.filter(t => safeUrl(t.file)).map(t => ({ ...t, cover: r.cover, rel: r.title }));
  const n = r.tracks.length;
  const sheet = $('sheet');
  sheet.innerHTML = `
    <button data-close>‹ Назад</button>
    <div class="albumHead">
      <img class="cover" src="${esc(coverUrl(r.cover))}" alt="" decoding="async">
      <h2 class="ttl">${esc(r.title)}</h2>
      <p class="artistLink">${esc(r.artists)}</p>
      <small class="meta">${r.upcoming
        ? `${kind(r)} · выйдет ${esc(dateRu(r.date))}`
        : `${kind(r)} · ${esc(year(r))} · ${plural(n, ['песня', 'песни', 'песен'])}`}</small>
      <div class="actions">${r.upcoming
        ? presaveBtn(r, 'pill')
        : `<button class="pill accent" data-playrel="0">${ICONS.play}Воспроизвести</button>
           <button class="pill" data-playrel="1">${ICONS.shuffle}Перемешать</button>`}
      </div>
      <button class="btn" data-share="${esc(r.id)}">${ICONS.share}Поделиться</button>
    </div>
    <div class="list">${r.tracks.map((t, i) => trackRow(t, i, true)).join('')}</div>`;
  sheet.hidden = false;
  sheet.scrollTop = 0;
  tint(coverUrl(r.cover), sheet);
}

// Закрыть экран релиза и убрать адрес релиза из строки браузера
function closeRelease() {
  $('sheet').hidden = true;
  openedRel = null;
  if (ROUTE.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
}

// Открывает релиз по адресу #/release/ID (и при входе по ссылке, и при нажатии «Назад»)
function route() {
  if (!loaded) return;
  const m = location.hash.match(ROUTE);
  if (m) {
    if (openedRel && openedRel.id === m[1] && !$('sheet').hidden) return;
    const r = releases.find(x => x.id === m[1]);
    if (r) openRelease(r);
    else toast('Такого релиза нет');
  } else if (!$('sheet').hidden) {
    closeRelease();
  }
}

// Системное окно «Поделиться», а если его нет, копируем ссылку
async function shareRelease(r) {
  const url = releaseLink(r.id);
  if (navigator.share) {
    try {
      await navigator.share({ title: r.title, text: `${r.title} · ${r.artists || ARTIST}`, url });
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast('Ссылка скопирована');
  } catch {
    toast('Скопируй адрес из строки браузера');
  }
}

// ---------- плеер ----------
function playAudio() {
  const p = audio.play();
  if (p && p.catch) p.catch(() => toast('Не удалось запустить трек'));
}

function play(list, i) {
  if (!list.length) return toast('Треков пока нет');
  queue = list;
  pos = ((i % list.length) + list.length) % list.length;
  const t = queue[pos];
  audio.src = safeUrl(t.file);
  playAudio();
  showTrack(t);
}

// Экран блокировки и шторка: обложка, трек, релиз и перемотка
function updateMediaSession(t) {
  const ms = navigator.mediaSession;
  if (!ms || typeof MediaMetadata === 'undefined') return;
  const release = t.rel || ARTIST;
  try {
    ms.metadata = new MediaMetadata({
      title: t.title,
      artist: t.title === release ? (t.artists || ARTIST) : `${t.artists || ARTIST} · ${release}`,
      album: release,
      artwork: [{ src: coverUrl(t.cover) }]
    });
  } catch {}
}

function updatePosition() {
  const ms = navigator.mediaSession;
  const d = audio.duration;
  if (!ms || !ms.setPositionState || !d || !isFinite(d)) return;
  try {
    ms.setPositionState({ duration: d, position: Math.min(audio.currentTime, d), playbackRate: audio.playbackRate || 1 });
  } catch {}
}

const MEDIA_ACTIONS = {
  play: () => playAudio(),
  pause: () => audio.pause(),
  previoustrack: () => play(queue, pos - 1),
  nexttrack: () => play(queue, pos + 1),
  seekto: d => { if (typeof d.seekTime === 'number') audio.currentTime = d.seekTime; }
};
for (const [action, fn] of Object.entries(MEDIA_ACTIONS)) {
  try { navigator.mediaSession?.setActionHandler?.(action, fn); } catch {}
}

function showTrack(t) {
  const cover = coverUrl(t.cover);
  const release = t.rel || ARTIST;
  setText($('pTitle'), t.title);
  setText($('pArtists'), t.artists || '');
  setText($('nTitle'), t.title);
  setText($('nArtists'), t.artists || '');
  $('pCover').src = cover;
  $('nCover').src = cover;
  $('player').hidden = false;
  $('nCover').animate?.(
    [{ transform: 'scale(.92)', opacity: .5 }, { transform: 'scale(1)', opacity: 1 }],
    { duration: 400, easing: 'ease-out' }
  );
  document.title = `${t.title} · ${release}`;
  updateMediaSession(t);
  tint(cover);                  // фон страницы
  tint(cover, $('player'));     // мини-плеер
  tint(cover, $('now'));        // экран «Сейчас играет»
}

const togglePlay = () => audio.paused ? playAudio() : audio.pause();

const syncIcons = () => {
  const icon = audio.paused ? ICONS.play : ICONS.pause;
  const label = audio.paused ? 'Играть' : 'Пауза';
  if (icon !== lastIcon) {
    lastIcon = icon;
    for (const id of ['pPlay', 'nPlay']) {
      $(id).innerHTML = icon;
      $(id).setAttribute('aria-label', label);
    }
  }
  $('now').classList.toggle('paused', audio.paused);
  if (navigator.mediaSession) {
    try { navigator.mediaSession.playbackState = audio.paused ? 'paused' : 'playing'; } catch {}
  }
};

audio.onplay = audio.onpause = syncIcons;
audio.onloadedmetadata = updatePosition;
audio.onended = () => {
  if (pos + 1 < queue.length) play(queue, pos + 1);
  else { syncIcons(); document.title = BASE_TITLE; }
};
audio.onerror = () => { if (audio.src) toast('Трек не загрузился'); };
audio.ontimeupdate = () => {
  const d = audio.duration;
  const p = d && isFinite(d) ? audio.currentTime / d * 100 : 0;
  pBar.style.width = p + '%';
  if (!scrubbing) seek.value = p;
  seek.style.setProperty('--p', p);
  setText(tCur, fmt(audio.currentTime));
  setText(tDur, fmt(d));
  updatePosition();
};

seek.onpointerdown = () => { scrubbing = true; };
seek.onchange = () => { scrubbing = false; };
seek.oninput = e => {
  const d = audio.duration;
  if (d && isFinite(d)) audio.currentTime = e.target.value / 100 * d;
};

$('pPlay').onclick = $('nPlay').onclick = togglePlay;
$('pNext').onclick = $('nNext').onclick = () => play(queue, pos + 1);
$('nPrev').onclick = () => { if (audio.currentTime > 3) audio.currentTime = 0; else play(queue, pos - 1); };
$('pOpen').onclick = () => { if (queue.length) $('now').hidden = false; };
$('nClose').onclick = () => { $('now').hidden = true; };
$('playAll').onclick = () => play(mainTracks, 0);
$('shuffle').onclick = () => play(shuffled(mainTracks), 0);

// ---------- клики по странице (один обработчик на всё) ----------
document.addEventListener('click', e => {
  const t = e.target;
  if (t.closest('#studio')) return;

  const pre = t.closest('[data-presave]');
  if (pre) {
    try { localStorage.setItem('ps_' + pre.dataset.presave, '1'); } catch {}
    pre.textContent = 'В ожидании ✓';
    return toast('Релиз в ожидании');
  }
  if (t.closest('[data-close]')) { closeRelease(); return; }
  if (t.closest('[data-share]')) { if (openedRel) shareRelease(openedRel); return; }
  if (t.id === 'allSongs') { showAllSongs = true; return render(); }

  const rel = t.closest('[data-playrel]');
  if (rel) {
    if (!openedTracks.length) return toast('Трек ещё не вышел');
    return play(rel.dataset.playrel === '1' ? shuffled(openedTracks) : openedTracks, 0);
  }

  const row = t.closest('[data-track]');
  if (row) {
    if (row.closest('#sheet')) {
      if (!openedRel) return;
      const track = openedRel.tracks[+row.dataset.track];
      if (!track || !safeUrl(track.file)) return toast('Трек ещё не вышел');
      return play(openedTracks, openedTracks.findIndex(x => x.file === track.file));
    }
    return play(mainTracks, +row.dataset.track);
  }

  const open = t.closest('[data-open]');
  if (open) {
    const r = releases.find(x => x.id === open.dataset.open);
    if (!r) return;
    openRelease(r);
    if (location.hash !== releaseHash(r.id)) location.hash = releaseHash(r.id);
  }
});

// Нажатие «Назад» в браузере и вход по ссылке с адресом релиза
addEventListener('hashchange', route);

// Верхняя полоска с именем: переключаем класс только при смене состояния
addEventListener('scroll', () => {
  const show = scrollY > 240;
  if (show !== topShown) {
    topShown = show;
    topbar.classList.toggle('show', show);
  }
}, { passive: true });

// ---------- старт ----------
(async () => {
  tint(FALLBACK_COVER); // фон по фото артистки
  if (!hasDb()) return $('main').innerHTML = '<p class="center">Сервер ещё не настроен.</p>';
  $('main').innerHTML = '<p class="center">Загружаю релизы…</p>';
  let res;
  try { res = await db.from('releases').select('data'); }
  catch { res = { error: true }; }
  if (res.error) return $('main').innerHTML = '<p class="center">Не удалось загрузить релизы. Обнови страницу.</p>';
  releases = sortReleases(normalize((res.data || []).map(r => r && r.data).filter(Boolean)));
  loaded = true;
  render();
  route();
})();audio.duration;
  const p = d && isFinite(d) ? audio.currentTime / d * 100 : 0;
  pBar.style.width = p + '%';
  if (!scrubbing) seek.value = p;
  seek.style.setProperty('--p', p);
  setText(tCur, fmt(audio.currentTime));
  setText(tDur, fmt(d));
};

seek.onpointerdown = () => { scrubbing = true; };
seek.onchange = () => { scrubbing = false; };
seek.oninput = e => {
  const d = audio.duration;
  if (d && isFinite(d)) audio.currentTime = e.target.value / 100 * d;
};

$('pPlay').onclick = $('nPlay').onclick = togglePlay;
$('pNext').onclick = $('nNext').onclick = () => play(queue, pos + 1);
$('nPrev').onclick = () => { if (audio.currentTime > 3) audio.currentTime = 0; else play(queue, pos - 1); };
$('pOpen').onclick = () => { if (queue.length) $('now').hidden = false; };
$('nClose').onclick = () => { $('now').hidden = true; };
$('playAll').onclick = () => play(mainTracks, 0);
$('shuffle').onclick = () => play(shuffled(mainTracks), 0);

// ---------- клики по странице (один обработчик на всё) ----------
document.addEventListener('click', e => {
  const t = e.target;
  if (t.closest('#studio')) return;

  const pre = t.closest('[data-presave]');
  if (pre) {
    try { localStorage.setItem('ps_' + pre.dataset.presave, '1'); } catch {}
    pre.textContent = 'В ожидании ✓';
    return toast('Релиз в ожидании');
  }
  if (t.closest('[data-close]')) { $('sheet').hidden = true; return; }
  if (t.id === 'allSongs') { showAllSongs = true; return render(); }

  const rel = t.closest('[data-playrel]');
  if (rel) {
    if (!openedTracks.length) return toast('Трек ещё не вышел');
    return play(rel.dataset.playrel === '1' ? shuffled(openedTracks) : openedTracks, 0);
  }

  const row = t.closest('[data-track]');
  if (row) {
    if (row.closest('#sheet')) {
      const track = openedRel.tracks[+row.dataset.track];
      if (!safeUrl(track.file)) return toast('Трек ещё не вышел');
      return play(openedTracks, openedTracks.findIndex(x => x.file === track.file));
    }
    return play(mainTracks, +row.dataset.track);
  }

  const open = t.closest('[data-open]');
  if (open) openRelease(releases.find(r => r.id === open.dataset.open));
});

// Верхняя полоска с именем: переключаем класс только при смене состояния
addEventListener('scroll', () => {
  const show = scrollY > 240;
  if (show !== topShown) {
    topShown = show;
    topbar.classList.toggle('show', show);
  }
}, { passive: true });

// ---------- старт ----------
(async () => {
  tint(FALLBACK_COVER); // фон по фото артистки
  if (!db) return $('main').innerHTML = '<p class="center">Сервер ещё не настроен.</p>';
  const { data, error } = await db.from('releases').select('data');
  if (error) return $('main').innerHTML = '<p class="center">Не удалось загрузить релизы. Обнови страницу.</p>';
  releases = sortReleases(normalize((data || []).map(r => r.data)));
  render();
})();.closest('[data-playrel]');
  if (rel) {
    if (!openedTracks.length) return toast('Трек ещё не вышел');
    return play(rel.dataset.playrel === '1' ? shuffled(openedTracks) : openedTracks, 0);
  }

  const row = t.closest('[data-track]');
  if (row) {
    if (row.closest('#sheet')) {
      const track = openedRel.tracks[+row.dataset.track];
      if (!track.file) return toast('Трек ещё не вышел');
      return play(openedTracks, openedTracks.findIndex(x => x.file === track.file));
    }
    return play(mainTracks, +row.dataset.track);
  }

  const open = t.closest('[data-open]');
  if (open) openRelease(releases.find(r => r.id === open.dataset.open));
});

// Верхняя полоска с именем появляется после прокрутки
addEventListener('scroll', () => $('topbar').classList.toggle('show', scrollY > 240), { passive: true });

// ---------- старт ----------
(async () => {
  tint('assets/artist.jpg'); // фон по фото артистки
  if (!db) return $('main').innerHTML = '<p class="center">Сервер ещё не настроен.</p>';
  const { data, error } = await db.from('releases').select('data');
  if (error) return $('main').innerHTML = '<p class="center">Не удалось загрузить релизы. Обнови страницу.</p>';
  releases = sortReleases(data.map(r => r.data));
  render();
})();
