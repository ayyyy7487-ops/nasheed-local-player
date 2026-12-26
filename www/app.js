// مشغل الأناشيد والصوتيات المحلي - تخزين محلي 100% بدون سحابة أو حسابات

const DEFAULT_COVER =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 120 120'%3E%3Crect width='120' height='120' rx='18' fill='%231e293b'/%3E%3Ctext x='60' y='72' text-anchor='middle' font-size='48'%3E🎵%3C/text%3E%3C/svg%3E";

const DB_NAME = "NasheedLocalPlayerDB";
const DB_VERSION = 1;
let db = null;

// حالة التطبيق
const state = {
  tracks: [],
  playlists: [],
  currentTrackId: null,
  currentQueue: [],
  isPlaying: false,
  shuffle: false,
  repeat: false,
  filter: "all",
  editingTrackId: null,
};

// عناصر DOM
const audio = document.getElementById("audioPlayer");
const libraryList = document.getElementById("libraryList");
const librarySearch = document.getElementById("librarySearch");
const librarySort = document.getElementById("librarySort");
const onlineQueryInput = document.getElementById("onlineQueryInput");
const onlineSearchBtn = document.getElementById("onlineSearchBtn");
const onlineResults = document.getElementById("onlineResults");
const smartStatusBox = document.getElementById("smartStatusBox");
const playlistsContainer = document.getElementById("playlistsContainer");

