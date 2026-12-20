/* BaitLens background service worker — single network gateway for content
 * scripts and the popup. Eliminates page CSP/CORS issues, dedupes in-flight
 * requests, and caches community branding + backend responses (LRU, 2000 entries, 30 min).
 * Per-request user LLM keys are read from chrome.storage.local at call time,
 * attached to request bodies only, and never logged or cached in replies. */
"use strict";

const DEFAULT_API_URL = "http://localhost:8019";
// Public lookup APIs (factual endpoints only).
const COMMUNITY_BRANDING_API_URL = "https://sponsor.ajay.app/api/branding";
const COMMUNITY_THUMB_API_URL = "https://dearrow-thumb.ajay.app/api/v1/getThumbnail";
const DEFAULT_WEB_URL = "http://localhost:5173";
const CACHE_MAX = 2000;
const CACHE_TTL_MS = 30 * 60 * 1000;
const cache = new Map();    // key -> {ts, value}
const inflight = new Map(); // key -> Promise

const TOGGLE_KEYS = ["antiClickbaitEnabled", "replaceNonSubmittedThumbnails", "formatNonSubmittedTitles", "stickerEnabled"];

const VIDEO_ID_RE = /^[\w-]{6,20}$/;

function isSafeHttpUrl(raw) {
  try {
    const p = new URL(String(raw || "")).protocol;
    return p === "http:" || p === "https:";
  } catch {
    return false;
  }
}

async function getSettings() {
  // Run settingsVersion:2 migration ONCE when upgrading from v0/v1 (or when
  // apiUrl is still the legacy :8000 port). Never revert user-saved false toggles!
  const s = await chrome.storage.local.get({
    apiUrl: DEFAULT_API_URL, webUrl: DEFAULT_WEB_URL, llmConfig: null,
    settingsVersion: 0,
    antiClickbaitEnabled: true, replaceNonSubmittedThumbnails: true,
    formatNonSubmittedTitles: true, stickerEnabled: true,
  });
  const version = Number(s.settingsVersion || 0);
  const legacyPort = !s.apiUrl || s.apiUrl === "http://localhost:8000";
  if (version < 2 || legacyPort) {
    const upd = { settingsVersion: 2 };
    if (legacyPort) upd.apiUrl = DEFAULT_API_URL;
    if (version < 2) {
      for (const k of TOGGLE_KEYS) if (s[k] === false) upd[k] = true;
    }
    try {
      await chrome.storage.local.set(upd);
      Object.assign(s, upd);
    } catch (e) {
      console.error("[BaitLens]", "settings migration failed:", (e && e.message) || e);
    }
  }
  const apiUrl = String(s.apiUrl || DEFAULT_API_URL).replace(/\/+$/, "");
  const webUrl = String(s.webUrl || DEFAULT_WEB_URL).replace(/\/+$/, "");
  return {
    apiUrl: isSafeHttpUrl(apiUrl) ? apiUrl : DEFAULT_API_URL,
    webUrl: isSafeHttpUrl(webUrl) ? webUrl : DEFAULT_WEB_URL,
    llmConfig: s.llmConfig || null,
  };
}

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (Date.now() - hit.ts > CACHE_TTL_MS) { cache.delete(key); return undefined; }
  cache.delete(key); cache.set(key, hit); // LRU touch
  return hit.value;
}

function cacheSet(key, value) {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, { ts: Date.now(), value });
  while (cache.size > CACHE_MAX) {
    const oldest = cache.keys().next().value;
    cache.delete(oldest);
  }
}

