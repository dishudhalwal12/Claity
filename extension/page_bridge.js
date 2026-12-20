/* BaitLens page bridge — MAIN world on youtube.com pages.
 * Captures metadata + captions from the logged-in tab itself (zero server
 * IpBlocked): player response first, passively intercepted signed
 * /api/timedtext URLs (preserving pot/signature params) preferred.
 * Events: in  'baitlens-request-captions'  {detail:{requestId}}
 *         out 'baitlens-captions-response' {detail:{requestId, ok, videoId,
 *              segments, captionSource, videoTitle, author, description,
 *              videoDurationSec, lengthSeconds, chapters, reason}} */
"use strict";

(() => {
  if (window.__baitlensBridge) return;
  window.__baitlensBridge = true;

  const timedtextUrls = new Map(); // videoId -> latest signed timedtext URL

  function recordTimedtext(url) {
    try {
      const raw = url instanceof URL ? url.href : url;
      if (!raw || typeof raw !== "string") return;
      if (!raw.includes("/api/timedtext")) return;
      const u = new URL(raw, location.href);
      const v = u.searchParams.get("v");
      if (v) timedtextUrls.set(v, raw);
    } catch (e) { console.warn("[BaitLens] timedtext URL parse failed:", (e && e.message) || e); }
  }

  const origFetch = window.fetch;
  window.fetch = function (...args) {
    try {
      const arg0 = args[0];
      recordTimedtext(typeof arg0 === "string" ? arg0 : (arg0 instanceof URL ? arg0.href : arg0 && arg0.url));
    } catch (e) { console.warn("[BaitLens] fetch intercept failed:", (e && e.message) || e); }
    return origFetch.apply(this, args);
  };
  const origOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    try { recordTimedtext(url); } catch (e) { console.warn("[BaitLens] XHR intercept failed:", (e && e.message) || e); }
    return origOpen.apply(this, arguments);
  };

  function playerResponse() {
    try {
      const player = document.querySelector("#movie_player");
      const live = player && player.getPlayerResponse && player.getPlayerResponse();
      if (live && live.videoDetails) return live;
    } catch (e) { console.warn("[BaitLens] getPlayerResponse failed:", (e && e.message) || e); }
    return window.ytInitialPlayerResponse || {};
  }

  function extractMeta() {
    const pr = playerResponse();
    const vd = (pr && pr.videoDetails) || {};
    const description = String(vd.shortDescription || "").slice(0, 4000);
    const chapters = [];
    const re = /(?:^|\n)\s*(\d{1,2}):(\d{2})(?::(\d{2}))?\s*[-–—]\s*(.+)/g;
    let m;
    while ((m = re.exec(description)) && chapters.length < 30) {
      const sec = m[3] !== undefined
        ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3])
        : (+m[1]) * 60 + (+m[2]);
      chapters.push({ title: m[4].trim(), startSec: sec });
    }
    return {
      videoTitle: vd.title || "",
      author: vd.author || "",
      description,
      videoDurationSec: Number(vd.lengthSeconds) || null,
      lengthSeconds: Number(vd.lengthSeconds || 0),
      chapters,
    };
  }

  function captionTracks() {
    try {
      const pr = playerResponse();
      const tracks = pr && pr.captions && pr.captions.playerCaptionsTracklistRenderer
        && pr.captions.playerCaptionsTracklistRenderer.captionTracks;
      return Array.isArray(tracks) ? tracks : [];
    } catch (e) {
      return [];
    }
  }

  function pickTrack(tracks) {
    const en = tracks.filter((t) => String(t.languageCode || "").toLowerCase().startsWith("en"));
    const manualEn = en.find((t) => t.kind !== "asr");
    if (manualEn) return { track: manualEn, source: "player_track_en" };
    const autoEn = en.find((t) => t.kind === "asr");
    if (autoEn) return { track: autoEn, source: "player_track_en" };
    const hi = tracks.find((t) => String(t.languageCode || "").toLowerCase().startsWith("hi"));
    if (hi) return { track: hi, source: "player_track_translated" };
    return tracks[0] ? { track: tracks[0], source: "player_track_translated" } : null;
  }

  function withFmtJson3(url) {
    if (/[?&]fmt=/.test(url)) return url.replace(/([?&]fmt=)[^&]*/, "$1json3");
    return url + (url.includes("?") ? "&" : "?") + "fmt=json3";
  }

  async function fetchSegments(url) {
    const resp = await fetch(url, { credentials: "include" });
    if (!resp.ok) throw new Error(`caption_fetch_http_${resp.status}`);
    const text = await resp.text();
    if (!text.trim()) {
      console.warn("[BaitLens] caption_fetch_empty (HTTP 200 empty body — missing PO token?)");
      return { empty: true, segments: [] };
    }
    try {
      const data = JSON.parse(text);
      const segments = [];
      (data.events || []).forEach((ev) => {
        const t = ((ev.segs || []).map((s) => s.utf8 || "").join("")).replace(/\s+/g, " ").trim();
        if (t) segments.push({ text: t, start: (ev.tStartMs || 0) / 1000, duration: (ev.dDurationMs || 0) / 1000 });
      });
      return { segments };
    } catch (e) {
      // XML timedtext fallback: <track><text start="12.3" dur="4.1">...</text>
      try {
        const doc = new DOMParser().parseFromString(text, "text/xml");
        const nodes = doc.querySelectorAll("text");
        const segments = [];
        nodes.forEach((n) => {
          const t = (n.textContent || "").replace(/\s+/g, " ").trim();
          if (t) segments.push({ text: t, start: parseFloat(n.getAttribute("start") || "0") || 0, duration: parseFloat(n.getAttribute("dur") || "0") || 0 });
        });
        if (segments.length) return { segments };
      } catch (e2) {
        console.warn("[BaitLens] XML timedtext parse failed:", (e2 && e2.message) || e2);
      }
      return { empty: true, segments: [] };
    }
  }

  async function extractCaptions() {
    const m = String(location.href || "").match(/[?&]v=([\w-]{11})/) || String(location.href || "").match(/\/(?:shorts|live)\/([\w-]{11})/);
    const videoId = m ? m[1] : "";
    const meta = extractMeta();
    // 1) Intercepted signed timedtext URL for this video (best: PO token intact).
    const liveUrl = timedtextUrls.get(videoId);
    if (liveUrl) {
      try {
        const r = await fetchSegments(withFmtJson3(liveUrl));
        if (r.segments && r.segments.length) {
          console.log(`[BaitLens] captions source=intercepted_timedtext segments=${r.segments.length}`);
          return { ok: true, videoId, segments: r.segments, captionSource: "intercepted_timedtext", ...meta };
        }
        if (r.empty) {
          return { ok: false, reason: "empty_timedtext_response", videoId, captionSource: "intercepted_timedtext", ...meta };
        }
      } catch (e) {
        console.warn("[BaitLens] intercepted timedtext fetch failed, trying player tracks:", (e && e.message) || e);
      }
    }
    // 2) captionTracks from the player response (en preferred, tlang=en if needed).
    const tracks = captionTracks();
    const picked = tracks.length ? pickTrack(tracks) : null;
    if (!picked || !picked.track || !picked.track.baseUrl) {
      return { ok: false, reason: "no_caption_tracks_in_player", videoId, captionSource: "none", ...meta };
    }
    const track = picked.track;
    const lang = String(track.languageCode || "").toLowerCase();
    const needsTranslate = !lang.startsWith("en");
    const sep = track.baseUrl.includes("?") ? "&" : "?";
    const url = track.baseUrl + sep + (needsTranslate ? "tlang=en&" : "") + "fmt=json3";
    try {
      const r = await fetchSegments(url);
      if (r.empty || !r.segments.length) {
        return { ok: false, reason: "empty_timedtext_response", videoId, captionSource: picked.source, ...meta };
      }
      console.log(`[BaitLens] captions source=${picked.source} segments=${r.segments.length}`);
      return { ok: true, videoId, segments: r.segments, captionSource: picked.source, ...meta };
    } catch (e) {
      return { ok: false, reason: String((e && e.message) || e), videoId, captionSource: picked.source, ...meta };
    }
  }

  window.addEventListener("baitlens-request-captions", async (e) => {
    const requestId = e.detail && e.detail.requestId;
    let result;
    try {
      result = await extractCaptions();
    } catch (err) {
      result = { ok: false, reason: String((err && err.message) || err) };
    }
    window.dispatchEvent(new CustomEvent("baitlens-captions-response", {
      detail: { requestId, ...result },
    }));
  });
})();
