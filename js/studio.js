// Скрытая студия. Вход: 5 быстрых нажатий на имя артиста (можно поменять ниже).
// Настоящая защита: токен GitHub, без него ничего нельзя изменить.
let taps = 0, tapTimer;
$('name').onclick = () => {
  clearTimeout(tapTimer);
  tapTimer = setTimeout(() => taps = 0, 1500);
  if (++taps === 5) { taps = 0; openStudio(); }
};

let cfg = {
  owner: location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] : '',
  repo: location.pathname.split('/')[1] || location.hostname,
  branch: 'main', token: ''
};
try { Object.assign(cfg, JSON.parse(localStorage.getItem('studio_cfg'))); } catch {}

let draft, list = [];

async function gh(path, body, method, raw) {
  const res = await fetch(`https://api.github.com/repos/${cfg.owner}/${cfg.repo}/${path}`, {
    method: method || (body ? 'POST' : 'GET'), cache: 'no-store',
    headers: {Authorization: 'Bearer ' + cfg.token, Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json'},
    body: body && JSON.stringify(body)
  });
  if (!res.ok) throw new Error(`GitHub ${res.status}: проверь токен и репозиторий`);
  return res.json();
}

async function load() {
  const head = (await gh('git/ref/heads/' + cfg.branch)).object.sha;
  list = sortReleases((await gh('contents/data.json?ref=' + head, null, null, true)).releases);
  return head;
}

const newDraft = () => ({id: 'r' + Date.now(), type: 'single', title: '', artists: 'Галина Провансаль', date: '', upcoming: false, cover: '', tracks: []});

function openStudio() {
  $('studio').hidden = false;
  draft = newDraft();
  drawStudio();
  if (cfg.token) load().then(drawList).catch(e => toast(e.message));
}

function drawStudio() {
  const field = (k, label, type = 'text') => `<label>${label}<input name="${k}" type="${type}" value="${esc(cfg[k])}"></label>`;
  $('studio').innerHTML = `<button id="sClose">‹ Выйти</button><h2>Студия</h2>
  <form id="cfg">${field('owner', 'Логин GitHub')}${field('repo', 'Репозиторий')}${field('branch', 'Ветка')}${field('token', 'Токен', 'password')}
  <button>Подключить</button></form>
  <h2>Релиз</h2>
  <form id="rel">
    <select name="type"><option value="single">Сингл</option><option value="album">Альбом</option></select>
    <input name="title" placeholder="Название релиза" required value="${esc(draft.title)}">
    <input name="artists" placeholder="Артисты" required value="${esc(draft.artists)}">
    <label>Дата выхода<input name="date" type="date" value="${draft.date}"></label>
    <label><input name="upcoming" type="checkbox" ${draft.upcoming ? 'checked' : ''}> Пресейв (ещё не вышел, mp3 не загружаются)</label>
    <label>Обложка<input id="cover" type="file" accept="image/*"></label>
    <label>Добавить mp3 (можно несколько)<input id="mp3" type="file" accept=".mp3,audio/mpeg" multiple></label>
    <div id="tracks"></div>
    <button type="button" id="addName">+ Трек без файла (для пресейва)</button>
    <button class="main" id="publish">Опубликовать</button>
  </form>
  <h2>Мои релизы</h2><div id="list"></div>`;
  const f = $('rel');
  f.type.value = draft.type;
  f.oninput = e => { const n = e.target.name; if (n) draft[n] = n === 'upcoming' ? e.target.checked : e.target.value; };
  $('sClose').onclick = () => { $('studio').hidden = true; };
  $('cfg').onsubmit = async e => {
    e.preventDefault();
    Object.assign(cfg, Object.fromEntries(new FormData(e.target)));
    try {
      await load(); drawList();
      localStorage.setItem('studio_cfg', JSON.stringify(cfg));
      toast('Подключено');
    } catch (err) { toast(err.message); }
  };
  $('cover').onchange = e => draft.coverFile = e.target.files[0];
  $('mp3').onchange = e => {
    for (const file of e.target.files)
      draft.tracks.push({title: file.name.replace(/\.mp3$/i, ''), artists: draft.artists, file: '', upload: file});
    e.target.value = ''; drawTracks();
  };
  $('addName').onclick = () => { draft.tracks.push({title: '', artists: draft.artists, file: ''}); drawTracks(); };
  f.onsubmit = publish;
  drawTracks(); drawList();
}

function drawTracks() {
  $('tracks').innerHTML = draft.tracks.map((t, i) => `<p>
    <input data-i="${i}" data-k="title" placeholder="Название трека" value="${esc(t.title)}" required>
    <input data-i="${i}" data-k="artists" placeholder="Артисты" value="${esc(t.artists)}">
    <button type="button" data-del="${i}">Убрать трек</button></p>`).join('');
  $('tracks').oninput = e => { const d = e.target.dataset; if (d.k) draft.tracks[d.i][d.k] = e.target.value; };
  $('tracks').onclick = e => { const i = e.target.dataset.del; if (i !== undefined) { draft.tracks.splice(i, 1); drawTracks(); } };
}

function drawList() {
  $('list').innerHTML = list.map(r => `<div class="row"><div class="grow">${esc(r.title)}<small>${r.upcoming ? 'Пресейв' : kind(r)}</small></div>
    <button data-edit="${r.id}">Изменить</button><button data-remove="${r.id}">Удалить</button></div>`).join('');
  $('list').onclick = e => {
    const {edit, remove} = e.target.dataset;
    if (edit) { draft = structuredClone(list.find(r => r.id === edit)); drawStudio(); $('studio').scrollTop = 0; }
    if (remove) {
      // второе нажатие подтверждает удаление
      if (e.target.dataset.sure) save(remove, null).catch(err => toast(err.message));
      else { e.target.dataset.sure = 1; e.target.textContent = 'Точно?'; }
    }
  };
}

const base64 = file => new Promise((ok, fail) => {
  const r = new FileReader();
  r.onload = () => ok(r.result.split(',')[1]);
  r.onerror = fail;
  r.readAsDataURL(file);
});

// Один коммит: файлы + data.json
async function save(id, release) {
  const head = await load();
  const old = list.find(r => r.id === id);
  const tree = [];
  const upload = async (file, ext) => {
    if (file.size > 40e6) throw new Error('Файл больше 40 МБ: ' + file.name);
    const path = `media/${id}-${Date.now()}-${tree.length}.${ext}`;
    const blob = await gh('git/blobs', {content: await base64(file), encoding: 'base64'});
    tree.push({path, mode: '100644', type: 'blob', sha: blob.sha});
    return path;
  };
  if (release) {
    if (release.coverFile) release.cover = await upload(release.coverFile, release.coverFile.name.split('.').pop().toLowerCase());
    for (const t of release.tracks) {
      if (t.upload && !release.upcoming) t.file = await upload(t.upload, 'mp3');
      delete t.upload;
    }
    delete release.coverFile;
  }
  const next = list.filter(r => r.id !== id);
  if (release) next.push(release);
  // удаляем файлы, которые больше не используются
  const used = r => r ? [r.cover, ...r.tracks.map(t => t.file)].filter(Boolean) : [];
  for (const path of used(old)) if (!used(release).includes(path)) tree.push({path, mode: '100644', type: 'blob', sha: null});
  tree.push({path: 'data.json', mode: '100644', type: 'blob', content: JSON.stringify({releases: next}, null, 2)});
  const base = (await gh('git/commits/' + head)).tree.sha;
  const newTree = await gh('git/trees', {base_tree: base, tree});
  const commit = await gh('git/commits', {message: 'Студия: обновление релизов', tree: newTree.sha, parents: [head]});
  await gh('git/refs/heads/' + cfg.branch, {sha: commit.sha}, 'PATCH');
  list = sortReleases(next);
  releases = list; render(); drawList();
  toast('Готово. Сайт обновится через 1–2 минуты');
}

async function publish(e) {
  e.preventDefault();
  if (!cfg.token) return toast('Сначала подключи GitHub');
  if (!draft.cover && !draft.coverFile) return toast('Добавь обложку');
  if (!draft.upcoming && (!draft.tracks.length || draft.tracks.some(t => !t.file && !t.upload)))
    return toast('У каждого вышедшего трека должен быть mp3');
  draft.date ||= new Date().toISOString().slice(0, 10);
  const button = $('publish');
  button.disabled = true; button.textContent = 'Загружаю…';
  try {
    // копия, чтобы при ошибке можно было нажать ещё раз
    await save(draft.id, {...draft, tracks: draft.tracks.map(t => ({...t}))});
    draft = newDraft(); drawStudio();
  } catch (err) {
    toast(err.message);
    button.disabled = false; button.textContent = 'Опубликовать';
  }
}
