// Публичная страница: релизы, пресейв, плеер и цвета из обложек
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const audio = $('audio');
const DEFAULT = { c1: '#6b1a4d', c2: '#22041a' };

// Иконки. currentColor берёт цвет кнопки
const ICONS = {
  play: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
  pause: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1.2"/><rect x="14" y="5" width="4" height="14" rx="1.2"/></svg>',
  shuffle: '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7h3c4 0 5 10 9 10h3M3 17h3c2 0 3-2.5 4-5M14 7c-1 1.5-2 3-3 4.5M17 4l3 3-3 3M17 14l3 3-3 3"/></svg>'
};

let releases = [], mainTracks = [], openedRel = null, openedTracks = [];
let queue = [], pos = 0, showAllSongs = false;

// ---------- утилиты ----------
function toast(text) {
  const t = $('toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('show'), 2800);
}
const dateRu = d => d ? new Date(d + 'T00:00').toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
const kind = r => r.type === 'album' ? 'Альбом' : 'Сингл';
const year = r => (r.date || '').slice(0, 4);
const fmt = s => isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00';
const plural = (n, [one, few, many]) =>
  `${n} ${n % 10 === 1 && n % 100 !== 11 ? one : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) ? few : many}`;
const shuffled = a => [...a].sort(() => Math.random() - 0.5);
const sortReleases = list => list.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
const tracksOf = list => list.filter(r => !r.upcoming).flatMap(r =>
  r.tracks.filter(t => t.file).map(t => ({ ...t, cover: r.cover })));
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

// Красит страницу, блок или плеер в цвета картинки и задаёт размытый фон
function tint(src, el = document.documentElement) {
  el.dataset.tint = src || '';
  el.style.setProperty('--art', src ? `url("${src}")` : 'none');
  const apply = p => {
    el.style.setProperty('--c1', p.c1);
    el.style.setProperty('--c2', p.c2);
  };
  if (!src) return apply(DEFAULT);
  if (cache.has(src)) return apply(cache.get(src));
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    let p;
    try { p = paletteFrom(img); } catch { p = DEFAULT; }
    cache.set(src, p);
    if (el.dataset.tint === src) apply(p);
  };
  img.onerror = () => { if (el.dataset.tint === src) apply(DEFAULT); };
  img.src = src;
}

// ---------- разметка ----------
const presaveBtn = (r, cls = 'btn') =>
  `<button class="${cls} accent" data-presave="${r.id}">${saved(r.id) ? 'В ожидании ✓' : 'Пресейв'}</button>`;

const trackRow = (t, i, numbered = false) => `<div class="row${numbered ? ' n' : ''}" data-track="${i}">
  ${numbered ? `<span class="num">${i + 1}</span>` : `<img src="${esc(t.cover)}" alt="" loading="lazy">`}
  <div class="grow"><b>${esc(t.title)}</b><small>${esc(t.artists)}</small></div>
</div>`;

const feature = (r, label) => `<section class="feature" data-open="${r.id}">
  <img src="${esc(r.cover)}" alt="">
  <div class="fmeta">
    <small>${label}</small>
    <b>${esc(r.title)}</b>
    <small>${esc(r.artists)}</small>
    ${r.upcoming ? presaveBtn(r) : ''}
  </div>
</section>`;

const tile = r => `<div class="tile" data-open="${r.id}">
  <img src="${esc(r.cover)}" alt="" loading="lazy">
  <div class="t-title">${esc(r.title)}</div>
  <div class="t-sub">${kind(r)} · ${year(r)}</div>
</div>`;