function dedupe(key, fn) {
  const hit = cacheGet(key);
  if (hit !== undefined) return Promise.resolve(hit);
  if (inflight.has(key)) return inflight.get(key);
  const p = (async () => {
    try {
      const value = await fn();
      if (value !== undefined) cacheSet(key, value);
      return value;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, p);
  return p;
}

async function fetchTimeout(url, options, timeoutMs) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...(options || {}), signal: ctl.signal });
  } finally {
    clearTimeout(t);
  }
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function arrayBufferToBase64(buf) {
  // MV3 service workers lack the DOM file-reading API — chunked String.fromCharCode instead.
  const bytes = new Uint8Array(buf);
  let binary = "";
  const CHUNK = 8192;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

function bestBrandingSummary(videoId, entry) {
  if (!entry || typeof entry !== "object") return null;
  let title = null;
  const titles = Array.isArray(entry.titles) ? entry.titles : [];
  const usable = titles.filter((t) => t && typeof t.title === "string" && !t.original);
  usable.sort((a, b) => {
    if (!!b.locked !== !!a.locked) return b.locked ? 1 : -1;
    return (b.votes || 0) - (a.votes || 0);
  });
  if (usable.length) title = usable[0].title.replace(/^>\s?/, "").trim() || null;
  let thumbnailTimestamp = null;
  const thumbs = Array.isArray(entry.thumbnails) ? entry.thumbnails : [];
  const usableThumbs = thumbs.filter((t) => t && !t.original && t.timestamp !== undefined && t.timestamp !== null);
  if (usableThumbs.length) {
    usableThumbs.sort((a, b) => (b.votes || 0) - (a.votes || 0));
    thumbnailTimestamp = usableThumbs[0].timestamp;
  }
  return {
    videoId,
    title,
    thumbnailTimestamp,
    randomTime: typeof entry.randomTime === "number" ? entry.randomTime : null,
  };
}

async function fetchCommunityBranding(videoId) {
  return dedupe(`branding:${videoId}`, async () => {
    const prefix = (await sha256Hex(videoId)).slice(0, 4);
    const url = `${COMMUNITY_BRANDING_API_URL}/${prefix}?fetchAll=true`;
    let resp;
    try {
      resp = await fetchTimeout(url, {}, 5000);
    } catch (e) {
      console.warn(`[BaitLens] Community branding unavailable for ${videoId}: ${e && e.message ? e.message : e}`);
      return null;
    }
    if (!resp.ok) {
      console.warn(`[BaitLens] Community branding unavailable for ${videoId}: HTTP ${resp.status}`);
      return null;
    }
    const data = await resp.json();
    if (data && typeof data === "object") {
      for (const [vid, entry] of Object.entries(data)) {
        const summary = bestBrandingSummary(vid, entry);
        if (summary) cacheSet(`branding:${vid}`, summary);
      }
    }
    return bestBrandingSummary(videoId, data ? data[videoId] : null);
  });
}

async function fetchCleanThumbnail(videoId, time) {
  const key = `thumb:${videoId}:${time === undefined || time === null ? "" : time}`;
  return dedupe(key, async () => {
    let url = `${COMMUNITY_THUMB_API_URL}?videoID=${encodeURIComponent(videoId)}`;
    if (time !== undefined && time !== null && time !== "") url += `&time=${encodeURIComponent(time)}`;
    try {
      const resp = await fetchTimeout(url, { credentials: "omit" }, 6000);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const buf = await resp.arrayBuffer();
      if (!buf || buf.byteLength === 0) throw new Error("empty thumbnail response");
      const ct = (resp.headers.get("content-type") || "image/jpeg").split(";")[0].trim();
      const mime = ct.startsWith("image/") ? ct : "image/jpeg";
      return { ok: true, dataUrl: `data:${mime};base64,${arrayBufferToBase64(buf)}` };
    } catch (e) {
      // NO silent hq2.jpg fake replacement: report loudly, caller keeps original.
      const reason = e && e.message ? e.message : String(e);
      console.warn(`[BaitLens] Clean thumbnail unavailable for ${videoId}: ${reason}`);
      return { ok: false, error: `Clean thumbnail unavailable for ${videoId}: ${reason}` };
    }
  });
}

function llmConfigBody(llmConfig) {
  if (!llmConfig || typeof llmConfig !== "object") return null;
  const provider = llmConfig.provider || "auto";
  const apiKey = typeof llmConfig.api_key === "string" ? llmConfig.api_key.trim() : "";
  const model = typeof llmConfig.model === "string" ? llmConfig.model.trim() : "";
  const baseUrl = typeof llmConfig.base_url === "string" ? llmConfig.base_url.trim() : "";
  if (provider === "auto" && !apiKey && !model && !baseUrl) return null;
  const out = { provider, tier: llmConfig.tier === "paid" ? "paid" : "free" };
  if (apiKey) out.api_key = apiKey;
  if (model) out.model = model;
  if (baseUrl) out.base_url = baseUrl;
  return out;
}

function sanitizeSegments(raw) {
  if (!Array.isArray(raw) || !raw.length) return null;
  const out = [];
  for (const s of raw.slice(0, 4000)) {
    if (!s || typeof s.text !== "string" || !s.text.trim()) continue;
    const start = Number(s.start !== undefined ? s.start : s.start_sec) || 0;
    const duration = Number(s.duration) || 0;
    out.push({ text: s.text.slice(0, 2000), start, duration });
  }
  return out.length ? out : null;
}

async function postJson(path, body, timeoutMs) {
  const { apiUrl } = await getSettings();
  const resp = await fetchTimeout(`${apiUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }, timeoutMs || 30000);
  if (!resp.ok) {
    if (resp.status === 404) {
      throw new Error(`Backend 404 at ${apiUrl} — another app may be on this port. Check BaitLens API URL in popup settings (e.g. http://localhost:8019).`);
    }
    let detail = "";
    try {
      const bodyJson = await resp.json();
      detail = (bodyJson && bodyJson.detail) || "";
    } catch (e) {
      console.warn("[BaitLens]", `non-JSON error body from ${path}: ${(e && e.message) || e}`);
    }
    throw new Error(`Backend ${resp.status}${detail ? `: ${detail}` : ""}`);
  }
  return resp.json();
}

async function handleMessage(msg) {
  const type = msg && msg.type;
  switch (type) {
    case "FETCH_COMMUNITY_BRANDING": {
      const vid = String(msg.videoId || "");
      if (!VIDEO_ID_RE.test(vid)) return null;
      return await fetchCommunityBranding(vid);
    }
    case "FETCH_CLEAN_THUMBNAIL": {
      const vid = String(msg.videoId || "");
      if (!VIDEO_ID_RE.test(vid)) return { ok: false, error: "Invalid videoId" };
      return await fetchCleanThumbnail(vid, msg.time);
    }
    case "SCAN_FEED_BATCH": {
      const items = Array.isArray(msg.items) ? msg.items.slice(0, 25) : [];
      const key = `feed:${JSON.stringify(items)}`;
      return dedupe(key, () => postJson("/api/scan/feed", { items }, 15000));
    }
    case "SCAN_YOUTUBE": {
      const { llmConfig } = await getSettings();
      const body = { url: msg.url || "" };
      if (msg.title) body.title = msg.title;
      if (typeof msg.description === "string" && msg.description) body.description = msg.description.slice(0, 4000);
      if (typeof msg.video_duration_sec === "number" && msg.video_duration_sec > 0) body.video_duration_sec = msg.video_duration_sec;
      if (msg.force_whisper) body.force_whisper = true;
      const segs = sanitizeSegments(msg.transcript_segments);
      if (segs) body.transcript_segments = segs;
      const cfg = llmConfigBody(llmConfig);
      if (cfg) body.llm_config = cfg;
      return await postJson("/api/scan/youtube", body, msg.force_whisper ? 120000 : 90000);
    }
    case "ASK_YOUTUBE": {
      const { llmConfig } = await getSettings();
      const body = {
        url: msg.url || "", video_id: msg.videoId || "",
        question: String(msg.question || ""),
        history: Array.isArray(msg.history) ? msg.history.slice(-8) : [],
      };
      if (typeof msg.description === "string" && msg.description) body.description = msg.description.slice(0, 4000);
      const segs = sanitizeSegments(msg.transcript_segments);
      if (segs) body.transcript_segments = segs;
      const cfg = llmConfigBody(llmConfig);
      if (cfg) body.llm_config = cfg;
      return await postJson("/api/scan/youtube/ask", body, 90000);
    }
    case "TEST_BACKEND": {
      const { apiUrl } = await getSettings();
      const base = String(msg.apiUrl || apiUrl).replace(/\/+$/, "");
      if (!isSafeHttpUrl(base)) throw new Error("Backend URL must use http:// or https://");
      const resp = await fetchTimeout(`${base}/api/health`, {}, 6000);
      if (resp.status === 404) {
        throw new Error(`Backend 404 at ${base} — another app may be on this port. Check BaitLens API URL in popup settings (e.g. http://localhost:8019).`);
      }
      if (!resp.ok) throw new Error(`Backend ${resp.status}`);
      return await resp.json();
    }
    default:
      throw new Error(`Unknown message type: ${type}`);
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  handleMessage(msg).then(
    (data) => sendResponse({ ok: true, data }),
    (err) => {
      console.error("[BaitLens]", `background ${msg && msg.type} failed:`, String((err && err.message) || err));
      sendResponse({ ok: false, error: String((err && err.message) || err) });
    }
  );
  return true; // async reply
});

// Right-click context menu (unchanged behavior, webUrl from settings).
chrome.runtime.onInstalled.addListener(async () => {
  await getSettings();
  try {
    await chrome.contextMenus.removeAll();
  } catch (e) {
    console.warn("[BaitLens]", "contextMenus.removeAll failed:", (e && e.message) || e);
  }
  chrome.contextMenus.create({
    id: "baitlens-check",
    title: "Check with BaitLens",
    contexts: ["link", "page"],
    documentUrlPatterns: ["*://*.youtube.com/*"],
    targetUrlPatterns: ["*://youtube.com/*", "*://youtu.be/*", "*://*.youtube.com/*"],
  });
});

chrome.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId !== "baitlens-check") return;
  const target = info.linkUrl || info.pageUrl || "";
  if (!target || !isSafeHttpUrl(target)) return;
  const { webUrl } = await getSettings();
  await chrome.tabs.create({ url: `${webUrl}/?yt=${encodeURIComponent(target)}` });
});
