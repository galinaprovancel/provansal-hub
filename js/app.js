// Публичная страница: релизы, пресейв и плеер
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const audio = $('audio');
let releases = [], queue = [], pos = 0;

function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => $('toast').classList.remove('show'), 3500);
}
const dateRu = d => d ? new Date(d + 'T00:00').toLocaleDateString('ru-RU', {day:'numeric', month:'long', year:'numeric'}) : '';
const kind = r => r.type === 'album' ? 'Альбом' : 'Сингл';
const tracksOf = list => list.filter(r => !r.upcoming).flatMap(r =>
  r.tracks.map(t => ({...t, cover: r.cover})));
const saved = id => { try { return localStorage.getItem('ps_' + id); } catch { return null; } };

// Визуальный пресейв: ничего никуда не отправляется
const presaveBtn = r => `<button class="main" data-presave="${r.id}">${saved(r.id) ? 'В ожидании ✓' : 'Пресейв'}</button>`;

const row = (t, i) => `<div class="row" data-track="${i}">${t.cover ? `<img src="${esc(t.cover)}" alt="">` : ''}
  <div class="grow">${esc(t.title)}<small>${esc(t.artists)}</small></div></div>`;
const tile = r => `<div class="tile" data-open="${r.id}"><img src="${esc(r.cover)}" alt="">
  <div>${esc(r.title)}</div><small>${(r.date || '').slice(0, 4)}</small></div>`;

function render() {
  const out = releases.filter(r => !r.upcoming);
  let html = releases.filter(r => r.upcoming).map(r => `<div class="card" data-open="${r.id}">
    <img src="${esc(r.cover)}" alt=""><div class="grow"><small>Скоро выйдет ${dateRu(r.date)}</small>
    <b>${esc(r.title)}</b><small>${esc(r.artists)}</small><span>${presaveBtn(r)}</span></div></div>`).join('');
  if (out[0]) html += `<div class="card" data-open="${out[0].id}"><img src="${esc(out[0].cover)}" alt="">
    <div class="grow"><small>${dateRu(out[0].date)}</small><b>${esc(out[0].title)}</b><small>Новый релиз</small></div></div>`;
  const tracks = tracksOf(out);
  if (tracks.length) html += '<h2>Песни</h2>' + tracks.map(row).join('');
  for (const [type, name] of [['album', 'Альбомы'], ['single', 'Синглы']]) {
    const list = out.filter(r => r.type === type);
    if (list.length) html += `<h2>${name}</h2><div class="scroll">${list.map(tile).join('')}</div>`;
  }
  $('main').innerHTML = html || '<p class="center">Релизы скоро появятся.</p>';
}

let opened = null;
function openRelease(r) {
  opened = r;
  $('sheet').innerHTML = `<button data-close>‹ Назад</button>
    <img class="cover" src="${esc(r.cover)}" alt="">
    <div class="center"><h2>${esc(r.title)}</h2><p>${esc(r.artists)}</p>
    <small>${kind(r)} ${r.upcoming ? 'скоро выйдет ' : ''}${dateRu(r.date)}</small><p>${r.upcoming ? presaveBtn(r) : ''}</p></div>
    ${r.tracks.map((t, i) => row(t, i)).join('')}`;
  $('sheet').hidden = false;
}

function play(list, i) {
  if (!list.length) return toast('Треков пока нет');
  queue = list; pos = (i + list.length) % list.length;
  const t = queue[pos];
  audio.src = t.file;
  audio.play().catch(() => toast('Не удалось запустить трек'));
  $('pCover').src = t.cover;
  $('pTitle').textContent = t.title;
  $('pArtists').textContent = t.artists;
  $('player').hidden = false;
}

document.addEventListener('click', e => {
  if (e.target.closest('#studio')) return;
  const ps = e.target.closest('[data-presave]');
  if (ps) {
    try { localStorage.setItem('ps_' + ps.dataset.presave, '1'); } catch {}
    ps.textContent = 'В ожидании ✓';
    return toast('Релиз в ожидании');
  }
  if (e.target.closest('[data-close]')) return $('sheet').hidden = true;
  const track = e.target.closest('[data-track]');
  if (track) {
    const i = +track.dataset.track;
    if (!track.closest('#sheet')) return play(tracksOf(releases), i);
    if (opened.upcoming) return toast('Трек ещё не вышел');
    return play(tracksOf([opened]), i);
  }
  const open = e.target.closest('[data-open]');
  if (open) openRelease(releases.find(r => r.id === open.dataset.open));
});

$('playAll').onclick = () => play(tracksOf(releases), 0);
$('shuffle').onclick = () => play(tracksOf(releases).sort(() => Math.random() - .5), 0);
$('pPrev').onclick = () => play(queue, pos - 1);
$('pNext').onclick = () => play(queue, pos + 1);
$('pPlay').onclick = () => audio.paused ? audio.play() : audio.pause();
audio.onplay = () => $('pPlay').textContent = '❚❚';
audio.onpause = () => $('pPlay').textContent = '▶';
audio.onended = () => { if (pos + 1 < queue.length) play(queue, pos + 1); };
audio.ontimeupdate = () => $('seek').value = audio.currentTime / audio.duration * 100 || 0;
$('seek').oninput = e => { if (audio.duration) audio.currentTime = e.target.value / 100 * audio.duration; };

const sortReleases = list => list.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
(async () => {
  if (!db) return $('main').innerHTML = '<p class="center">Сервер ещё не настроен.</p>';
  const {data, error} = await db.from('releases').select('data');
  if (error) return $('main').innerHTML = '<p class="center">Не удалось загрузить релизы. Обнови страницу.</p>';
  releases = sortReleases(data.map(r => r.data));
  render();
})();
