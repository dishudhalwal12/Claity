/* BaitLens anti-clickbait replacer — two-stage community pattern:
 * Stage A: live 2026 YouTube DOM discovery (modern lockup + legacy cards,
 *          tightest-container dedup so parents/children aren't double-counted).
 * Stage B: thumbnails — community frame first; otherwise (explicit,
 *          configurable) YouTube's own unedited seeded frame hq1|hq2|hq3.jpg.
 *          Every swap is load-gated, originals hide via opacity:0 only.
 * Stage C: titles — community title > backend clean_title > default formatter
 *          default formatter (emoji strip, punctuation collapse, ALL-CAPS
 *          normalization preserving acronyms, Title Case).
 * Stage D: 22px top-left verdict badge on every modified card; click toggles
 *          Clean <-> Original without navigating. All untrusted text is
 *          written via textContent only. Sources are logged by label. */
"use strict";

(() => {
  const CARD_SELECTORS = [
    "ytd-rich-item-renderer", "ytd-rich-grid-media", "yt-lockup-view-model",
    "ytd-video-renderer", "ytd-compact-video-renderer", "ytd-grid-video-renderer",
    "ytd-rich-slim-media", "ytd-playlist-panel-video-renderer",
  ].join(", ");
  const THUMB_CONTAINER_SELECTORS = [
    "yt-thumbnail-view-model", "ytd-thumbnail", "ytd-playlist-thumbnail",
    "a.yt-lockup-view-model__content-image", "a#thumbnail",
  ];
  const THUMB_IMG_SELECTORS = [
    "img.ytCoreImageHost",
    "yt-thumbnail-view-model img:not(.ytThumbnailViewModelBlurredImage)",
    "ytd-thumbnail img",
    "a#thumbnail img",
    "yt-thumbnail-view-model img",
  ];
  const TITLE_SELECTORS = [
    "h3.yt-lockup-metadata-view-model__heading-reset a span",
    ".yt-lockup-metadata-view-model__title span",
    "a.yt-lockup-metadata-view-model__title",
    "#video-title",
    "a#video-title-link",
    "h3 a[href*=\"/watch\"]",
    "h3 a span",
  ];
  const WATCH_TITLE_SELECTORS = [
    "ytd-watch-metadata h1 yt-formatted-string",
    "#title h1 yt-formatted-string",
    "#title h1",
  ];
  const ACRONYMS = new Set([
    "AI", "US", "UK", "RBI", "ISRO", "NASA", "API", "PC", "TV", "PM", "CM",
    "MP", "MLA", "BBC", "NDTV", "CPU", "GPU", "LLM", "SQL", "HTML", "CSS",
  ]);

  let settings = {
    antiClickbaitEnabled: true,
    replaceNonSubmittedThumbnails: true,
    formatNonSubmittedTitles: true,
  };
  const cardState = new WeakMap();
  const watchState = { videoId: null, el: null, origTitle: null };
  const pending = new Map();
  let batchTimer = null;
  let scanTimer = null;
  let flushing = false;

  function send(msg) {
    return chrome.runtime.sendMessage(msg).catch((e) => {
      console.error("[BaitLens]", `sendMessage ${msg && msg.type} failed:`, (e && e.message) || e);
      return { ok: false, error: String((e && e.message) || e) };
    });
  }

  function extractVideoIdFromHref(href) {
    if (!href) return null;
    const m = String(href).match(/[?&]v=([\w-]{11})/)
      || String(href).match(/\/(?:shorts|live|embed)\/([\w-]{11})/);
    return m ? m[1] : null;
  }

  function cardVideoId(card) {
    const links = card.querySelectorAll('a[href*="/watch?v="], a[href*="/shorts/"], a[href*="/live/"]');
    for (const a of links) {
      const id = extractVideoIdFromHref(a.getAttribute("href") || "");
      if (id) return id;
    }
    return null;
  }

  function findTitleEl(card) {
    for (const sel of TITLE_SELECTORS) {
      const el = card.querySelector(sel);
      if (el && el.textContent && el.textContent.trim()) return el;
    }
    return null;
  }

  function findThumbImg(card) {
    for (const sel of THUMB_IMG_SELECTORS) {
      const el = card.querySelector(sel);
      if (el && el.tagName === "IMG") return el;
    }
    const host = card.querySelector(THUMB_CONTAINER_SELECTORS.join(", "));
    return host ? host.querySelector("img") : null;
  }

  function findThumbContainer(origImg, card) {
    // Walk up to the first ancestor (preferring a real thumbnail container)
    // whose box is actually sized >=80x45. NEVER returns a 0px/inline box:
    // forcing overflow/absolute children into those collapses to black.
    if (!origImg) return null;
    const containerSel = THUMB_CONTAINER_SELECTORS.join(", ");
    let el = origImg.parentElement;
    let firstSized = null;
    while (el && el !== card) {
      const r = el.getBoundingClientRect();
      if (r.width >= 80 && r.height >= 45) {
        if (el.matches(containerSel)) return el;
        if (!firstSized) firstSized = el;
      }
      el = el.parentElement;
    }
    return firstSized;
  }

  function isShortsCard(card, origImg) {
    if (card.closest("ytm-shorts-lockup-view-model, ytd-reel-item-renderer")) return true;
    if (card.querySelector('a[href*="/shorts/"]')) return true;
    if (origImg) {
      const r = origImg.getBoundingClientRect();
      if (r.height > r.width && r.width > 0) return true;
    }
    return false;
  }

  function tightestCards() {
    const all = Array.from(document.querySelectorAll(CARD_SELECTORS));
    const qualified = all.filter((el) => cardVideoId(el) && (findTitleEl(el) || findThumbImg(el)));
    // Dedup rule: drop any element that contains a qualified descendant
    // (e.g. ytd-rich-item-renderer wrapping yt-lockup-view-model).
    return qualified.filter((el) => !qualified.some((other) => other !== el && el.contains(other)));
  }

  function seededFrame(videoId) {
    let h = 5381;
    for (let i = 0; i < videoId.length; i++) h = ((h << 5) + h + videoId.charCodeAt(i)) >>> 0;
    const n = 1 + (h % 3);
    return { url: `https://i.ytimg.com/vi/${videoId}/hq${n}.jpg`, label: `youtube_frame_hq${n}` };
  }

  function formatTitleDefault(title) {
    let t = String(title || "").replace(/\s+/g, " ").trim();
    if (!t) return t;
    // Strip pictographic emojis/symbols.
    t = t.replace(/[\u{1F000}-\u{1FAFF}\u2600-\u27BF\u2300-\u23FF\uFE0F]/gu, "").replace(/\s+/g, " ").trim();
    // Collapse excessive punctuation; drop trailing bait ellipsis hooks.
    t = t.replace(/([!?])\1{1,}/g, "$1").replace(/[!?]{2,}/g, "!");
    t = t.replace(/[\s.]*…\s*$/, "").replace(/(\.\s*){2,}$/, "").trim();
    // Normalize ALL-CAPS shouting tokens (preserve legitimate acronyms).
    t = t.split(" ").map((w) => {
      const m = w.match(/^([^A-Za-z0-9\u00C0-\u024F]*)([A-Za-z0-9\u00C0-\u024F'’\-]+)([^A-Za-z0-9\u00C0-\u024F]*)$/);
      if (!m) return w;
      const core = m[2];
      const upper = core.toUpperCase();
      if (core.length > 1 && core === upper && /[A-Z]/.test(core) && !ACRONYMS.has(upper)) {
        return m[1] + core.charAt(0).toUpperCase() + core.slice(1).toLowerCase() + m[3];
      }
      return w;
    }).join(" ");
    // Title Case: capitalize each word's first letter (mixed-case words keep rest).
    t = t.split(" ").map((w) => {
      const m = w.match(/^([^A-Za-z0-9\u00C0-\u024F]*)([a-z\u00E0-\u024F])(.*)$/);
      return m ? m[1] + m[2].toUpperCase() + m[3] : w;
    }).join(" ");
    return t.replace(/\s+/g, " ").trim();
  }

  function verdictKind(verdict) {
    if (verdict === "Clickbait") return "clickbait";
    if (verdict === "Legitimate") return "legitimate";
    return "borderline";
  }

  function restoreCard(card) {
    const st = cardState.get(card);
    if (!st) return;
    if (st.origImg) { st.origImg.classList.remove("bl-orig-hidden"); st.origImg.style.opacity = ""; }
    if (st.cleanImg) st.cleanImg.remove();
    if (st.titleEl && st.origTitle !== null) {
      st.titleEl.textContent = st.origTitle;
      if (st.titleEl.dataset) delete st.titleEl.dataset.blOrigTitle;
    }
    if (st.toggle) st.toggle.remove();
    cardState.delete(card);
    delete card.dataset.blVideoId;
  }

  function restoreAll() {
    document.querySelectorAll(CARD_SELECTORS).forEach((c) => restoreCard(c));
    if (watchState.el && watchState.origTitle !== null) watchState.el.textContent = watchState.origTitle;
    watchState.videoId = null; watchState.el = null; watchState.origTitle = null;
  }

  function applyCard(card, videoId, feedItem, branding) {
    const titleEl = findTitleEl(card);
    const origImg = findThumbImg(card);
    if (!titleEl && !origImg) return;
    const prev = cardState.get(card);
    if (prev && prev.videoId === videoId) return;
    if (prev) restoreCard(card);

    // ---- Title (Stage C) ----
    const origTitle = titleEl ? (titleEl.dataset.blOrigTitle || titleEl.textContent) : null;
    if (titleEl && origTitle !== null) titleEl.dataset.blOrigTitle = origTitle;
    let cleanTitle = null;
    let titleSource = null;
    if (branding && branding.title) { cleanTitle = branding.title; titleSource = "Community"; }
    else if (feedItem && feedItem.clean_title) { cleanTitle = feedItem.clean_title; titleSource = "BaitLens"; }
    else if (origTitle && settings.formatNonSubmittedTitles) {
      const formatted = formatTitleDefault(origTitle);
      if (formatted && formatted !== origTitle) { cleanTitle = formatted; titleSource = "Clean Frame"; }
    }
    let titleReplaced = false;
    if (titleEl && cleanTitle && cleanTitle !== origTitle) {
      titleEl.textContent = cleanTitle;
      titleEl.title = cleanTitle;
      titleReplaced = true;
    } else if (titleEl && origTitle && !cleanTitle) {
      console.warn(`[BaitLens] card ${videoId} title not replaced: no community title, no backend clean_title, formatter ${settings.formatNonSubmittedTitles ? "produced no change" : "disabled"} (original kept)`);
    }

    // ---- Thumbnail (Stage B) ----
    const st = {
      videoId, origImg: origImg || null, cleanImg: null, titleEl, origTitle,
      cleanTitle: cleanTitle || origTitle, toggle: null, showingOriginal: false,
      thumbReplaced: false, titleReplaced, titleSource: titleSource || null,
      thumbSource: null, sourceLabel: titleSource || "Clean Frame",
    };
    cardState.set(card, st);

    let thumbBox = null;
    const attachToggle = () => {
      if (st.toggle || !document.contains(card) || cardState.get(card) !== st) return;
      const toggle = document.createElement("button");
      toggle.className = "bl-orig-toggle";
      toggle.type = "button";
      toggle.dataset.kind = feedItem ? verdictKind(feedItem.verdict) : "offline";
      toggle.dataset.original = "false";
      const dot = document.createElement("span");
      dot.className = "bl-orig-dot";
      toggle.appendChild(dot);
      toggle.setAttribute("aria-label", "Toggle original title and thumbnail");
      st.toggle = toggle;
      updateToggleMeta(st, feedItem);
      toggle.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        const cur = cardState.get(card);
        if (!cur) return;
        cur.showingOriginal = !cur.showingOriginal;
        if (cur.origImg) {
          if (cur.showingOriginal) { cur.origImg.classList.remove("bl-orig-hidden"); cur.origImg.style.opacity = ""; }
          else if (cur.thumbReplaced) { cur.origImg.classList.add("bl-orig-hidden"); cur.origImg.style.opacity = "0"; }
        }
        if (cur.cleanImg) cur.cleanImg.style.visibility = cur.showingOriginal ? "hidden" : "";
        if (cur.titleEl && cur.origTitle !== null) {
          cur.titleEl.textContent = cur.showingOriginal ? cur.origTitle : (cur.cleanTitle || cur.origTitle);
          cur.titleEl.title = cur.showingOriginal ? cur.origTitle : (cur.cleanTitle || cur.origTitle);
        }
        cur.toggle.dataset.original = cur.showingOriginal ? "true" : "false";
        updateToggleMeta(cur, feedItem);
      });
      // Never append children to a void <img> element.
      const badgeHost = thumbBox || card;
      if (badgeHost && getComputedStyle(badgeHost).position === "static") {
        badgeHost.style.setProperty("position", "relative", "important");
      }
      if (badgeHost) badgeHost.appendChild(toggle);
    };
    if (origImg && isShortsCard(card, origImg)) {
      console.warn(`[BaitLens] thumb_skipped ${videoId} reason=shorts_card (portrait Shorts left intact)`);
    } else if (origImg) {
      // Mount into the OUTER SIZED thumbnail box (never a 0px/inline node).
      thumbBox = findThumbContainer(origImg, card);
      if (!thumbBox) {
        console.warn(`[BaitLens] thumb_skipped ${videoId} reason=no_sized_container (original kept)`);
      }
      if (thumbBox) {
        thumbBox.style.setProperty("position", "relative", "important");
        thumbBox.style.setProperty("overflow", "hidden", "important");
      }
      if (thumbBox) {
      const cleanImg = document.createElement("img");
      cleanImg.className = "bl-clean-thumb";
      cleanImg.alt = "";
      cleanImg.style.visibility = "hidden";
      let triedHqDefault = false;
      const reveal = (label) => {
        if (!document.contains(card) || card.dataset.blVideoId !== videoId) return;
        if (cardState.get(card) !== st) return;
        // Grey-placeholder guard: YouTube serves a 120x90 grey box when a
        // specific hq frame doesn't exist — never show that as "clean".
        if (cleanImg.naturalWidth > 0 && cleanImg.naturalWidth <= 120
            && String(label).startsWith("youtube_frame") && label !== "youtube_frame_hqdefault") {
          if (!triedHqDefault) {
            triedHqDefault = true;
            console.warn(`[BaitLens] thumb ${videoId}: ${label} is a ${cleanImg.naturalWidth}px grey placeholder — trying hqdefault.jpg`);
            cleanImg.dataset.blSource = "youtube_frame_hqdefault";
            cleanImg.crossOrigin = "anonymous";
            cleanImg.src = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
            return;
          }
          console.warn(`[BaitLens] thumb_skipped ${videoId} reason=grey_placeholder_${cleanImg.naturalWidth}px (original kept)`);
          cleanImg.remove();
          return;
        }
        // Render-before-hide invariant: only hide the original after the
        // clean frame is decoded, real-sized, and actually laid out >=80x45.
        const boxRect = thumbBox ? thumbBox.getBoundingClientRect() : { width: 0, height: 0 };
        const cr = cleanImg.getBoundingClientRect();
        if (!(cleanImg.naturalWidth > 120 && cleanImg.naturalHeight > 60) || cr.width < 80 || cr.height < 45) {
          console.warn(`[BaitLens] thumb_aborted ${videoId} reason=collapsed_container (clean ${Math.round(cr.width)}x${Math.round(cr.height)}, natural ${cleanImg.naturalWidth}x${cleanImg.naturalHeight}; original kept)`);
          cleanImg.remove();
          return;
        }
        if (/youtube_frame_hq[123]$/.test(String(label)) && cleanImg.naturalWidth / Math.max(1, cleanImg.naturalHeight) < 1.5 && boxRect.width > boxRect.height) {
          cleanImg.classList.add("bl-frame-crop");
        }
        cleanImg.style.setProperty("display", "block", "important");
        cleanImg.style.setProperty("opacity", "1", "important");
        cleanImg.style.setProperty("visibility", "visible", "important");
        cleanImg.style.visibility = "";
        cleanImg.style.zIndex = "10";
        cleanImg.style.opacity = "1";
        origImg.classList.add("bl-orig-hidden");
        origImg.style.opacity = "0";
        st.cleanImg = cleanImg;
        st.thumbReplaced = true;
        st.thumbSource = label === "community_frame" ? "Community" : "Clean Frame";
        st.sourceLabel = [st.titleSource, st.thumbSource].filter((x, i, a) => x && a.indexOf(x) === i).join(" + ") || "Clean Frame";
        const via = label === "community_frame" ? "community" : (label.replace("youtube_frame_", "") || "hq2");
        console.log(`[BaitLens] thumb_applied ${videoId} src=${via} w=${cleanImg.naturalWidth}`);
        attachToggle();
        updateToggleMeta(st, feedItem);
      };
      cleanImg.onload = () => reveal(cleanImg.dataset.blSource || "youtube_frame_hq2");
      cleanImg.onerror = () => {
        console.warn(`[BaitLens] thumb_error ${videoId} src=${cleanImg.src}`);
        origImg.classList.remove("bl-orig-hidden");
        cleanImg.remove();
      };
      const communityTime = branding && branding.thumbnailTimestamp !== undefined && branding.thumbnailTimestamp !== null
        ? branding.thumbnailTimestamp
        : (branding && typeof branding.randomTime === "number" ? branding.randomTime : null);
      const useSeededFrame = () => {
        if (!settings.replaceNonSubmittedThumbnails) {
          console.warn(`[BaitLens] thumb_skipped ${videoId} reason=frame_replacement_disabled (original kept)`);
          return;
        }
        const frame = seededFrame(videoId);
        cleanImg.dataset.blSource = frame.label; // crop class applied at reveal iff 4:3 on a 16:9 box
        cleanImg.crossOrigin = "anonymous"; // i.ytimg.com serves ACAO:* — keeps canvas/decode clean
        if (thumbBox && !thumbBox.contains(cleanImg)) thumbBox.appendChild(cleanImg);
        cleanImg.src = frame.url;
      };
      if (communityTime !== null) {
        cleanImg.dataset.blSource = "community_frame";
        if (thumbBox && !thumbBox.contains(cleanImg)) thumbBox.appendChild(cleanImg);
        send({ type: "FETCH_CLEAN_THUMBNAIL", videoId, time: communityTime }).then((resp) => {
          const data = resp && resp.data;
          if (resp && resp.ok && data && data.ok && data.dataUrl) {
            cleanImg.src = data.dataUrl;
          } else {
            console.warn(`[BaitLens] Clean thumbnail unavailable for ${videoId}: ${((data && data.error) || (resp && resp.error) || "request failed")} — trying seeded YouTube frame`);
            useSeededFrame();
          }
        });
      } else {
        useSeededFrame();
      }
      }
    }

    // ---- Corner toggle badge (Stage D) only when title or thumb changed ----
    if (titleReplaced || st.thumbReplaced) attachToggle();
    card.dataset.blVideoId = videoId;
  }

  function updateToggleMeta(st, feedItem) {
    if (!st.toggle) return;
    const src = st.sourceLabel || "Clean Frame";
    if (st.showingOriginal) {
      st.toggle.title = "Original — click for cleaned";
      return;
    }
    if (feedItem && typeof feedItem.risk_score === "number") {
      st.toggle.title = `BaitLens: ${feedItem.risk_score}% (${feedItem.verdict || ""}) · Source: ${src} · Click to show original`;
    } else {
      st.toggle.title = `BaitLens: offline · Source: ${src} · Click to show original`;
    }
  }

  async function flushBatch() {
    if (flushing || pending.size === 0) return;
    flushing = true;
    const batch = Array.from(pending.entries());
    pending.clear();
    try {
      const items = batch.map(([videoId, info]) => ({ video_id: videoId, title: info.title }));
      let feedItems = {};
      for (let i = 0; i < items.length; i += 25) {
        const chunk = items.slice(i, i + 25);
        const resp = await send({ type: "SCAN_FEED_BATCH", items: chunk });
        const data = resp && resp.data;
        if (resp && resp.ok && data && data.items) Object.assign(feedItems, data.items);
        else console.error("[BaitLens]", "SCAN_FEED_BATCH failed:", (resp && resp.error) || "no response");
      }
      await Promise.all(batch.map(async ([videoId, info]) => {
        const bResp = await send({ type: "FETCH_COMMUNITY_BRANDING", videoId });
        const branding = bResp && bResp.ok ? bResp.data : null;
        info.elements.forEach((card) => {
          if (document.contains(card) && cardVideoId(card) === videoId) {
            applyCard(card, videoId, feedItems[videoId] || null, branding);
          }
        });
      }));
    } finally {
      flushing = false;
      if (pending.size) scheduleBatch();
    }
  }

  function scheduleBatch() {
    if (batchTimer) clearTimeout(batchTimer);
    batchTimer = setTimeout(() => { void flushBatch(); }, 150);
  }

  function queueCard(card, videoId) {
    const existing = pending.get(videoId);
    if (existing && existing.elements.has(card)) return;
    const titleEl = findTitleEl(card);
    const title = titleEl ? titleEl.textContent.trim() : "";
    if (!pending.has(videoId)) pending.set(videoId, { title, elements: new Set() });
    pending.get(videoId).elements.add(card);
    if (title && !pending.get(videoId).title) pending.get(videoId).title = title;
    card.dataset.blVideoId = videoId;
    scheduleBatch();
  }

  function processWatchTitle() {
    if (!settings.antiClickbaitEnabled) return;
    const m = location.href.match(/[?&]v=([\w-]{11})/);
    if (!m) return;
    const videoId = m[1];
    let el = null;
    for (const sel of WATCH_TITLE_SELECTORS) {
      el = document.querySelector(sel);
      if (el) break;
    }
    if (!el) return;
    if (watchState.videoId !== videoId) {
      watchState.videoId = videoId;
      watchState.el = el;
      watchState.origTitle = el.textContent;
      const orig = el.textContent;
      send({ type: "FETCH_COMMUNITY_BRANDING", videoId }).then((resp) => {
        if (!settings.antiClickbaitEnabled || watchState.videoId !== videoId) return;
        const branding = resp && resp.ok ? resp.data : null;
        let clean = branding && branding.title;
        if (!clean && settings.formatNonSubmittedTitles) clean = formatTitleDefault(orig || "");
        if (clean && clean !== orig) {
          el.textContent = clean;
          el.title = clean;
          console.log(`[BaitLens] watch title ${videoId}: ${branding && branding.title ? "community_title" : "formatter"}`);
        } else if (orig) {
          console.warn(`[BaitLens] watch title for ${videoId} not replaced: no community title and formatter made no change (original kept)`);
        }
      });
    }
  }

  function scan() {
    if (!settings.antiClickbaitEnabled) return;
    ensureWatchPills();
    tightestCards().forEach((card) => {
      const videoId = cardVideoId(card);
      if (!videoId) return;
      const st = cardState.get(card);
      if (st && st.videoId === videoId) return;
      if (card.dataset.blVideoId && card.dataset.blVideoId !== videoId) restoreCard(card);
      const pq = pending.get(videoId);
      if (pq && pq.elements.has(card)) return;
      queueCard(card, videoId);
    });
    processWatchTitle();
  }

  function scheduleScan() {
    if (scanTimer) return;
    scanTimer = setTimeout(() => { scanTimer = null; scan(); }, 60);
  }

  function zapSvg() {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "currentColor");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "M13 2 4.5 13.5H11L9.5 22 19 9.5h-6.5L13 2z");
    svg.appendChild(path);
    return svg;
  }

  function ensureWatchPills() {
    const host = document.querySelector("#actions #top-level-buttons-computed")
      || document.querySelector("#top-level-buttons-computed")
      || document.querySelector("#actions");
    if (!host) return;
    if (!host.querySelector(".bl-watch-open")) {
      const open = document.createElement("button");
      open.className = "bl-watch-pill bl-watch-open";
      open.type = "button";
      open.appendChild(zapSvg());
      const label = document.createElement("span");
      label.textContent = "Open in BaitLens";
      open.appendChild(label);
      open.addEventListener("click", (e) => {
        e.preventDefault(); e.stopPropagation();
        chrome.storage.local.get({ webUrl: "https://baitlens-rose.vercel.app" }, (s) => {
          const webUrl = String(s.webUrl || "https://baitlens-rose.vercel.app").replace(/\/+$/, "");
          if (/^https?:\/\//i.test(webUrl)) {
            window.open(`${webUrl}/?yt=${encodeURIComponent(location.href)}`, "_blank", "noopener,noreferrer");
          }
        });
      });
      host.appendChild(open);
    }
    if (!host.querySelector(".bl-watch-toggle")) {
      const tgl = document.createElement("button");
      tgl.className = "bl-watch-pill bl-watch-toggle";
      tgl.type = "button";
      const label = document.createElement("span");
      label.textContent = "Anti-Clickbait";
      tgl.appendChild(label);
      const sync = () => {
        const want = settings.antiClickbaitEnabled ? "true" : "false";
        if (tgl.dataset.on !== want) {
          tgl.dataset.on = want;
          label.textContent = settings.antiClickbaitEnabled ? "Anti-Clickbait ON" : "Anti-Clickbait OFF";
        }
      };
      sync();
      tgl.addEventListener("click", (e) => {
        e.preventDefault(); e.stopPropagation();
        const next = !settings.antiClickbaitEnabled;
        console.log(`[BaitLens] anti-clickbait toggled ${next ? "ON" : "OFF"} via watch pill (per-card thumb_applied/thumb_skipped lines follow on scan)`);
        chrome.storage.local.set({ antiClickbaitEnabled: next });
      });
      tgl._blSync = sync;
      host.appendChild(tgl);
    } else {
      const tgl = host.querySelector(".bl-watch-toggle");
      if (tgl && tgl._blSync) tgl._blSync();
    }
  }

  function applySettings(next, { rescan = true } = {}) {
    const wasEnabled = settings.antiClickbaitEnabled;
    settings = { ...settings, ...next };
    if (!settings.antiClickbaitEnabled) {
      restoreAll();
    } else if (rescan) {
      if (!wasEnabled) { /* enabling: fresh scan below */ }
      else restoreAll(); // settings changed: re-apply cleanly under new flags
      scan();
    }
    const tgl = document.querySelector(".bl-watch-toggle");
    if (tgl && tgl._blSync) tgl._blSync();
  }

  chrome.storage.local.get({
    antiClickbaitEnabled: true,
    replaceNonSubmittedThumbnails: true,
    formatNonSubmittedTitles: true,
  }, (s) => {
    settings = {
      antiClickbaitEnabled: s.antiClickbaitEnabled !== false,
      replaceNonSubmittedThumbnails: s.replaceNonSubmittedThumbnails !== false,
      formatNonSubmittedTitles: s.formatNonSubmittedTitles !== false,
    };
    if (settings.antiClickbaitEnabled) scan();
    ensureWatchPills();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    const next = {};
    if (changes.antiClickbaitEnabled) next.antiClickbaitEnabled = changes.antiClickbaitEnabled.newValue !== false;
    if (changes.replaceNonSubmittedThumbnails) next.replaceNonSubmittedThumbnails = changes.replaceNonSubmittedThumbnails.newValue !== false;
    if (changes.formatNonSubmittedTitles) next.formatNonSubmittedTitles = changes.formatNonSubmittedTitles.newValue !== false;
    if (Object.keys(next).length) applySettings(next);
  });

  document.addEventListener("yt-navigate-finish", () => {
    ensureWatchPills();
    scheduleScan();
    setTimeout(scheduleScan, 300);
    setTimeout(scheduleScan, 1200);
  });
  document.addEventListener("yt-page-data-updated", () => {
    scheduleScan();
    setTimeout(scheduleScan, 300);
  });

  const mo = new MutationObserver(() => { scheduleScan(); });
  mo.observe(document.body, { childList: true, subtree: true });

  scan();
  ensureWatchPills();
})();
