// Студия: вход по email и паролю, добавление, изменение и удаление релизов.
// Использует db (config.js) и функции из app.js: $, esc, kind, toast, render, releases.

let taps = 0, tapTimer;
$('name').onclick = () => {
  clearTimeout(tapTimer);
  tapTimer = setTimeout(() => taps = 0, 1500);
  if (++taps === 5) { taps = 0; openStudio(); }
};

let draft, list = [], user = null;
const BUCKET = 'media';
const byDate = arr => arr.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
const check = res => { if (res.error) throw new Error(res.error.message); return res.data; };
const newDraft = () => ({
  id: 'r' + Date.now(), type: 'single', title: '', artists: 'Галина Провансаль',
  date: '', upcoming: false, cover: '', tracks: []
});
const inBucket = url => (url || '').split(`/public/${BUCKET}/`)[1];
const extOf = file => (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';

async function load() {
  const rows = check(await db.from('releases').select('data'));
  list = byDate(rows.map(r => r.data));
}

function openStudio() {
  $('studio').hidden = false;
  draft = newDraft();
  drawStudio();
  if (!db) return;
  db.auth.getSession().then(async ({ data }) => {
    user = data.session?.user || null;
    if (user) await load();
    drawStudio();
  }).catch(e => toast(e.message));
}

function drawStudio() {
  const account = !db ? '<p class="center">Сначала заполни js/config.js</p>'
    : user ? `<p class="center">Вы вошли: ${esc(user.email)}</p><button id="logout">Выйти из аккаунта</button>`
    : `<form id="login">
         <input name="email" type="email" placeholder="Email" required autocomplete="username">
         <input name="password" type="password" placeholder="Пароль" required autocomplete="current-password">
         <button class="main">Войти</button>
       </form>`;

  const editing = list.some(r => r.id === draft.id);
  const btnText = editing ? 'Сохранить изменения' : 'Опубликовать';

  $('studio').innerHTML = `
    <button id="sClose">‹ Закрыть</button>
    <h2>Студия</h2>
    ${account}
    <h2>${editing ? 'Редактирование' : 'Релиз'}</h2>
    <form id="rel">
      <select name="type">
        <option value="single">Сингл</option>
        <option value="album">Альбом</option>
      </select>
      <input name="title" placeholder="Название релиза" required value="${esc(draft.title)}">
      <input name="artists" placeholder="Артисты" required value="${esc(draft.artists)}">
      <label>Дата выхода<input name="date" type="date" value="${draft.date}"></label>
      <label><input name="upcoming" type="checkbox" ${draft.upcoming ? 'checked' : ''}> Пресейв (ещё не вышел, mp3 не загружаются)</label>
      <label>Обложка<input id="cover" type="file" accept="image/*"></label>
      <label>Добавить mp3 (можно несколько)<input id="mp3" type="file" accept=".mp3,audio/mpeg" multiple></label>
      <div id="tracks"></div>
      <button type="button" id="addName">+ Трек без файла (для пресейва)</button>
      <button class="main" id="publish" data-label="${btnText}">${btnText}</button>
    </form>
    <h2>Мои релизы</h2>
    <div id="list"></div>`;

  const f = $('rel');
  f.querySelector('[name=type]').value = draft.type;
  const sync = e => {
    const n = e.target.name;
    if (n) draft[n] = n === 'upcoming' ? e.target.checked : e.target.value;
  };
  f.oninput = sync;
  f.onchange = sync;
  f.onsubmit = publish;

  $('sClose').onclick = () => { $('studio').hidden = true; };

  if ($('login')) $('login').onsubmit = async e => {
    e.preventDefault();
    try {
      const { email, password } = Object.fromEntries(new FormData(e.target));
      user = check(await db.auth.signInWithPassword({ email, password })).user;
      await load();
      drawStudio();
    } catch (err) { toast(err.message); }
  };

  if ($('logout')) $('logout').onclick = async () => {
    await db.auth.signOut();
    user = null;
    list = [];
    drawStudio();
  };

  $('cover').onchange = e => { draft.coverFile = e.target.files[0]; };
  $('mp3').onchange = e => {
    for (const file of e.target.files) {
      draft.tracks.push({ title: file.name.replace(/\.mp3$/i, ''), artists: draft.artists, file: '', upload: file });
    }
    e.target.value = '';
    drawTracks();
  };
  $('addName').onclick = () => {
    draft.tracks.push({ title: '', artists: draft.artists, file: '' });
    drawTracks();
  };

  drawTracks();
  drawList();
}

function drawTracks() {
  $('tracks').innerHTML = draft.tracks.map((t, i) => `<p>
    <input data-i="${i}" data-k="title" placeholder="Название трека" value="${esc(t.title)}">
    <input data-i="${i}" data-k="artists" placeholder="Артисты" value="${esc(t.artists)}">
    <button type="button" data-del="${i}">Убрать трек</button></p>`).join('');
  $('tracks').oninput = e => {
    const { i, k } = e.target.dataset;
    if (k) draft.tracks[i][k] = e.target.value;
  };
  $('tracks').onclick = e => {
    const i = e.target.dataset.del;
    if (i !== undefined) { draft.tracks.splice(+i, 1); drawTracks(); }
  };
}

function drawList() {
  if (!user) {
    $('list').innerHTML = '<p class="center">Войди, чтобы управлять релизами.</p>';
    return;
  }
  $('list').innerHTML = list.length
    ? list.map(r => `<div class="row">
        <div class="grow"><b>${esc(r.title)}</b><small>${r.upcoming ? 'Пресейв' : kind(r)}</small></div>
        <button data-edit="${r.id}">Изменить</button>
        <button data-remove="${r.id}">Удалить</button>
      </div>`).join('')
    : '<p class="center">Релизов пока нет.</p>';

  $('list').onclick = e => {
    const { edit, remove } = e.target.dataset;
    if (edit) {
      draft = structuredClone(list.find(r => r.id === edit));
      drawStudio();
      $('studio').scrollTop = 0;
    }
    if (remove) {
      // второе нажатие подтверждает удаление
      if (e.target.dataset.sure) save(remove, null).catch(err => toast(err.message));
      else { e.target.dataset.sure = 1; e.target.textContent = 'Точно?'; }
    }
  };
}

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
      if (release.coverFile) release.cover = await upload(release.coverFile, extOf(release.coverFile));
      for (const t of release.tracks) {
        if (t.upload && !release.upcoming) t.file = await upload(t.upload, 'mp3');
        delete t.upload;
      }
      delete release.coverFile;
      check(await db.from('releases').upsert({ id, data: release }));
    } else {
      check(await db.from('releases').delete().eq('id', id));
    }
  } catch (err) {
    if (uploaded.length) await db.storage.from(BUCKET).remove(uploaded);
    throw err;
  }

  // удаляем из хранилища файлы, которые больше не нужны
  const used = r => r ? [r.cover, ...r.tracks.map(t => t.file)].filter(Boolean) : [];
  const unused = used(old).filter(u => !used(release).includes(u)).map(inBucket).filter(Boolean);
  if (unused.length) check(await db.storage.from(BUCKET).remove(unused));

  await refresh(release ? 'Готово. Релиз уже на сайте' : 'Релиз удалён');
}

async function refresh(message) {
  await load();
  releases = list;
  render();
  drawList();
  toast(message);
}

async function publish(e) {
  e.preventDefault();
  const button = $('publish');
  if (!user) return toast('Сначала войди в аккаунт');
  if (draft.tracks.some(t => !t.title.trim())) return toast('У каждого трека должно быть название');
  if (!draft.cover && !draft.coverFile) return toast('Добавь обложку');
  if (!draft.upcoming && (!draft.tracks.length || draft.tracks.some(t => !t.file && !t.upload)))
    return toast('У каждого вышедшего трека должен быть mp3');
  if (!draft.date) draft.date = new Date().toISOString().slice(0, 10);

  button.disabled = true;
  button.textContent = 'Загружаю…';
  try {
    await save(draft.id, { ...draft, tracks: draft.tracks.map(t => ({ ...t })) });
    draft = newDraft();
    drawStudio();
  } catch (err) {
    toast(err.message);
    button.disabled = false;
    button.textContent = button.dataset.label;
  }
}
