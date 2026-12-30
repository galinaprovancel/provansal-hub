// Студия: вход по email и паролю, добавление, изменение и удаление релизов.
// Использует db (config.js) и функции из app.js: $, esc, kind, toast, render, hasDb, normalize.

// Скрытый вход: пять быстрых нажатий на имя артистки
let taps = 0, tapTimer;
$('name').onclick = () => {
  clearTimeout(tapTimer);
  tapTimer = setTimeout(() => { taps = 0; }, 1500);
  if (++taps === 5) { taps = 0; openStudio(); }
};

// Ограничения. Сервер тоже проверяет размер и тип файлов (см. setup.sql)
const LIMITS = { text: 120, cover: 10e6, audio: 50e6, tracks: 60 };
const IMAGE_TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };
const BUCKET = 'media';

let draft, list = [], user = null;
const byDate = arr => arr.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
const check = res => { if (res.error) throw new Error(res.error.message); return res.data; };
const clip = (s, n = LIMITS.text) => String(s ?? '').trim().slice(0, n);
const safeId = id => (typeof id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : null);
const extOf = name => (String(name).split('.').pop() || '').toLowerCase();
const isMp3 = file => extOf(file.name) === 'mp3' && file.size > 0;
const newDraft = () => ({
  id: 'r' + Date.now().toString(36), type: 'single', title: '', artists: 'Галина Провансаль',
  date: '', upcoming: false, cover: '', tracks: []
});
// Из публичной ссылки достаём путь внутри bucket, только если он безопасный
const bucketPath = url => {
  const p = String(url || '').split(`/public/${BUCKET}/`)[1];
  return p && /^[A-Za-z0-9_\-./]+$/.test(p) && !p.includes('..') ? p : null;
};

async function load() {
  const rows = check(await db.from('releases').select('data'));
  list = byDate(rows.map(r => r && r.data).filter(r => r && r.id));
}

function openStudio() {
  $('studio').hidden = false;
  draft = newDraft();
  drawStudio();
  if (!hasDb()) return;
  db.auth.getSession().then(async ({ data }) => {
    user = data.session?.user || null;
    if (user) await load();
    drawStudio();
  }).catch(e => toast(e.message));
}