// تهيئة قاعدة البيانات المحلية IndexedDB
function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const database = e.target.result;
      if (!database.objectStoreNames.contains("tracks")) {
        database.createObjectStore("tracks", { keyPath: "id" });
      }
      if (!database.objectStoreNames.contains("playlists")) {
        database.createObjectStore("playlists", { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function dbGetAll(storeName) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

function dbPut(storeName, item) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const req = tx.objectStore(storeName).put(item);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

function dbDelete(storeName, id) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const req = tx.objectStore(storeName).delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

// حفظ نسخة في مجلد الجهاز المخصص عبر Capacitor Filesystem إن توفر
async function mirrorToDeviceFolder(filename, blob) {
  try {
    const cap = window.Capacitor;
    if (!cap || !cap.Plugins || !cap.Plugins.Filesystem) return;
    const { Filesystem } = cap.Plugins;
    const reader = new FileReader();
    reader.onloadend = async () => {
      const base64 = String(reader.result).split(",")[1];
      if (!base64) return;
      await Filesystem.writeFile({
        path: `NasheedPlayer/${filename}`,
        data: base64,
        directory: "DOCUMENTS",
        recursive: true,
      });
    };
    reader.readAsDataURL(blob);
  } catch (_) {
    // التخزين في IndexedDB يظل يعمل دائماً كنسخة محلية أساسية
  }
}

// تحميل البيانات عند بدء التطبيق
async function init() {
  db = await openDB();
  state.tracks = await dbGetAll("tracks");
  state.playlists = await dbGetAll("playlists");
  renderLibrary();
  renderPlaylists();
  setupEventListeners();
  setupMediaSession();
}

// تنسيق الوقت
function formatTime(sec) {
  if (!isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

// عرض رسالة حالة واضحة بالعربية
function showStatus(message, type = "info", extraHtml = "") {
  smartStatusBox.className = `status-box ${type}`;
  smartStatusBox.innerHTML = `<p style="margin:0 0 6px">${message}</p>${extraHtml}`;
  smartStatusBox.classList.remove("hidden");
}

// عرض المكتبة المحلية
function renderLibrary() {
  const q = librarySearch.value.trim().toLowerCase();
  const sort = librarySort.value;
  let items = [...state.tracks];

  if (state.filter === "favorites") {
    items = items.filter((t) => t.favorite);
  }
  if (q) {
    items = items.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        (t.artist && t.artist.toLowerCase().includes(q))
    );
  }

  if (sort === "title") {
    items.sort((a, b) => a.title.localeCompare(b.title, "ar"));
  } else if (sort === "favorites") {
    items.sort((a, b) => (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0));
  } else {
    items.sort((a, b) => b.createdAt - a.createdAt);
  }

  if (items.length === 0) {
    libraryList.innerHTML = `
      <div class="empty-state">
        <p>المكتبة المحلية فارغة حالياً.</p>
        <p>استخدم تبويب <strong>بحث وتحميل</strong> أو زر <strong>استيراد ملف</strong> لإضافة أناشيدك.</p>
      </div>`;
    return;
  }

  libraryList.innerHTML = items
    .map(
      (t) => `
    <div class="track-item ${t.id === state.currentTrackId ? "playing" : ""}" data-id="${t.id}">
      <img class="track-cover" src="${t.cover || DEFAULT_COVER}" alt="غلاف" />
      <div class="track-info" onclick="window.__playTrack('${t.id}')">
        <div class="track-title">${escapeHtml(t.title)}</div>
        <div class="track-sub">${escapeHtml(t.artist || "محلي")}</div>
      </div>
      <div class="track-actions">
        <button class="icon-btn" onclick="window.__toggleFav('${t.id}')" title="مفضلة">${t.favorite ? "❤️" : "🤍"}</button>
        <button class="icon-btn" onclick="window.__openEditMeta('${t.id}')" title="تعديل">✏️</button>
        <button class="icon-btn" onclick="window.__deleteTrack('${t.id}')" title="حذف">🗑️</button>
      </div>
    </div>`
    )
    .join("");
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// تشغيل مقطع محلي
window.__playTrack = async (id, customQueue = null) => {
  const track = state.tracks.find((t) => t.id === id);
  if (!track) return;

  state.currentTrackId = id;
  state.currentQueue = customQueue || state.tracks.map((t) => t.id);

  const url = URL.createObjectURL(track.blob);
  audio.src = url;
  try {
    await audio.play();
    state.isPlaying = true;
  } catch (err) {
    state.isPlaying = false;
  }

  updatePlayerUI(track);
  renderLibrary();
};

function updatePlayerUI(track) {
  document.getElementById("miniPlayer").classList.remove("hidden");
  document.getElementById("miniTitle").textContent = track.title;
  document.getElementById("miniArtist").textContent = track.artist || "محلي";
  document.getElementById("miniCover").src = track.cover || DEFAULT_COVER;

  document.getElementById("fullTitle").textContent = track.title;
  document.getElementById("fullArtist").textContent = track.artist || "محلي";
  document.getElementById("fullCover").src = track.cover || DEFAULT_COVER;
  document.getElementById("fullFavBtn").textContent = track.favorite ? "❤️" : "🤍";

  const playIcon = state.isPlaying ? "⏸️" : "▶️";
  document.getElementById("miniPlayBtn").textContent = playIcon;
  document.getElementById("playPauseBtn").textContent = playIcon;

  renderLyrics(track.lyrics || "", audio.currentTime);
  updateMediaSessionMetadata(track);
}

// عرض الكلمات مع دعم LRC المتزامن
function renderLyrics(lyricsText, currentTime) {
  const container = document.getElementById("lyricsContent");
  if (!lyricsText.trim()) {
    container.textContent = "لا توجد كلمات محفوظة لهذا المقطع.";
    return;
  }

  const lines = lyricsText.split(/\r?\n/);
  const lrcRegex = /^\[(\d{2}):(\d{2})(?:\.(\d{2,3}))?\](.*)$/;
  const parsed = lines.map((line) => {
    const m = line.match(lrcRegex);
    if (!m) return { time: null, text: line };
    const sec = parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
    return { time: sec, text: m[4].trim() };
  });

  if (parsed.some((p) => p.time !== null)) {
    let activeIdx = -1;
    parsed.forEach((p, idx) => {
      if (p.time !== null && currentTime >= p.time) activeIdx = idx;
    });
    container.innerHTML = parsed
      .map(
        (p, idx) =>
          `<div class="lyric-line ${idx === activeIdx ? "active" : ""}">${escapeHtml(p.text || "♪")}</div>`
      )
      .join("");
  } else {
    container.textContent = lyricsText;
  }
}

// التحكم في التشغيل
function togglePlayPause() {
  if (!state.currentTrackId && state.tracks.length > 0) {
    window.__playTrack(state.tracks[0].id);
    return;
  }
  if (audio.paused) {
    audio.play();
    state.isPlaying = true;
  } else {
    audio.pause();
    state.isPlaying = false;
  }
  const track = state.tracks.find((t) => t.id === state.currentTrackId);
  if (track) updatePlayerUI(track);
}

function playNext() {
  if (!state.currentQueue.length) return;
  if (state.shuffle) {
    const rand = state.currentQueue[Math.floor(Math.random() * state.currentQueue.length)];
    window.__playTrack(rand, state.currentQueue);
    return;
  }
  const idx = state.currentQueue.indexOf(state.currentTrackId);
  const nextIdx = (idx + 1) % state.currentQueue.length;
  window.__playTrack(state.currentQueue[nextIdx], state.currentQueue);
}

function playPrev() {
  if (!state.currentQueue.length) return;
  const idx = state.currentQueue.indexOf(state.currentTrackId);
  const prevIdx = (idx - 1 + state.currentQueue.length) % state.currentQueue.length;
  window.__playTrack(state.currentQueue[prevIdx], state.currentQueue);
}

// المفضلة والحذف وتعديل البيانات
window.__toggleFav = async (id) => {
  const track = state.tracks.find((t) => t.id === id);
  if (!track) return;
  track.favorite = !track.favorite;
  await dbPut("tracks", track);
  renderLibrary();
  if (id === state.currentTrackId) updatePlayerUI(track);
};

window.__deleteTrack = async (id) => {
  await dbDelete("tracks", id);
  state.tracks = state.tracks.filter((t) => t.id !== id);
  renderLibrary();
};

window.__openEditMeta = (id) => {
  const track = state.tracks.find((t) => t.id === id);
  if (!track) return;
  state.editingTrackId = id;
  document.getElementById("editTitleInput").value = track.title;
  document.getElementById("editArtistInput").value = track.artist || "";
  document.getElementById("editLyricsText").value = track.lyrics || "";
  document.getElementById("editMetaModal").classList.remove("hidden");
};

// استيراد ملفات صوتية محلية من الجهاز
async function importLocalFiles(files) {
  for (const file of files) {
    const id = `local_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const title = file.name.replace(/\.[^.]+$/, "");
    const track = {
      id,
      title,
      artist: "ملف محلي",
      blob: file,
      cover: null,
      lyrics: "",
      favorite: false,
      createdAt: Date.now(),
    };
    await dbPut("tracks", track);
    await mirrorToDeviceFolder(file.name, file);
    state.tracks.push(track);
  }
  renderLibrary();
}

// البحث المباشر والحلول الذكية ("Every Possible Solution")
async function handleSearchOrUrl(rawInput) {
  const query = rawInput.trim();
  if (!query) return;

  const isUrl = /^https?:\/\//i.test(query);
  if (isUrl) {
    await handleDirectOrSmartUrl(query);
  } else {
    await searchAudioSources(query);
  }
}

async function handleDirectOrSmartUrl(url) {
  showStatus("جاري محاولة استخراج الصوت من الرابط...", "info");

  // 1. إذا كان رابطاً مباشراً لملف صوتي
  if (/\.(mp3|m4a|wav|ogg|aac)(\?.*)?$/i.test(url)) {
    try {
      await downloadAndSaveTrack(url, extractTitleFromUrl(url), "رابط مباشر");
      return;
    } catch (_) {
      // ننتقل للحلول البديلة
    }
  }

  // 2. محاولة استخراج الصوت عبر واجهات Piped العامة (لروابط يوتيوب وغيرها)
  const ytMatch = url.match(/(?:v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  if (ytMatch) {
    const videoId = ytMatch[1];
    const pipedInstances = [
      "https://pipedapi.kavin.rocks",
      "https://pipedapi.tokhmi.xyz",
      "https://api.piped.projectsegfau.lt",
    ];
    for (const host of pipedInstances) {
      try {
        const res = await fetch(`${host}/streams/${videoId}`);
        if (!res.ok) continue;
        const data = await res.json();
        const audioStream = (data.audioStreams || []).find((s) => s.url);
        if (audioStream) {
          await downloadAndSaveTrack(audioStream.url, data.title || "مقطع صوتي", data.uploader || "يوتيوب");
          return;
        }
      } catch (_) {
        // تجربة الخادم التالي
      }
    }
  }

  // 3. الحل الذكي البديل (Smart Fallback): استنتاج اسم البحث وتقديم بدائل عملية بدون توقف
  const inferredQuery = extractTitleFromUrl(url);
  showStatus(
    `تعذر استخراج بث صوتي مباشر من هذا الرابط بسبب قيود المصدر. لا تقلق! يمكنك البحث بالاسم في المصادر المفتوحة أو اختيار ملف من جهازك:`,
    "error",
    `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">
      <button class="btn btn-primary btn-sm" id="fallbackSearchBtn">🔍 بحث عن: "${escapeHtml(inferredQuery)}"</button>
      <label class="btn btn-outline btn-sm" for="localFileInput">📁 اختيار ملف من الجهاز</label>
    </div>`
  );
  const btn = document.getElementById("fallbackSearchBtn");
  if (btn) {
    btn.onclick = () => {
      onlineQueryInput.value = inferredQuery;
      searchAudioSources(inferredQuery);
    };
  }
}

function extractTitleFromUrl(url) {
  try {
    const u = new URL(url);
    const last = u.pathname.split("/").filter(Boolean).pop() || u.hostname;
    return decodeURIComponent(last).replace(/[-_]/g, " ").replace(/\.[^.]+$/, "");
  } catch {
    return "أنشودة";
  }
}

// البحث في Internet Archive (مصدر مفتوح ومجاني للصوتيات والأناشيد)
async function searchAudioSources(query) {
  showStatus(`جاري البحث عن "${escapeHtml(query)}"...`, "info");
  onlineResults.innerHTML = "";

  try {
    const apiUrl = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
      `${query} AND mediatype:(audio)`
    )}&fl[]=identifier,title,creator&rows=12&page=1&output=json`;

    const res = await fetch(apiUrl);
    const data = await res.json();
    const docs = (data.response && data.response.docs) || [];

    if (docs.length === 0) {
      showStatus(
        `لم يتم العثور على نتائج مطابقة لـ "${escapeHtml(query)}". جرّب كلمات أبسط أو استورد ملفاً من جهازك.`,
        "error"
      );
      return;
    }

    showStatus(`تم العثور على ${docs.length} نتيجة. اضغط "تحميل وحفظ" للحفظ محلياً.`, "success");
    onlineResults.innerHTML = docs
      .map(
        (d) => `
      <div class="track-item">
        <div class="track-info">
          <div class="track-title">${escapeHtml(d.title || d.identifier)}</div>
          <div class="track-sub">${escapeHtml(d.creator || "Archive.org")}</div>
        </div>
        <button class="btn btn-primary btn-sm" onclick="window.__downloadArchiveItem('${escapeHtml(
          d.identifier
        )}', '${escapeHtml(d.title || d.identifier)}', '${escapeHtml(d.creator || "Archive.org")}')">
          ⬇️ تحميل وحفظ
        </button>
      </div>`
      )
      .join("");
  } catch (err) {
    showStatus("تعذر الاتصال بمصدر البحث حالياً. تأكد من الإنترنت أو استورد ملفاً محلياً.", "error");
  }
}

window.__downloadArchiveItem = async (identifier, title, creator) => {
  showStatus(`جاري جلب ملفات "${escapeHtml(title)}"...`, "info");
  try {
    const metaRes = await fetch(`https://archive.org/metadata/${identifier}`);
    const meta = await metaRes.json();
    const audioFile = (meta.files || []).find((f) => /\.(mp3|m4a|ogg)$/i.test(f.name));
    if (!audioFile) {
      showStatus("لا يوجد ملف MP3/M4A مباشر في هذا العنصر.", "error");
      return;
    }
    const fileUrl = `https://archive.org/download/${identifier}/${encodeURIComponent(audioFile.name)}`;
    await downloadAndSaveTrack(fileUrl, title, creator);
  } catch (err) {
    showStatus("حدث خطأ أثناء التحميل. جرّب نتيجة أخرى.", "error");
  }
};

async function downloadAndSaveTrack(url, title, artist) {
  showStatus(`جاري تحميل "${escapeHtml(title)}" وحفظه محلياً...`, "info");
  const res = await fetch(url);
  if (!res.ok) throw new Error("Download failed");
  const blob = await res.blob();
  const id = `dl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const track = {
    id,
    title,
    artist,
    blob,
    cover: null,
    lyrics: "",
    favorite: false,
    createdAt: Date.now(),
  };
  await dbPut("tracks", track);
  await mirrorToDeviceFolder(`${title}.mp3`, blob);
  state.tracks.push(track);
  renderLibrary();
  showStatus(`✅ تم تحميل "${escapeHtml(title)}" وحفظه في مكتبتك المحلية بنجاح!`, "success");
}

// قوائم التشغيل
function renderPlaylists() {
  if (state.playlists.length === 0) {
    playlistsContainer.innerHTML = `<div class="empty-state">لا توجد قوائم تشغيل بعد. أنشئ قائمتك الأولى بالأعلى.</div>`;
    return;
  }
  playlistsContainer.innerHTML = state.playlists
    .map(
      (pl) => `
    <div class="track-item">
      <div class="track-info">
        <div class="track-title">🎶 ${escapeHtml(pl.name)}</div>
        <div class="track-sub">${pl.trackIds.length} مقاطع</div>
      </div>
      <button class="icon-btn" onclick="window.__deletePlaylist('${pl.id}')">🗑️</button>
    </div>`
    )
    .join("");
}

window.__deletePlaylist = async (id) => {
  await dbDelete("playlists", id);
  state.playlists = state.playlists.filter((p) => p.id !== id);
  renderPlaylists();
};

// MediaSession لأزرار شاشة القفل والإشعارات
function setupMediaSession() {
  if (!("mediaSession" in navigator)) return;
  navigator.mediaSession.setActionHandler("play", togglePlayPause);
  navigator.mediaSession.setActionHandler("pause", togglePlayPause);
  navigator.mediaSession.setActionHandler("previoustrack", playPrev);
  navigator.mediaSession.setActionHandler("nexttrack", playNext);
}

function updateMediaSessionMetadata(track) {
  if (!("mediaSession" in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: track.title,
    artist: track.artist || "صوتياتي",
    album: "المكتبة المحلية",
  });
}

// ربط الأحداث
function setupEventListeners() {
  // التبويبات
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById(`tab-${btn.dataset.tab}`).classList.add("active");
    });
  });

  // الفلترة والبحث في المكتبة
  librarySearch.addEventListener("input", renderLibrary);
  librarySort.addEventListener("change", renderLibrary);
  document.querySelectorAll(".chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      document.querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      state.filter = chip.dataset.filter;
      renderLibrary();
    });
  });

  // استيراد ملفات محلية
  document.getElementById("localFileInput").addEventListener("change", (e) => {
    if (e.target.files.length) importLocalFiles(e.target.files);
  });

  // البحث والتحميل
  onlineSearchBtn.addEventListener("click", () => handleSearchOrUrl(onlineQueryInput.value));
  onlineQueryInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") handleSearchOrUrl(onlineQueryInput.value);
  });

  // إنشاء قائمة تشغيل
  document.getElementById("createPlaylistBtn").addEventListener("click", async () => {
    const nameInput = document.getElementById("newPlaylistName");
    const name = nameInput.value.trim();
    if (!name) return;
    const pl = { id: `pl_${Date.now()}`, name, trackIds: [] };
    await dbPut("playlists", pl);
    state.playlists.push(pl);
    nameInput.value = "";
    renderPlaylists();
  });

  // أزرار المشغل
  document.getElementById("miniPlayBtn").addEventListener("click", togglePlayPause);
  document.getElementById("playPauseBtn").addEventListener("click", togglePlayPause);
  document.getElementById("miniNextBtn").addEventListener("click", playNext);
  document.getElementById("nextBtn").addEventListener("click", playNext);
  document.getElementById("miniPrevBtn").addEventListener("click", playPrev);
  document.getElementById("prevBtn").addEventListener("click", playPrev);

  document.getElementById("openFullPlayerBtn").addEventListener("click", () => {
    document.getElementById("fullPlayerModal").classList.remove("hidden");
  });
  document.getElementById("closeFullPlayerBtn").addEventListener("click", () => {
    document.getElementById("fullPlayerModal").classList.add("hidden");
  });

  document.getElementById("shuffleBtn").addEventListener("click", (e) => {
    state.shuffle = !state.shuffle;
    e.target.classList.toggle("active", state.shuffle);
  });
  document.getElementById("repeatBtn").addEventListener("click", (e) => {
    state.repeat = !state.repeat;
    audio.loop = state.repeat;
    e.target.classList.toggle("active", state.repeat);
  });

  document.getElementById("volumeBar").addEventListener("input", (e) => {
    audio.volume = parseFloat(e.target.value);
  });
  document.getElementById("speedSelect").addEventListener("change", (e) => {
    audio.playbackRate = parseFloat(e.target.value);
  });
  document.getElementById("seekBar").addEventListener("input", (e) => {
    if (audio.duration) {
      audio.currentTime = (parseFloat(e.target.value) / 100) * audio.duration;
    }
  });
  document.getElementById("fullFavBtn").addEventListener("click", () => {
    if (state.currentTrackId) window.__toggleFav(state.currentTrackId);
  });
  document.getElementById("editCurrentMetaBtn").addEventListener("click", () => {
    if (state.currentTrackId) window.__openEditMeta(state.currentTrackId);
  });

  // نافذة تعديل البيانات
  document.getElementById("closeEditMetaBtn").addEventListener("click", () => {
    document.getElementById("editMetaModal").classList.add("hidden");
  });
  document.getElementById("editLyricsFileInput").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      document.getElementById("editLyricsText").value = reader.result;
    };
    reader.readAsText(file);
  });
  document.getElementById("saveMetaBtn").addEventListener("click", async () => {
    const track = state.tracks.find((t) => t.id === state.editingTrackId);
    if (!track) return;
    track.title = document.getElementById("editTitleInput").value.trim() || track.title;
    track.artist = document.getElementById("editArtistInput").value.trim();
    track.lyrics = document.getElementById("editLyricsText").value;

    const coverFile = document.getElementById("editCoverInput").files[0];
    if (coverFile) {
      track.cover = await new Promise((res) => {
        const r = new FileReader();
        r.onload = () => res(r.result);
        r.readAsDataURL(coverFile);
      });
    }
    await dbPut("tracks", track);
    document.getElementById("editMetaModal").classList.add("hidden");
    renderLibrary();
    if (track.id === state.currentTrackId) updatePlayerUI(track);
  });

  // تحديث شريط التقدم والكلمات
  audio.addEventListener("timeupdate", () => {
    if (!audio.duration) return;
    const pct = (audio.currentTime / audio.duration) * 100;
    document.getElementById("seekBar").value = pct;
    document.getElementById("miniProgressFill").style.width = `${pct}%`;
    document.getElementById("currentTimeLabel").textContent = formatTime(audio.currentTime);
    document.getElementById("durationLabel").textContent = formatTime(audio.duration);
    const track = state.tracks.find((t) => t.id === state.currentTrackId);
    if (track && track.lyrics) renderLyrics(track.lyrics, audio.currentTime);
  });
  audio.addEventListener("ended", () => {
    if (!state.repeat) playNext();
  });

  // استقبال الروابط والنصوص من Android Share Intent
  window.addEventListener("androidShareIntent", (e) => {
    const sharedText = e.detail && e.detail.text;
    if (!sharedText) return;
    document.querySelector('.tab-btn[data-tab="search"]').click();
    onlineQueryInput.value = sharedText;
    handleSearchOrUrl(sharedText);
  });
}

init();
