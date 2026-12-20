/* BaitLens fullscreen-safe floating Q&A sticker + drawer.
 * Mounted as a direct child of #movie_player (which becomes the fullscreen
 * element), NEVER document.body. Capture-phase event isolation keeps YouTube
 * keyboard shortcuts (Space/K/F/M/...) from firing while typing in the drawer.
 * All remote text is written with textContent only; SVG via createElementNS. */
"use strict";

(() => {
  let stickerEnabled = true;
  let root = null;
  let stickerBtn = null;
  let scorePill = null;
  let drawer = null;
  let verdictBody = null;
  let askBody = null;
  let askRow = null;
  let chatList = null;
  let askInput = null;
  let activeTab = "verdict";
  let currentVideoId = null;
  const verdictCache = new Map(); // videoId -> scan result
  const chatByVideo = new Map();  // videoId -> [{role, content}]
  let antiEnabled = true;

  function send(msg) {
    return chrome.runtime.sendMessage(msg).catch((e) => {
      console.error("[BaitLens]", `sendMessage ${msg && msg.type} failed:`, (e && e.message) || e);
      return { ok: false, error: String((e && e.message) || e) };
    });
  }

  function videoIdFromUrl(url) {
    const m = String(url || "").match(/[?&]v=([\w-]{11})/) || String(url || "").match(/\/(?:shorts|live)\/([\w-]{11})/);
    return m ? m[1] : null;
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

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }

  function seekTo(sec) {
    const v = document.querySelector("#movie_player video") || document.querySelector("video");
    const t = Number(sec);
    if (v && isFinite(t)) {
      try { v.currentTime = t; } catch (e) { console.warn("[BaitLens]", "seek failed:", (e && e.message) || e); }
      const p = v.play && v.play();
      if (p && p.catch) p.catch((e) => { console.warn("[BaitLens]", "video play deferred:", (e && e.message) || e); });
    }
  }

  function verdictKindOf(result) {
    const v = (result && result.verdict) || "";
    if (v === "Clickbait") return "clickbait";
    if (v === "Legitimate") return "legitimate";
    return "borderline";
  }

  function setTab(tab) {
    activeTab = tab;
    if (!drawer) return;
    drawer.querySelectorAll(".bl-tab").forEach((b) => {
      b.dataset.active = b.dataset.tab === tab ? "true" : "false";
    });
    verdictBody.hidden = tab !== "verdict";
    askBody.hidden = tab !== "ask";
    askRow.hidden = tab !== "ask";
    if (tab === "verdict") void loadVerdict(false);
  }

  function openDrawer() {
    if (!drawer) return;
    drawer.hidden = false;
    if (activeTab === "verdict") void loadVerdict(false);
  }

  function closeDrawer() {
    if (!drawer) return;
    drawer.hidden = true;
    if (askInput) askInput.blur();
  }

  function diagnosticsBox(data, loadError) {
    // Compact 1-line expandable chip; full transparent details one click away.
    const llm = (data && data.llm_error) || null;
    const errs = ((data && data.errors) || []).filter((e) => !data || e.error !== llm);
    const first = llm || (errs[0] && errs[0].error) || (loadError ? String(loadError) : "Diagnostics");
    const details = el("details", "bl-diagnostics");
    const summary = el("summary", null, `⚠ ${String(first).slice(0, 64)}${String(first).length > 64 ? "…" : ""} (details)`);
    details.appendChild(summary);
    if (llm) details.appendChild(el("div", null, `AI: ${llm}`));
    errs.forEach((e) => details.appendChild(el("div", null, `${e.component}: ${e.error}`)));
    if (loadError && !llm && !errs.length) details.appendChild(el("div", null, String(loadError)));
    return details;
  }

  async function runForceWhisper(btn, statusEl) {
    const videoId = videoIdFromUrl(location.href) || currentVideoId;
    if (!videoId) return;
    if (btn) { btn.disabled = true; btn.textContent = "Transcribing audio locally… (~20–40s)"; }
    const resp = await send({ type: "SCAN_YOUTUBE", url: location.href, videoId, force_whisper: true });
    const data = resp && resp.ok ? resp.data : null;
    if (data) {
      verdictCache.set(videoId, data);
      renderVerdict(data);
      updateSticker(data);
      if (btn) { btn.disabled = false; btn.textContent = "Transcription complete — re-run?"; }
      console.log(`[BaitLens] whisper transcription complete for ${videoId}: evidence=${data.evidence_status}`);
    } else {
      console.error("[BaitLens]", "force whisper failed:", resp && resp.error);
      if (btn) { btn.disabled = false; btn.textContent = "Transcribe Audio (Whisper)"; }
      if (statusEl) statusEl.appendChild(diagnosticsBox(null, (resp && resp.error) || "Whisper transcription failed"));
    }
  }

  function transcribeButton(statusEl) {
    const b = el("button", "bl-jump-btn", "Transcribe Audio (Whisper)");
    b.type = "button";
    b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); void runForceWhisper(b, statusEl || verdictBody); });
    return b;
  }

  function renderVerdict(data, loadError) {
    if (!verdictBody) return;
    verdictBody.textContent = "";
    if (!data) {
      console.error("[BaitLens]", "verdict scan failed:", loadError || "no data");
      verdictBody.appendChild(diagnosticsBox(null, loadError || "Could not load the verdict. The local ML scan may be unreachable."));
      return;
    }
    if (data.llm_error || (data.errors && data.errors.length)) {
      console.error("[BaitLens]", "verdict diagnostics:", data.llm_error || data.errors);
      verdictBody.appendChild(diagnosticsBox(data, null));
    }
    const kind = verdictKindOf(data);
    const card = data.delivery_card || {};
    const row = el("div", "bl-verdict-row");
    const risk = el("span", "bl-risk-big", `${Math.round(data.risk_score || 0)}%`);
    row.appendChild(risk);
    const pill = el("span", "bl-chip", data.verdict || "");
    pill.dataset.kind = kind;
    row.appendChild(pill);
    row.appendChild(el("span", "bl-chip", card.honesty_score_10 != null ? `Honesty ${card.honesty_score_10}/10` : "Honesty N/A — no transcript"));
    row.appendChild(el("span", "bl-chip", card.ai_slop_score_10 != null ? `AI Slop ${card.ai_slop_score_10}/10` : `AI Slop N/A${card.ai_slop_label ? ` · ${card.ai_slop_label}` : ""}`));
    if (data.viewer_action) row.appendChild(el("span", "bl-chip", String(data.viewer_action)));
    verdictBody.appendChild(row);

    if (card.promise || card.delivery) {
      const pd = el("div", "bl-pd-card");
      if (card.promise) {
        pd.appendChild(el("div", "bl-pd-label", "Promise"));
        pd.appendChild(el("div", "bl-pd-text", card.promise));
      }
      if (card.delivery) {
        pd.appendChild(el("div", "bl-pd-label", "Delivery"));
        pd.appendChild(el("div", "bl-pd-text", card.delivery));
      }
      verdictBody.appendChild(pd);
    }

    if (data.spoiler_answer) {
      const box = el("div", "bl-spoiler-box");
      box.appendChild(el("div", "bl-pd-label", "Spoiler"));
      box.appendChild(el("div", null, data.spoiler_answer));
      verdictBody.appendChild(box);
    }

    const mm = data.multimodal || {};
    const bars = [
      ["Title Bait", data.title_risk_score !== undefined ? data.title_risk_score : mm.title_bait],
      ["Thumbnail Hype", mm.thumbnail_exaggeration],
      ["Mismatch", mm.content_mismatch],
    ];
    bars.forEach(([label, val]) => {
      if (typeof val !== "number") return;
      const brow = el("div", "bl-bar-row");
      brow.appendChild(el("span", null, label));
      const track = el("div", "bl-bar-track");
      const fill = el("div", "bl-bar-fill");
      fill.style.width = `${Math.max(0, Math.min(100, val))}%`;
      fill.dataset.kind = val >= 65 ? "clickbait" : (val < 40 ? "legitimate" : "borderline");
      track.appendChild(fill);
      brow.appendChild(track);
      brow.appendChild(el("span", null, `${Math.round(val)}`));
      verdictBody.appendChild(brow);
    });

    if (mm.content_mismatch == null) {
      verdictBody.appendChild(el("div", "bl-drawer-status", "Mismatch N/A — no transcript"));
    }
    if (data.evidence_status === "packaging_only") {
      verdictBody.appendChild(transcribeButton(verdictBody));
    }
    const actions = el("div", "bl-verdict-row");
    const payoffSec = data.payoff_timestamp_sec;
    if (payoffSec !== null && payoffSec !== undefined) {
      const jump = el("button", "bl-jump-btn", `Jump to ${formatClock(payoffSec)} ↗`);
      jump.type = "button";
      jump.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); seekTo(payoffSec); });
      actions.appendChild(jump);
    }
    const full = el("a", "bl-link-btn", "Open Full Report ↗");
    full.href = data.payoff_url || "#";
    full.target = "_blank";
    full.rel = "noopener";
    // Full report lives in the BaitLens web app for this video.
    chrome.storage.local.get({ webUrl: "https://baitlens-rose.vercel.app" }, (s) => {
      const webUrl = String((s && s.webUrl) || "https://baitlens-rose.vercel.app").replace(/\/+$/, "");
      full.href = `${webUrl}/?yt=${encodeURIComponent(location.href)}`;
    });
    actions.appendChild(full);
    verdictBody.appendChild(actions);
  }

  function formatClock(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }

  async function loadVerdict(force) {
    const videoId = videoIdFromUrl(location.href);
    if (!videoId) return;
    if (videoId !== currentVideoId) currentVideoId = videoId;
    if (!force && verdictCache.has(videoId)) {
      const cached = verdictCache.get(videoId);
      renderVerdict(cached);
      updateSticker(cached);
      return;
    }
    if (verdictBody) {
      verdictBody.textContent = "";
      verdictBody.appendChild(el("div", "bl-drawer-status", "Scanning with BaitLens…"));
    }
    const caps = await fetchBrowserSegments(videoId);
    const scanMsg = { type: "SCAN_YOUTUBE", url: location.href, videoId };
    if (caps) { scanMsg.transcript_segments = caps.segments; if (caps.videoTitle) scanMsg.title = caps.videoTitle; const d = caps.videoDurationSec || caps.lengthSeconds; if (d) scanMsg.video_duration_sec = Number(d); if (caps.description) scanMsg.description = caps.description; }
    const resp = await send(scanMsg);
    const data = resp && resp.ok ? resp.data : null;
    if (data) verdictCache.set(videoId, data);
    if (videoIdFromUrl(location.href) === videoId) {
      renderVerdict(data, resp && resp.error);
      updateSticker(data);
    }
  }

  function updateSticker(data) {
    if (!stickerBtn) return;
    if (!data) {
      stickerBtn.dataset.verdict = "";
      if (scorePill) {
        scorePill.textContent = "";
        scorePill.style.display = "none";
      }
      return;
    }
    stickerBtn.dataset.verdict = verdictKindOf(data);
    if (scorePill) {
      scorePill.textContent = `${Math.round(data.risk_score || 0)}%`;
      scorePill.style.display = "";
    }
  }

  function sourceLabel(data) {
    if (data.provider_used || data.model_used) {
      return [data.provider_used, data.model_used].filter(Boolean).join(" · ");
    }
    const s = data.source || "local";
    if (s === "ai_error") return "AI error";
    if (s === "error") return "Backend error";
    if (s === "no_transcript") return "No transcript";
    if (s === "description_only") return "Description only";
    if (s === "ai_chat") return "AI chat";
    if (s === "ai_polished") return "AI polished";
    if (s.includes("sbert") && s.includes("qa")) return "Local SBERT+QA";
    if (s.includes("sbert")) return "Local SBERT";
    return "Local TF-IDF";
  }

  function renderChatTurns() {
    if (!chatList) return;
    chatList.textContent = "";
    const videoId = currentVideoId || videoIdFromUrl(location.href) || "";
    const turns = chatByVideo.get(videoId) || [];
    turns.forEach((t) => {
      const msg = el("div", "bl-msg", t.content);
      msg.dataset.role = t.role;
      if (t.role === "assistant") {
        if (t.source === "no_transcript") {
          msg.appendChild(transcribeButton(msg));
        }
        if (t.llm_error || (t.errors && t.errors.length)) {
          console.error("[BaitLens]", "ask diagnostics:", t.llm_error || t.errors);
          msg.appendChild(diagnosticsBox({ llm_error: t.llm_error, errors: t.errors }, null));
        }
        if (t.source) {
          const src = el("span", "bl-msg-source", sourceLabel(t));
          msg.appendChild(src);
        }
        const cites = [];
        if (Array.isArray(t.citations) && t.citations.length) {
          t.citations.forEach((c) => cites.push(c));
        } else if (t.timestamp_sec !== null && t.timestamp_sec !== undefined) {
          cites.push({ timestamp_sec: t.timestamp_sec, label: t.timestamp_label || formatClock(t.timestamp_sec) });
        }
        if (cites.length) {
          const wrap = el("div", "bl-citations");
          cites.forEach((c) => {
            const pill = el("button", "bl-cite-pill", c.label || formatClock(c.timestamp_sec));
            pill.type = "button";
            pill.setAttribute("aria-label", `Jump to ${c.label || formatClock(c.timestamp_sec)}`);
            pill.addEventListener("click", (e) => {
              e.preventDefault(); e.stopPropagation();
              seekTo(c.timestamp_sec);
            });
            wrap.appendChild(pill);
          });
          msg.appendChild(wrap);
        }
      }
      chatList.appendChild(msg);
    });
    askBody.scrollTop = askBody.scrollHeight;
  }

  async function submitQuestion(text) {
    const question = String(text || "").trim();
    if (!question) return;
    const videoId = videoIdFromUrl(location.href) || currentVideoId || "";
    currentVideoId = videoId;
    if (!chatByVideo.has(videoId)) chatByVideo.set(videoId, []);
    const turns = chatByVideo.get(videoId);
    const history = turns.slice(-8).map((t) => ({ role: t.role, content: t.content }));
    turns.push({ role: "user", content: question });
    renderChatTurns();
    const caps = await fetchBrowserSegments(videoId);
    const askMsg = { type: "ASK_YOUTUBE", url: location.href, videoId, question, history };
    if (caps) { askMsg.transcript_segments = caps.segments; if (caps.description) askMsg.description = caps.description; }
    const resp = await send(askMsg);
    const data = resp && resp.ok ? resp.data : null;
    if (data && (data.llm_error || data.source === "ai_error")) {
      console.error("[BaitLens]", "ask ai_error:", data.llm_error || data.errors);
      turns.push({
        role: "assistant", content: data.llm_error || "AI provider failed.",
        source: data.source, llm_error: data.llm_error, errors: data.errors,
      });
    } else if (data && data.answer) {
      turns.push({
        role: "assistant", content: data.answer, source: data.source,
        provider_used: data.provider_used, model_used: data.model_used,
        citations: data.citations, timestamp_sec: data.timestamp_sec,
        timestamp_label: data.timestamp_label, errors: data.errors,
      });
    } else {
      const errMsg = (resp && resp.error) || "Request failed — backend unreachable or returned no answer.";
      console.error("[BaitLens]", "ask failed:", errMsg);
      turns.push({ role: "assistant", content: errMsg, source: "error" });
    }
    if (videoIdFromUrl(location.href) === videoId) renderChatTurns();
  }

  function buildDrawer() {
    drawer = el("div", "bl-drawer");
    drawer.hidden = true;
    drawer.setAttribute("role", "dialog");
    drawer.setAttribute("aria-label", "BaitLens video verdict and Q&A");

    const header = el("div", "bl-drawer-header");
    const logo = el("span", "bl-drawer-logo");
    logo.appendChild(zapSvg());
    logo.appendChild(el("span", null, "BaitLens"));
    header.appendChild(logo);

    [["verdict", "Verdict"], ["ask", "Ask Video"]].forEach(([tab, label]) => {
      const b = el("button", "bl-tab", label);
      b.type = "button";
      b.dataset.tab = tab;
      b.dataset.active = tab === activeTab ? "true" : "false";
      b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); setTab(tab); });
      header.appendChild(b);
    });

    const antiBtn = el("button", "bl-icon-btn", "A");
    antiBtn.type = "button";
    antiBtn.title = "Toggle anti-clickbait replacement";
    antiBtn.setAttribute("aria-label", "Toggle anti-clickbait replacement");
    antiBtn.dataset.on = antiEnabled ? "true" : "false";
    antiBtn.addEventListener("click", (e) => {
      e.preventDefault(); e.stopPropagation();
      chrome.storage.local.set({ antiClickbaitEnabled: !antiEnabled });
    });
    antiBtn.id = "bl-anti-toggle";
    header.appendChild(antiBtn);

    const closeBtn = el("button", "bl-icon-btn", "×");
    closeBtn.type = "button";
    closeBtn.title = "Close";
    closeBtn.setAttribute("aria-label", "Close BaitLens drawer");
    closeBtn.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); closeDrawer(); });
    header.appendChild(closeBtn);
    drawer.appendChild(header);

    verdictBody = el("div", "bl-drawer-body");
    verdictBody.appendChild(el("div", "bl-drawer-status", "Open the verdict to scan this video."));
    drawer.appendChild(verdictBody);

    askBody = el("div", "bl-drawer-body");
    askBody.hidden = activeTab !== "ask";
    const chips = el("div", "bl-chips");
    ["Is this misleading?", "Spoil the main answer", "Key points & timestamps", "Any hype or contradictions?"].forEach((q) => {
      const chip = el("button", "bl-qchip", q);
      chip.type = "button";
      chip.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); void submitQuestion(q); });
      chips.appendChild(chip);
    });
    askBody.appendChild(chips);
    chatList = el("div", "bl-chat");
    askBody.appendChild(chatList);
    drawer.appendChild(askBody);

    askRow = el("form", "bl-ask-row");
    askRow.hidden = activeTab !== "ask";
    askInput = document.createElement("input");
    askInput.className = "bl-ask-input";
    askInput.type = "text";
    askInput.placeholder = "Ask about this video's transcript...";
    askInput.setAttribute("aria-label", "Ask about this video's transcript");
    askInput.maxLength = 500;
    askRow.appendChild(askInput);
    const askBtn = el("button", "bl-ask-btn", "Ask");
    askBtn.type = "submit";
    askRow.appendChild(askBtn);
    askRow.addEventListener("submit", (e) => {
      e.preventDefault();
      const q = askInput.value;
      askInput.value = "";
      void submitQuestion(q);
    });
    drawer.appendChild(askRow);

    // Bulletproof isolation: YouTube shortcuts must never fire while typing
    // or clicking inside the drawer. Keys stop in CAPTURE phase (before the
    // event can bubble to YouTube's window/player handlers); clicks stop in
    // BUBBLE phase so our own buttons/chips receive their events first, then
    // propagation is halted before it reaches the player. (Capture-phase
    // click stopping would swallow events before target handlers run.)
    ["keydown", "keyup", "keypress"].forEach((type) => {
      drawer.addEventListener(type, (e) => {
        if (type === "keydown" && e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          closeDrawer();
          return;
        }
        e.stopPropagation();
        if (document.activeElement === askInput) e.stopImmediatePropagation();
      }, { capture: true });
    });
    ["click", "dblclick", "mousedown", "pointerdown"].forEach((type) => {
      drawer.addEventListener(type, (e) => { e.stopPropagation(); });
    });
    return drawer;
  }

  let playerObserver = null;
  let ensureTimer = null;
  function scheduleEnsure(delay) {
    if (ensureTimer) return;
    ensureTimer = setTimeout(() => { ensureTimer = null; ensureMounted(); }, delay || 120);
  }

  async function fetchBrowserSegments(videoId) {
    try {
      const req = window.BaitLensExt && window.BaitLensExt.requestCaptions;
      if (typeof req !== "function") return null;
      const caps = await req(videoId);
      if (caps && caps.ok && Array.isArray(caps.segments) && caps.segments.length) return caps;
      if (caps && caps.reason) console.warn("[BaitLens]", `browser captions unavailable for ${videoId}: ${caps.reason}`);
    } catch (e) {
      console.warn("[BaitLens]", `browser captions request failed for ${videoId}:`, (e && e.message) || e);
    }
    return null;
  }

  function ensureMounted() {
    const player = document.getElementById("movie_player") || document.querySelector(".html5-video-player");
    if (!player) return false;
    try {
      if (getComputedStyle(player).position === "static") player.style.position = "relative";
    } catch (e) { console.warn("[BaitLens]", "player style check failed:", (e && e.message) || e); }
    const existing = document.getElementById("bl-player-root");
    if (existing && existing.parentElement === player) {
      root = existing;
      return true;
    }
    if (existing) existing.remove();
    root = el("div", "bl-player-root");
    root.id = "bl-player-root";

    stickerBtn = el("button", "bl-sticker-btn");
    stickerBtn.type = "button";
    stickerBtn.title = "BaitLens verdict & Q&A";
    stickerBtn.setAttribute("aria-label", "Open BaitLens verdict and Q&A");
    stickerBtn.appendChild(zapSvg());
    scorePill = el("span", "bl-sticker-score", "");
    scorePill.style.display = "none";
    stickerBtn.appendChild(scorePill);
    stickerBtn.addEventListener("click", (e) => {
      e.preventDefault(); e.stopPropagation();
      if (drawer && drawer.hidden) openDrawer();
      else if (drawer) closeDrawer();
    });
    ["keydown", "keyup", "keypress"].forEach((type) => {
      stickerBtn.addEventListener(type, (e) => { e.stopPropagation(); }, { capture: true });
    });
    ["dblclick", "mousedown", "pointerdown"].forEach((type) => {
      stickerBtn.addEventListener(type, (e) => { e.stopPropagation(); });
    });
    root.appendChild(stickerBtn);
    root.appendChild(buildDrawer());
    if (!stickerEnabled) root.style.display = "none";
    player.appendChild(root);

    // Survive ad/player DOM swaps inside #movie_player.
    if (playerObserver) { try { playerObserver.disconnect(); } catch (e) { console.warn("[BaitLens]", "observer disconnect:", (e && e.message) || e); } }
    playerObserver = new MutationObserver(() => {
      const cur = document.getElementById("bl-player-root");
      if (!cur || cur.parentElement !== document.getElementById("movie_player")) scheduleEnsure(0);
    });
    playerObserver.observe(player, { childList: true });
    return true;
  }

  function resetForNavigation() {
    const videoId = videoIdFromUrl(location.href);
    if (videoId && videoId !== currentVideoId) {
      currentVideoId = videoId;
      // Keep verdictCache/chatByVideo per-video; UI re-renders on open.
      if (chatList) renderChatTurns();
      if (drawer && !drawer.hidden && activeTab === "verdict") void loadVerdict(false);
    }
    ensureMounted();
  }

  document.addEventListener("yt-navigate-finish", () => {
    setTimeout(resetForNavigation, 300);
    setTimeout(resetForNavigation, 1200);
  });
  document.addEventListener("yt-page-data-updated", () => {
    scheduleEnsure(300);
    setTimeout(resetForNavigation, 600);
  });
  // Watcher for late/replaced #movie_player (direct loads + SPA swaps):
  // poll until mounted (max ~15s), plus a body observer for later replacements.
  let mountTicks = 0;
  const mountWatch = setInterval(() => {
    const r = document.getElementById("bl-player-root");
    const p = document.getElementById("movie_player");
    if (r && p && r.parentElement === p) { clearInterval(mountWatch); return; }
    ensureMounted();
    if (++mountTicks > 30) clearInterval(mountWatch);
  }, 500);
  const bodyMo = new MutationObserver(() => {
    const r = document.getElementById("bl-player-root");
    const p = document.getElementById("movie_player");
    if (p && (!r || r.parentElement !== p)) scheduleEnsure(120);
  });
  if (document.body) bodyMo.observe(document.body, { childList: true, subtree: true });
  ["fullscreenchange", "webkitfullscreenchange"].forEach((ev) => {
    document.addEventListener(ev, () => {
      ensureMounted();
      setTimeout(ensureMounted, 120);
    });
  });

  chrome.storage.local.get({ stickerEnabled: true, antiClickbaitEnabled: true }, (s) => {
    stickerEnabled = s.stickerEnabled !== false;
    antiEnabled = s.antiClickbaitEnabled !== false;
    const antiBtn = document.getElementById("bl-anti-toggle");
    if (antiBtn) antiBtn.dataset.on = antiEnabled ? "true" : "false";
    if (root) root.style.display = stickerEnabled ? "" : "none";
    ensureMounted();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.stickerEnabled) {
      stickerEnabled = changes.stickerEnabled.newValue !== false;
      if (root) root.style.display = stickerEnabled ? "" : "none";
    }
    if (changes.antiClickbaitEnabled) {
      antiEnabled = changes.antiClickbaitEnabled.newValue !== false;
      const antiBtn = document.getElementById("bl-anti-toggle");
      if (antiBtn) antiBtn.dataset.on = antiEnabled ? "true" : "false";
    }
  });

  ensureMounted();
  setTimeout(ensureMounted, 800);
  setTimeout(ensureMounted, 2500);
})();