function render() {
  const out = releases.filter(r => !r.upcoming);
  mainTracks = tracksOf(out);

  let html = releases.filter(r => r.upcoming).map(r => feature(r, `Скоро · ${dateRu(r.date)}`)).join('');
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

function openRelease(r) {
  if (!r) return;
  openedRel = r;
  openedTracks = r.upcoming ? [] : r.tracks.filter(t => t.file).map(t => ({ ...t, cover: r.cover }));
  const n = r.tracks.length;
  const sheet = $('sheet');
  sheet.innerHTML = `
    <button data-close>‹ Назад</button>
    <div class="albumHead">
      <img class="cover" src="${esc(r.cover)}" alt="">
      <h2 class="ttl">${esc(r.title)}</h2>
      <p class="artistLink">${esc(r.artists)}</p>
      <small class="meta">${r.upcoming
        ? `${kind(r)} · выйдет ${dateRu(r.date)}`
        : `${kind(r)} · ${year(r)} · ${plural(n, ['песня', 'песни', 'песен'])}`}</small>
      <div class="actions">${r.upcoming
        ? presaveBtn(r, 'pill')
        : `<button class="pill accent" data-playrel="0">${ICONS.play}Воспроизвести</button>
           <button class="pill" data-playrel="1">${ICONS.shuffle}Перемешать</button>`}
      </div>
    </div>
    <div class="list">${r.tracks.map((t, i) => trackRow(t, i, true)).join('')}</div>`;
  sheet.hidden = false;
  sheet.scrollTop = 0;
  tint(r.cover, sheet);
}

// ---------- плеер ----------
function play(list, i) {
  if (!list.length) return toast('Треков пока нет');
  queue = list;
  pos = ((i % list.length) + list.length) % list.length;
  const t = queue[pos];
  audio.src = t.file;
  audio.play().catch(() => toast('Не удалось запустить трек'));
  showTrack(t);
}

function showTrack(t) {
  $('pTitle').textContent = t.title;
  $('pArtists').textContent = t.artists;
  $('nTitle').textContent = t.title;
  $('nArtists').textContent = t.artists;
  $('pCover').src = t.cover;
  $('nCover').src = t.cover;
  $('player').hidden = false;
  $('nCover').animate(
    [{ transform: 'scale(.92)', opacity: .5 }, { transform: 'scale(1)', opacity: 1 }],
    { duration: 500, easing: 'cubic-bezier(.2,.8,.2,1)' }
  );
  tint(t.cover);                 // фон страницы
  tint(t.cover, $('player'));    // мини-плеер
  tint(t.cover, $('now'));       // экран «Сейчас играет»
}

const togglePlay = () => audio.paused ? audio.play().catch(() => {}) : audio.pause();

const syncIcons = () => {
  const icon = audio.paused ? ICONS.play : ICONS.pause;
  $('pPlay').innerHTML = icon;
  $('nPlay').innerHTML = icon;
  $('now').classList.toggle('paused', audio.paused);
};

audio.onplay = audio.onpause = syncIcons;
audio.onended = () => { if (pos + 1 < queue.length) play(queue, pos + 1); else syncIcons(); };
audio.ontimeupdate = () => {
  const p = audio.duration ? audio.currentTime / audio.duration * 100 : 0;
  $('pBar').style.width = p + '%';
  $('seek').value = p;
  $('seek').style.setProperty('--p', p);
  $('tCur').textContent = fmt(audio.currentTime);
  $('tDur').textContent = fmt(audio.duration);
};

$('pPlay').onclick = $('nPlay').onclick = togglePlay;
$('pNext').onclick = $('nNext').onclick = () => play(queue, pos + 1);
$('nPrev').onclick = () => { if (audio.currentTime > 3) audio.currentTime = 0; else play(queue, pos - 1); };
$('pOpen').onclick = () => { if (queue.length) $('now').hidden = false; };
$('nClose').onclick = () => { $('now').hidden = true; };
$('seek').oninput = e => { if (audio.duration) audio.currentTime = e.target.value / 100 * audio.duration; };

$('playAll').onclick = () => play(mainTracks, 0);
$('shuffle').onclick = () => play(shuffled(mainTracks), 0);

// ---------- клики по странице ----------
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
})();target;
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
    const inSheet = !!row.closest('#sheet');
    if (inSheet && !openedTracks.length) return toast('Трек ещё не вышел');
    return play(inSheet ? openedTracks : mainTracks, +row.dataset.track);
  }

  const open = t.closest('[data-open]');
  if (open) openRelease(releases.find(r => r.id === open.dataset.open));
});

// Верхняя полоска с именем появляется после прокрутки
addEventListener('scroll', () => $('topbar').classList.toggle('show', scrollY > 240), { passive: true });

// Иконки в кнопках главной страницы
$('playAll').innerHTML = ICONS.play + 'Воспроизвести';
$('shuffle').innerHTML = ICONS.shuffle + 'Перемешать';

// ---------- старт ----------
(async () => {
  tint('assets/artist.jpg'); // фон по фото артистки
  if (!db) return $('main').innerHTML = '<p class="center">Сервер ещё не настроен.</p>';
  const { data, error } = await db.from('releases').select('data');
  if (error) return $('main').innerHTML = '<p class="center">Не удалось загрузить релизы. Обнови страницу.</p>';
  releases = sortReleases(data.map(r => r.data));
  render();
})();
