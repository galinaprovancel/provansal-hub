/* Galina Provansal Music — frontend prototype.
   The catalogue API and secured studio will be added in a later backend step. */
(() => {
  const tg = window.Telegram?.WebApp;
  if (tg) {
    tg.ready();
    tg.expand();
    try { tg.setHeaderColor("#170d20"); tg.setBackgroundColor("#100b15"); } catch (_) {}
  }
  const $ = (selector) => document.querySelector(selector);
  const audio = $("#audio");
  const toast = $("#toast");
  let toastTimer;
  let tracks = [];
  let currentTrack = -1;
  $("#year").textContent = new Date().getFullYear();

  function notify(message) {
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 2600);
  }
  function formatTime(value) {
    if (!Number.isFinite(value)) return "0:00";
    return Math.floor(value / 60) + ":" + Math.floor(value % 60).toString().padStart(2, "0");
  }
  function updatePlayButton() {
    $("#togglePlay").textContent = audio.paused ? "▶" : "Ⅱ";
    $("#togglePlay").setAttribute("aria-label", audio.paused ? "Воспроизвести" : "Пауза");
  }
  function playTrack(index) {
    if (!tracks.length) return notify("Пока нет доступных треков.");
    currentTrack = (index + tracks.length) % tracks.length;
    const track = tracks[currentTrack];
    audio.src = track.audio;
    $("#playerTitle").textContent = track.title;
    $("#playerArtist").textContent = track.artist || "Галина Провансаль";
    audio.play().then(updatePlayButton).catch(() => notify("Не удалось начать воспроизведение."));
  }
  $("#togglePlay").addEventListener("click", () => {
    if (!audio.src) return notify("Пока нет доступных треков.");
    if (audio.paused) audio.play().catch(() => notify("Не удалось начать воспроизведение."));
    else audio.pause();
    updatePlayButton();
  });
  $("#prevButton").addEventListener("click", () => currentTrack >= 0 ? playTrack(currentTrack - 1) : notify("Сначала выберите трек."));
  $("#nextButton").addEventListener("click", () => currentTrack >= 0 ? playTrack(currentTrack + 1) : notify("Сначала выберите трек."));
  $("#muteButton").addEventListener("click", () => {
    audio.muted = !audio.muted;
    $("#muteButton").textContent = audio.muted ? "◖×" : "◖))";
  });
  audio.addEventListener("timeupdate", () => {
    $("#currentTime").textContent = formatTime(audio.currentTime);
    $("#progress").value = audio.duration ? audio.currentTime / audio.duration * 100 : 0;
  });
  audio.addEventListener("loadedmetadata", () => $("#duration").textContent = formatTime(audio.duration));
  audio.addEventListener("play", updatePlayButton);
  audio.addEventListener("pause", updatePlayButton);
  audio.addEventListener("ended", () => currentTrack >= 0 && playTrack(currentTrack + 1));
  $("#progress").addEventListener("input", e => {
    if (audio.duration) audio.currentTime = Number(e.target.value) / 100 * audio.duration;
  });
  $("#playAllButton").addEventListener("click", () => tracks.length ? playTrack(0) : notify("Музыка скоро появится."));
  document.querySelectorAll("[data-scroll]").forEach(button => button.addEventListener("click", () => {
    document.getElementById(button.dataset.scroll)?.scrollIntoView({behavior:"smooth"});
  }));
  $("#searchToggle").addEventListener("click", () => notify("Поиск появится после подключения каталога."));
  document.querySelectorAll(".filter-chip").forEach(chip => chip.addEventListener("click", () => {
    document.querySelectorAll(".filter-chip").forEach(item => {
      item.classList.toggle("active", item === chip);
      item.setAttribute("aria-selected", item === chip ? "true" : "false");
    });
    renderReleases(chip.dataset.filter);
  }));
  function renderReleases(filter = "all") {
    // Intentionally empty until actual releases are entered in the secured studio.
    const releases = [];
    const visible = filter === "all" ? releases : releases.filter(item => item.type === filter);
    $("#releaseCount").textContent = visible.length + " релизов";
    $("#releaseGrid").innerHTML = visible.length ? "" :
      '<div class="empty-state"><div class="empty-disc">♫</div><h3>Музыка скоро появится</h3><p>Здесь будут альбомы, EP и синглы Галины Провансаль.</p></div>';
  }
  renderReleases();
})();