/* BaitLens content-script coordinator + browser-captions bridge client.
 * - Publishes shared settings state (existing behavior).
 * - Browser captions: asks page_bridge.js (MAIN world) for the YouTube tab's
 *   own caption tracks via CustomEvents, caches per videoId, and exposes
 *   window.BaitLensExt.requestCaptions(videoId) for player_sticker.js plus a
 *   chrome.runtime message handler (BAITLENS_GET_CAPTIONS) for the popup.
 *   This makes server-side IpBlocked impossible from Chrome: captions come
 *   from the logged-in tab's player response + timedtext fetch. */
"use strict";

(() => {
  const DEFAULTS = { antiClickbaitEnabled: true, stickerEnabled: true };
  window.BaitLensExt = window.BaitLensExt || { version: "2.0.0" };

  function publish(settings) {
    window.BaitLensExt.settings = settings;
    document.dispatchEvent(new CustomEvent("bl-settings", { detail: settings }));
  }

  chrome.storage.local.get(DEFAULTS, (s) => {
    publish({
      antiClickbaitEnabled: s.antiClickbaitEnabled !== false,
      stickerEnabled: s.stickerEnabled !== false,
    });
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (!changes.antiClickbaitEnabled && !changes.stickerEnabled) return;
    chrome.storage.local.get(DEFAULTS, (s) => {
      publish({
        antiClickbaitEnabled: s.antiClickbaitEnabled !== false,
        stickerEnabled: s.stickerEnabled !== false,
      });
    });
  });

  // ---------- browser captions bridge client ----------
  const captionCache = new Map(); // videoId -> response detail (with ts)
  const pending = new Map();      // requestId -> {resolve, timer}
  let reqCounter = 0;

  function currentVideoId() {
    const m = String(location.href || "").match(/[?&]v=([\w-]{11})/);
    return m ? m[1] : null;
  }

  window.addEventListener("baitlens-captions-response", (e) => {
    const detail = (e && e.detail) || {};
    const pend = detail.requestId ? pending.get(detail.requestId) : null;
    if (pend) {
      clearTimeout(pend.timer);
      pending.delete(detail.requestId);
      pend.resolve(detail);
    }
    if (detail.videoId) {
      captionCache.set(detail.videoId, { ...detail, _ts: Date.now() });
    }
  });

  async function requestCaptions(videoId, timeoutMs) {
    const vid = videoId || currentVideoId();
    if (!vid) return { ok: false, reason: "not_on_watch_page" };
    const cached = captionCache.get(vid);
    if (cached && cached.ok && Date.now() - cached._ts < 10 * 60 * 1000) return cached;
    const requestId = `bl-cap-${Date.now()}-${++reqCounter}`;
    const promise = new Promise((resolve) => {
      const timer = setTimeout(() => {
        pending.delete(requestId);
        resolve({ ok: false, reason: "caption_bridge_timeout", videoId: vid });
      }, timeoutMs || 8000);
      pending.set(requestId, { resolve, timer });
    });
    window.dispatchEvent(new CustomEvent("baitlens-request-captions", { detail: { requestId } }));
    return promise;
  }

  window.BaitLensExt.requestCaptions = requestCaptions;
  window.BaitLensExt.captionsCache = captionCache;

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || msg.type !== "BAITLENS_GET_CAPTIONS") return false;
    requestCaptions(msg.videoId || undefined, 8000).then(
      (detail) => {
        const { _ts, requestId, ...rest } = detail || {};
        void _ts; void requestId;
        sendResponse(rest);
      },
      (err) => sendResponse({ ok: false, reason: String((err && err.message) || err) })
    );
    return true;
  });
})();
