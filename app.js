/* Galina Provansal Music — mobile artist-page prototype.
   Release data and secure studio are not connected yet. */
(() => {
  "use strict";
  const tg = window.Telegram?.WebApp;
  if (tg) {
    tg.ready();
    tg.expand();
    try {
      tg.setHeaderColor("#351034");
      tg.setBackgroundColor("#351034");
    } catch (_) {}
  }

  const $ = (selector) => document.querySelector(selector);
  const audio = $("#audio");
  const toast = $("#toast");
  let toastTimer;
  let tracks = [];
  let activeTrack = -1;

  function notify(message) {
    toast.textContent = message;
    toast.classList.add("show");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("show"), 2500);
  }

  function updatePlayState() {
    const icon = audio.paused ? "▶" : "Ⅱ";
    $("#togglePlay").textContent = icon;
    $("#mainPlayButton").textContent = icon;
    $("#togglePlay").setAttribute("aria-label", audio.paused ? "Воспроизвести" : "Пауза");
    $("#mainPlayButton").setAttribute("aria-label", audio.paused ? "Воспроизвести" : "Пауза");
  }

  function playTrack(index) {
    if (!tracks.length) {
      notify("Треки появятся после добавления музыки.");
      return;
    }
    activeTrack = (index + tracks.length) % tracks.length;
    const track = tracks[activeTrack];
    audio.src = track.audio;
    $("#playerTitle").textContent = track.title;
    $("#playerArtist").textContent = track.artist || "Галина Провансаль";
    $("#playerArt").textContent = "♫";
    audio.play().then(updatePlayState).catch(() => notify("Не удалось запустить воспроизведение."));
  }

  function togglePlayback() {
    if (!audio.src) {
      notify("Пока нет треков для воспроизведения.");
      return;
    }
    if (audio.paused) {
      audio.play().catch(() => notify("Не удалось запустить воспроизведение."));
    } else {
      audio.pause();
    }
    updatePlayState();
  }

  $("#togglePlay").addEventListener("click", togglePlayback);
  $("#mainPlayButton").addEventListener("click", () => {
    if (audio.src) togglePlayback();
    else if (tracks.length) playTrack(0);
    else notify("Музыка скоро появится.");
  });
  $("#shuffleButton").addEventListener("click", () => {
    if (!tracks.length) return notify("Пока нечего перемешивать.");
    const next = Math.floor(Math.random() * tracks.length);
    playTrack(next);
  });
  $("#nextButton").addEventListener("click", () => {
    if (activeTrack < 0) return notify("Сначала выберите трек.");
    playTrack(activeTrack + 1);
  });

  audio.addEventListener("play", updatePlayState);
  audio.addEventListener("pause", updatePlayState);
  audio.addEventListener("ended", () => {
    if (activeTrack >= 0) playTrack(activeTrack + 1);
  });
  audio.addEventListener("timeupdate", () => {
    if (!Number.isFinite(audio.duration) || !audio.duration) return;
    $("#progressFill").style.width = (audio.currentTime / audio.duration * 100) + "%";
  });

  $("#favoriteButton").addEventListener("click", () => {
    const button = $("#favoriteButton");
    const saved = button.classList.toggle("selected");
    button.textContent = saved ? "★" : "☆";
    notify(saved ? "Добавлено в избранное на этом устройстве." : "Убрано из избранного.");
  });

  $("#shareButton").addEventListener("click", async () => {
    const shareData = {
      title: "Галина Провансаль",
      text: "Музыка Галины Провансаль",
      url: window.location.href
    };
    try {
      if (navigator.share) await navigator.share(shareData);
      else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(window.location.href);
        notify("Ссылка скопирована.");
      } else notify("Поделитесь ссылкой на страницу вручную.");
    } catch (error) {
      if (error?.name !== "AbortError") notify("Не удалось поделиться ссылкой.");
    }
  });

  $("#backButton").addEventListener("click", () => {
    if (window.history.length > 1) window.history.back();
    else window.scrollTo({ top: 0, behavior: "smooth" });
  });
  $("#profileButton").addEventListener("click", () => notify("Профиль и студия появятся в следующих обновлениях."));
  $("#searchNav").addEventListener("click", () => notify("Поиск станет доступен после подключения каталога."));
  $("#allVideosButton").addEventListener("click", () => notify("Видео пока не добавлены."));

  document.querySelectorAll("[data-scroll]").forEach((button) => {
    button.addEventListener("click", () => {
      const target = document.getElementById(button.dataset.scroll);
      target?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });

  document.querySelectorAll("[data-filter]").forEach((button) => {
    button.addEventListener("click", () => {
      const target = button.dataset.filter === "album" ? "albumsShelf" : "singlesShelf";
      document.getElementById(target)?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  });

  document.querySelectorAll(".nav-item[href]").forEach((item) => {
    item.addEventListener("click", () => {
      document.querySelectorAll(".nav-item").forEach((nav) => nav.classList.remove("active"));
      item.classList.add("active");
    });
  });

  // These arrays will be populated from the Worker API after backend setup.
  const releases = [];
  const videos = [];

  function renderShelf(containerId, items, emptyText, isVideo = false) {
    const container = document.getElementById(containerId);
    if (!items.length) {
      container.innerHTML = isVideo
        ? '<div class="video-empty"><span>▷</span><small>Клипы и видео появятся здесь</small></div>'
        : '<div class="shelf-empty">' + emptyText + '</div>';
      return;
    }
    container.replaceChildren();
    items.forEach((item) => {
      const card = document.createElement("article");
      card.className = "shelf-card";
      const cover = document.createElement("div");
      cover.className = "shelf-cover";
      if (item.cover) {
        const image = document.createElement("img");
        image.src = item.cover;
        image.alt = "Обложка: " + item.title;
        cover.append(image);
      } else cover.textContent = "♫";
      const title = document.createElement("h3");
      title.textContent = item.title;
      const sub = document.createElement("p");
      sub.textContent = item.year || item.typeLabel || "Релиз";
      card.append(cover, title, sub);
      container.append(card);
    });
  }

  renderShelf("albumsShelf", releases.filter((item) => item.type === "album"), "Альбомы пока не добавлены");
  renderShelf("singlesShelf", releases.filter((item) => item.type !== "album"), "Синглы пока не добавлены");
  renderShelf("videosShelf", videos, "", true);
  updatePlayState();
})();