function drawStudio() {
  const account = !hasDb() ? '<p class="center">Сначала заполни js/config.js</p>'
    : user ? `<p class="center">Вы вошли: ${esc(user.email)}</p><button id="logout">Выйти из аккаунта</button>`
    : `<form id="login">
         <input name="email" type="email" placeholder="Email" required autocomplete="username" maxlength="120">
         <input name="password" type="password" placeholder="Пароль" required autocomplete="current-password" maxlength="200">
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
      <input name="title" placeholder="Название релиза" required maxlength="${LIMITS.text}" value="${esc(draft.title)}">
      <input name="artists" placeholder="Артисты" required maxlength="${LIMITS.text}" value="${esc(draft.artists)}">
      <label>Дата выхода<input name="date" type="date" value="${esc(draft.date)}"></label>
      <label><input name="upcoming" type="checkbox" ${draft.upcoming ? 'checked' : ''}> Пресейв (ещё не вышел, mp3 не загружаются)</label>
      <label>Обложка (JPG, PNG, WebP, до 10 МБ)<input id="cover" type="file" accept="image/jpeg,image/png,image/webp,image/gif"></label>
      <label>Добавить mp3 (можно несколько, до 50 МБ каждый)<input id="mp3" type="file" accept=".mp3,audio/mpeg" multiple></label>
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
    const { email, password } = Object.fromEntries(new FormData(e.target));
    try {
      user = check(await db.auth.signInWithPassword({ email: clip(email, 120), password })).user;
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

  $('cover').onchange = e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!IMAGE_TYPES[extOf(file.name)]) return toast('Обложка должна быть JPG, PNG, WebP или GIF');
    if (file.size > LIMITS.cover) return toast('Обложка больше 10 МБ');
    draft.coverFile = file;
    toast('Обложка выбрана');
  };

  $('mp3').onchange = e => {
    const files = [...e.target.files];
    e.target.value = '';
    let added = 0;
    for (const file of files) {
      if (!isMp3(file)) { toast(`Не mp3: ${file.name}`); continue; }
      if (file.size > LIMITS.audio) { toast(`Больше 50 МБ: ${file.name}`); continue; }
      if (draft.tracks.length >= LIMITS.tracks) { toast('Слишком много треков'); break; }
      draft.tracks.push({ title: clip(file.name.replace(/\.mp3$/i, '')), artists: draft.artists, file: '', upload: file });
      added++;
    }
    if (added) drawTracks();
  };

  $('addName').onclick = () => {
    if (draft.tracks.length >= LIMITS.tracks) return toast('Слишком много треков');
    draft.tracks.push({ title: '', artists: draft.artists, file: '' });
    drawTracks();
  };

  drawTracks();
  drawList();
}

function drawTracks() {
  $('tracks').innerHTML = draft.tracks.map((t, i) => `<p>
    <input data-i="${i}" data-k="title" maxlength="${LIMITS.text}" placeholder="Название трека" value="${esc(t.title)}">
    <input data-i="${i}" data-k="artists" maxlength="${LIMITS.text}" placeholder="Артисты" value="${esc(t.artists)}">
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
        <button data-edit="${esc(r.id)}">Изменить</button>
        <button data-remove="${esc(r.id)}">Удалить</button>
      </div>`).join('')
    : '<p class="center">Релизов пока нет.</p>';

  $('list').onclick = e => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const { edit, remove } = btn.dataset;
    if (edit) {
      const r = list.find(x => x.id === edit);
      if (!r) return;
      draft = structuredClone(r);
      drawStudio();
      $('studio').scrollTop = 0;
      return;
    }
    if (remove) {
      // второе нажатие в течение 4 секунд подтверждает удаление
      if (btn.dataset.sure) return save(remove, null).catch(err => toast(err.message));
      btn.dataset.sure = '1';
      btn.textContent = 'Точно?';
      setTimeout(() => { delete btn.dataset.sure; btn.textContent = 'Удалить'; }, 4000);
    }
  };
}

// Файлы уходят в Storage с явным типом, релиз записывается в базу
async function save(id, release) {
  if (!safeId(id)) throw new Error('Некорректный id релиза');
  const old = list.find(r => r.id === id);
  const uploaded = [];
  let n = 0;
  const upload = async (file, ext, contentType) => {
    const path = `${id}/${Date.now().toString(36)}-${n++}.${ext}`;
    check(await db.storage.from(BUCKET).upload(path, file, { contentType, cacheControl: '31536000' }));
    uploaded.push(path);
    return db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  };
  try {
    if (release) {
      if (release.coverFile) {
        const ext = extOf(release.coverFile.name);
        release.cover = await upload(release.coverFile, ext === 'jpeg' ? 'jpg' : ext, IMAGE_TYPES[ext]);
      }
      for (const t of release.tracks) {
        if (t.upload && !release.upcoming) t.file = await upload(t.upload, 'mp3', 'audio/mpeg');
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
  const unused = used(old).filter(u => !used(release).includes(u)).map(bucketPath).filter(Boolean);
  if (unused.length) check(await db.storage.from(BUCKET).remove(unused));

  await refresh(release ? 'Готово. Релиз уже на сайте' : 'Релиз удалён');
}

async function refresh(message) {
  await load();
  releases = normalize(list);
  render();
  drawList();
  toast(message);
}

async function publish(e) {
  e.preventDefault();
  if (!user) return toast('Сначала войди в аккаунт');

  // Приводим данные к виду, который можно сохранить
  draft.title = clip(draft.title);
  draft.artists = clip(draft.artists) || 'Галина Провансаль';
  draft.type = draft.type === 'album' ? 'album' : 'single';
  draft.upcoming = !!draft.upcoming;
  draft.date = /^\d{4}-\d{2}-\d{2}$/.test(draft.date) ? draft.date : new Date().toISOString().slice(0, 10);
  draft.tracks.forEach(t => { t.title = clip(t.title); t.artists = clip(t.artists) || draft.artists; });

  if (!draft.title) return toast('Укажи название релиза');
  if (draft.tracks.some(t => !t.title)) return toast('У каждого трека должно быть название');
  if (!draft.cover && !draft.coverFile) return toast('Добавь обложку');
  if (!draft.upcoming && (!draft.tracks.length || draft.tracks.some(t => !t.file && !t.upload)))
    return toast('У каждого вышедшего трека должен быть mp3');

  const button = $('publish');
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
} draft.upcoming = !!draft.upcoming;
  draft.date = /^\d{4}-\d{2}-\d{2}$/.test(draft.date) ? draft.date : new Date().toISOString().slice(0, 10);
  draft.tracks.forEach(t => { t.title = clip(t.title); t.artists = clip(t.artists) || draft.artists; });

  if (!draft.title) return toast('Укажи название релиза');
  if (draft.tracks.some(t => !t.title)) return toast('У каждого трека должно быть название');
  if (!draft.cover && !draft.coverFile) return toast('Добавь обложку');
  if (!draft.upcoming && (!draft.tracks.length || draft.tracks.some(t => !t.file && !t.upload)))
    return toast('У каждого вышедшего трека должен быть mp3');

  const button = $('publish');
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
