// Скрытая студия. Вход: 5 быстрых нажатий на имя артиста (можно поменять ниже).
// Настоящая защита на сервере: менять данные может только аккаунт владельца.
let taps = 0, tapTimer;
$('name').onclick = () => {
  clearTimeout(tapTimer);
  tapTimer = setTimeout(() => taps = 0, 1500);
  if (++taps === 5) { taps = 0; openStudio(); }
};

let draft, list = [], user = null;
const BUCKET = 'media';
const check = res => { if (res.error) throw new Error(res.error.message); return res.data; };
async function load() { list = sortReleases(check(await db.from('releases').select('data')).map(r => r.data)); }

const newDraft = () => ({id: 'r' + Date.now(), type: 'single', title: '', artists: 'Галина Провансаль', date: '', upcoming: false, cover: '', tracks: []});

function openStudio() {
  $('studio').hidden = false;
  draft = newDraft();
  drawStudio();
  if (db) db.auth.getSession().then(async ({data}) => {
    user = data.session?.user || null;
    if (user) await load();
    drawStudio();
  }).catch(e => toast(e.message));
}

function drawStudio() {
  const account = !db ? '<p class="center">Сначала заполни js/config.js</p>'
    : user ? `<p class="center">Вы вошли: ${esc(user.email)}</p><button id="logout">Выйти из аккаунта</button>`
    : `<form id="login"><input name="email" type="email" placeholder="Email" required>
      <input name="password" type="password" placeholder="Пароль" required><button class="main">Войти</button></form>`;
  $('studio').innerHTML = `<button id="sClose">‹ Выйти</button><h2>Студия</h2>${account}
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
  if ($('login')) $('login').onsubmit = async e => {
    e.preventDefault();
    try {
      user = check(await db.auth.signInWithPassword(Object.fromEntries(new FormData(e.target)))).user;
      await load(); drawStudio();
    } catch (err) { toast(err.message); }
  };
  if ($('logout')) $('logout').onclick = async () => { await db.auth.signOut(); user = null; list = []; drawStudio(); };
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
  if (user && !list.length) $('list').innerHTML = '<button id="import">Перенести релизы из старой версии</button>';
  $('list').onclick = e => {
    if (e.target.id === 'import') return importOld().catch(err => toast(err.message));
    const {edit, remove} = e.target.dataset;
    if (edit) { draft = structuredClone(list.find(r => r.id === edit)); drawStudio(); $('studio').scrollTop = 0; }
    if (remove) {
      // второе нажатие подтверждает удаление
      if (e.target.dataset.sure) save(remove, null).catch(err => toast(err.message));
      else { e.target.dataset.sure = 1; e.target.textContent = 'Точно?'; }
    }
  };
}

const inBucket = url => url.split(`/public/${BUCKET}/`)[1];

// Файлы уходят в Storage, релиз записывается в базу
async function save(id, release) {
  const old = list.find(r => r.id === id);
  const uploaded = [];
  const upload = async (file, ext) => {
    if (file.size > 50e6) throw new Error('Файл больше 50 МБ: ' + file.name);
    const path = `${id}/${Date.now()}-${uploaded.length}.${ext}`;
    check(await db.storage.from(BUCKET).upload(path, file));
    uploaded.push(path);
    return db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  };
  try {
    if (release) {
      if (release.coverFile) release.cover = await upload(release.coverFile, release.coverFile.name.split('.').pop().toLowerCase());
      for (const t of release.tracks) {
        if (t.upload && !release.upcoming) t.file = await upload(t.upload, 'mp3');
        delete t.upload;
      }
      delete release.coverFile;
      check(await db.from('releases').upsert({id, data: release}));
    } else check(await db.from('releases').delete().eq('id', id));
  } catch (err) {
    if (uploaded.length) await db.storage.from(BUCKET).remove(uploaded);
    throw err;
  }
  // удаляем из хранилища файлы, которые больше не нужны
  const used = r => r ? [r.cover, ...r.tracks.map(t => t.file)].filter(Boolean) : [];
  const unused = used(old).filter(u => !used(release).includes(u)).map(inBucket).filter(Boolean);
  if (unused.length) await db.storage.from(BUCKET).remove(unused);
  await refresh('Готово. Релиз уже на сайте');
}

async function refresh(message) {
  await load();
  releases = list; render(); drawList(); toast(message);
}

async function importOld() {
  const {releases: old} = await (await fetch('data.json?' + Date.now())).json();
  if (!old.length) return toast('Старых релизов нет');
  check(await db.from('releases').upsert(old.map(r => ({id: r.id, data: r}))));
  await refresh('Релизы перенесены');
}

async function publish(e) {
  e.preventDefault();
  if (!user) return toast('Сначала войди в аккаунт');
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
