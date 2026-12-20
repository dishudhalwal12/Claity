/* BaitLens popup — pure DOM construction only (no markup-string injection).
 * All backend calls go through the background service worker. The optional
 * user API key is stored ONLY in chrome.storage.local and sent per request. */
"use strict";

const PROVIDER_MODELS = {
  "google_ai_studio|free": {
    label: "Google AI Studio — Free Tier (Flash-Lite)",
    models: [
      ["gemini-3.5-flash-lite", "gemini-3.5-flash-lite (default)"],
      ["gemini-2.5-flash-lite", "gemini-2.5-flash-lite"],
      ["gemini-3.8-flash", "gemini-3.8-flash"],
    ],
  },
  "google_ai_studio|paid": {
    label: "Google AI Studio — Paid Tier (Gemini 3.8 Flash)",
    models: [
      ["gemini-3.8-flash", "gemini-3.8-flash (default)"],
      ["gemini-3.5-flash-lite", "gemini-3.5-flash-lite"],
      ["gemini-2.5-flash-lite", "gemini-2.5-flash-lite"],
    ],
  },
  "opencode_go|free": {
    label: "OpenCode Go",
    models: [
      ["deepseek-v4.1-flash-fast", "deepseek-v4.1-flash-fast (default)"],
      ["deepseek-v4.1-flash", "deepseek-v4.1-flash"],
      ["qwen3.8-flash", "qwen3.8-flash"],
      ["glm-5.3-flash", "glm-5.3-flash"],
      ["minimax-m3.1-flash", "minimax-m3.1-flash"],
      ["gemini-4-argon", "gemini-4-argon"],
      ["claude-haiku-5-5", "claude-haiku-5-5"],
    ],
  },
  "openrouter|free": {
    label: "OpenRouter",
    models: [
      ["deepseek/deepseek-chat", "deepseek/deepseek-chat (default)"],
      ["google/gemini-2.5-flash", "google/gemini-2.5-flash"],
      ["meta-llama/llama-3.3-70b-instruct", "meta-llama/llama-3.3-70b-instruct"],
    ],
  },
  "groq|free": {
    label: "Groq",
    models: [
      ["llama-3.3-70b-versatile", "llama-3.3-70b-versatile (default)"],
      ["llama-3.1-8b-instant", "llama-3.1-8b-instant"],
    ],
  },
  "openai_compat|free": {
    label: "Custom OpenAI-Compatible",
    models: [
      ["deepseek-v4.1-flash-fast", "deepseek-v4.1-flash-fast (default)"],
      ["deepseek-v4.1-flash", "deepseek-v4.1-flash"],
      ["__custom__", "Custom model ID…"],
    ],
  },
  "auto|free": {
    label: "Server Default (Offline ML / Server Env)",
    models: [["__default__", "Server default model"]],
  },
};

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = text;
  return n;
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

function field(labelText, control) {
  const wrap = el("label", "field", labelText);
  wrap.appendChild(control);
  return wrap;
}

function send(msg) {
  return chrome.runtime.sendMessage(msg).catch((e) => ({ ok: false, error: String(e && e.message || e) }));
}

const state = {
  currentTabUrl: "",
  currentTabId: null,
  webUrl: "https://baitlens-rose.vercel.app",
  apiUrl: "http://localhost:8019",
};

let els = {};

function fillModelOptions(providerKey, selectedModel) {
  const sel = els.selModel;
  sel.textContent = "";
  const spec = PROVIDER_MODELS[providerKey] || PROVIDER_MODELS["auto|free"];
  spec.models.forEach(([value, label]) => {
    const opt = document.createElement("option");
    opt.value = value;
    opt.textContent = label;
    sel.appendChild(opt);
  });
  const known = spec.models.map(([v]) => v);
  if (selectedModel && known.includes(selectedModel)) {
    sel.value = selectedModel;
    els.inpModelCustom.value = "";
  } else if (selectedModel) {
    sel.value = "__custom__";
    els.inpModelCustom.value = selectedModel;
    if (!known.includes("__custom__")) {
      const opt = document.createElement("option");
      opt.value = "__custom__";
      opt.textContent = "Custom model ID…";
      sel.appendChild(opt);
      sel.value = "__custom__";
    }
  } else {
    sel.value = spec.models[0][0];
  }
  els.inpModelCustom.style.display = sel.value === "__custom__" || providerKey.startsWith("openai_compat") ? "" : "none";
}

function providerKeyOf(selProvider) {
  return selProvider.value; // values are "provider|tier"
}

function isYoutubeVideoUrl(raw) {
  return /youtube\.com\/(watch\?v=|shorts\/|live\/)|youtu\.be\//.test(String(raw || ""));
}

function isSafeHttpUrl(raw) {
  try {
    const p = new URL(String(raw || "")).protocol;
    return p === "http:" || p === "https:";
  } catch {
    return false;
  }
}

function currentModelValue() {
  const v = els.selModel.value;
  if (v === "__custom__" || els.selProvider.value.startsWith("openai_compat")) {
    const custom = els.inpModelCustom.value.trim();
    if (custom) return custom;
  }
  if (!v || v === "__default__" || v === "__custom__") return "";
  return v;
}

function saveSettings(showStatus) {
  const [provider, tier] = providerKeyOf(els.selProvider).split("|");
  const apiKey = els.inpApiKey.value.trim();
  const llmConfig = { provider, tier: tier === "paid" ? "paid" : "free" };
  const model = currentModelValue();
  if (model) llmConfig.model = model;
  if (apiKey) llmConfig.api_key = apiKey;
  if (els.inpBaseUrl && els.inpBaseUrl.value.trim()) llmConfig.base_url = els.inpBaseUrl.value.trim();
  state.apiUrl = els.inpApiUrl.value.trim().replace(/\/+$/, "") || "http://localhost:8019";
  state.webUrl = els.inpWebUrl.value.trim().replace(/\/+$/, "") || "https://baitlens-rose.vercel.app";
  chrome.storage.local.set({
    apiUrl: state.apiUrl,
    webUrl: state.webUrl,
    antiClickbaitEnabled: els.tglAnti.checked,
    replaceNonSubmittedThumbnails: els.tglThumbFrame.checked,
    formatNonSubmittedTitles: els.tglFormatTitles.checked,
    stickerEnabled: els.tglSticker.checked,
    llmConfig,
  }, () => {
    if (showStatus) {
      els.testResult.textContent = "";
      const s = el("span", "ok", "Settings saved.");
      els.testResult.appendChild(s);
    }
  });
}

async function testConnection() {
  els.testResult.textContent = "";
  const apiUrl = els.inpApiUrl.value.trim().replace(/\/+$/, "") || state.apiUrl;
  els.testResult.appendChild(el("span", null, "Testing connection…"));
  const resp = await send({ type: "TEST_BACKEND", apiUrl });
  els.testResult.textContent = "";
  if (resp && resp.ok && resp.data && resp.data.status === "ok") {
    const profile = resp.data.model_profile === "full" ? "Full" : "Lite";
    els.testResult.appendChild(el("span", "ok", `Connected · ${profile} ML Profile`));
  } else {
    const err = (resp && resp.error) || "Backend unreachable";
    console.error("[BaitLens]", "Test Connection failed:", err);
    els.testResult.appendChild(el("span", "err", `Connection failed: ${err}`));
  }
}

async function quickCheck() {
  const url = state.currentTabUrl;
  els.qcResult.textContent = "";
  if (!isYoutubeVideoUrl(url)) {
    els.qcResult.appendChild(el("span", "err", "Open a YouTube video tab to quick-check it."));
    return;
  }
  els.btnQuick.disabled = true;
  els.qcResult.appendChild(el("span", null, "Scanning…"));
  // Pull captions from the active YouTube tab's own player (page bridge) so
  // Quick Check uses browser captions and never hits server IpBlocked.
  let capsSegments = null; let capsTitle = ""; let capsDuration = null; let capsDescription = "";
  try {
    const capResp = state.currentTabId != null
      ? await chrome.tabs.sendMessage(state.currentTabId, { type: "BAITLENS_GET_CAPTIONS" })
      : null;
    if (capResp && capResp.ok && Array.isArray(capResp.segments)) {
      capsSegments = capResp.segments;
      capsTitle = capResp.videoTitle || "";
      capsDuration = capResp.videoDurationSec || capResp.lengthSeconds || null;
      capsDescription = capResp.description || "";
    } else if (capResp && capResp.reason) {
      console.warn("[BaitLens]", `browser captions unavailable: ${capResp.reason}`);
    }
  } catch (e) {
    console.warn("[BaitLens]", "browser captions unavailable from tab:", (e && e.message) || e);
  }
  const scanMsg = { type: "SCAN_YOUTUBE", url };
  if (capsSegments) scanMsg.transcript_segments = capsSegments;
  if (capsTitle) scanMsg.title = capsTitle;
  if (capsDuration) scanMsg.video_duration_sec = Number(capsDuration);
  if (capsDescription) scanMsg.description = capsDescription;
  const resp = await send(scanMsg);
  els.btnQuick.disabled = false;
  els.qcResult.textContent = "";
  const data = resp && resp.ok ? resp.data : null;
  if (!data) {
    els.qcResult.appendChild(el("span", "err", `Scan failed: ${(resp && resp.error) || "unknown error"}`));
    return;
  }
  const card = data.delivery_card || {};
  const packagingOnly = data.evidence_status === "packaging_only";
  const kvs = el("div", "kvs");
  const rows = [
    ["Risk", `${Math.round(data.risk_score || 0)}% — ${data.verdict || ""}`],
    ["Honesty", card.honesty_score_10 != null ? `${card.honesty_score_10}/10` : (packagingOnly ? "N/A — no transcript" : "—")],
    ["AI Slop", card.ai_slop_score_10 != null ? `${card.ai_slop_score_10}/10` : (packagingOnly ? "N/A — no transcript" : "—")],
    ["Viewer action", data.viewer_action || card.verdict_short || "—"],
  ];
  rows.forEach(([k, v]) => {
    kvs.appendChild(el("span", "k", k));
    kvs.appendChild(el("span", null, v));
  });
  els.qcResult.appendChild(kvs);
  if (data.llm_error || (data.errors && data.errors.length)) {
    console.error("[BaitLens]", "quick-check diagnostics:", data.llm_error || data.errors);
    const diag = el("div", "diag");
    diag.appendChild(el("div", "diag-title", "Diagnostics / Errors"));
    if (data.llm_error) diag.appendChild(el("div", null, `AI: ${data.llm_error}`));
    (data.errors || []).filter((e) => e.error !== data.llm_error).forEach((e) => diag.appendChild(el("div", null, `${e.component}: ${e.error}`)));
    els.qcResult.appendChild(diag);
  }
  if (data.spoiler_answer) {
    els.qcResult.appendChild(el("div", null, data.spoiler_answer));
  }
  els.btnFull.style.display = "";
}

function buildPopup() {
  const root = document.getElementById("root");

  const brand = el("div", "brand");
  brand.appendChild(zapSvg());
  brand.appendChild(el("span", null, "BaitLens"));
  brand.appendChild(el("small", null, "Anti-clickbait for YouTube"));
  root.appendChild(brand);

  // Section 1 — toggles
  const s1 = document.createElement("section");
  s1.appendChild(el("h2", null, "Active Toggles"));
  function toggleRow(labelText, id) {
    const row = el("div", "row");
    row.appendChild(el("span", "label", labelText));
    const sw = el("label", "switch");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.id = id;
    input.checked = true;
    const track = el("span", "track");
    sw.appendChild(input);
    sw.appendChild(track);
    row.appendChild(sw);
    input.addEventListener("change", () => saveSettings(false));
    s1.appendChild(row);
    return input;
  }
  els.tglAnti = toggleRow("Anti-Clickbait Feed Replacer", "tglAnti");
  els.tglThumbFrame = toggleRow("Replace Unsubmitted Thumbnails (Video Frame)", "tglThumbFrame");
  els.tglFormatTitles = toggleRow("Clean Unsubmitted Titles (Title Case)", "tglFormatTitles");
  els.tglSticker = toggleRow("Floating Video Q&A Sticker", "tglSticker");
  root.appendChild(s1);

  // Section 2 — quick check
  const s2 = document.createElement("section");
  s2.appendChild(el("h2", null, "Current Video Quick Check"));
  els.qcVideo = el("div", "hint", "Detecting current tab…");
  s2.appendChild(els.qcVideo);
  els.btnQuick = el("button", null, "Quick Check");
  els.btnQuick.type = "button";
  els.btnQuick.addEventListener("click", () => { void quickCheck(); });
  s2.appendChild(els.btnQuick);
  els.qcResult = el("div", "result");
  s2.appendChild(els.qcResult);
  els.btnFull = el("button", "secondary", "Open Full Analysis");
  els.btnFull.type = "button";
  els.btnFull.style.display = "none";
  els.btnFull.addEventListener("click", () => {
    if (!isSafeHttpUrl(state.webUrl)) return;
    chrome.tabs.create({ url: `${state.webUrl}/?yt=${encodeURIComponent(state.currentTabUrl)}` });
  });
  s2.appendChild(els.btnFull);
  root.appendChild(s2);

  // Section 3 — settings
  const s3 = document.createElement("section");
  const details = document.createElement("details");
  const summary = el("summary", null, "AI Provider & Connection Settings");
  details.appendChild(summary);
  const body = el("div", "settings-body");

  els.selProvider = document.createElement("select");
  els.selProvider.id = "selProvider";
  Object.entries(PROVIDER_MODELS).forEach(([key, spec]) => {
    const opt = document.createElement("option");
    opt.value = key;
    opt.textContent = spec.label;
    els.selProvider.appendChild(opt);
  });
  body.appendChild(field("AI Provider", els.selProvider));

  els.selModel = document.createElement("select");
  els.selModel.id = "selModel";
  els.selProvider.addEventListener("change", () => {
    els.inpModelCustom.value = "";
    fillModelOptions(els.selProvider.value, null);
  });
  els.selModel.addEventListener("change", () => {
    const show = els.selModel.value === "__custom__" || els.selProvider.value.startsWith("openai_compat");
    els.inpModelCustom.style.display = show ? "" : "none";
    if (!show) els.inpModelCustom.value = "";
  });
  body.appendChild(field("Model", els.selModel));

  els.inpModelCustom = document.createElement("input");
  els.inpModelCustom.id = "inpModelCustom";
  els.inpModelCustom.type = "text";
  els.inpModelCustom.placeholder = "Custom model ID (overrides dropdown)";
  body.appendChild(field("Custom Model ID", els.inpModelCustom));

  els.inpApiKey = document.createElement("input");
  els.inpApiKey.id = "inpApiKey";
  els.inpApiKey.type = "password";
  els.inpApiKey.placeholder = "sk-… / AIza… (optional)";
  els.inpApiKey.autocomplete = "off";
  body.appendChild(field("API Key (your own — optional)", els.inpApiKey));
  body.appendChild(el("div", "hint", "Stored locally in Chrome; sent per request, never saved on server. Leave empty to use the server key / offline ML."));

  els.inpApiUrl = document.createElement("input");
  els.inpApiUrl.id = "inpApiUrl";
  els.inpApiUrl.type = "text";
  els.inpApiUrl.placeholder = "http://localhost:8019";
  body.appendChild(field("Backend API URL", els.inpApiUrl));

  els.inpWebUrl = document.createElement("input");
  els.inpWebUrl.id = "inpWebUrl";
  els.inpWebUrl.type = "text";
  els.inpWebUrl.placeholder = "https://baitlens-rose.vercel.app";
  body.appendChild(field("Web App URL", els.inpWebUrl));
  body.appendChild(el("div", "hint", "Used by Open Full Report. Defaults to the hosted web app so reports work without the dev server."));
  const webPresetRow = el("div", "btn-row");
  const btnLocalWeb = el("button", "secondary", "Use Local :5173");
  btnLocalWeb.type = "button";
  btnLocalWeb.addEventListener("click", () => { els.inpWebUrl.value = "http://localhost:5173"; });
  const btnHostedWeb = el("button", "secondary", "Use Hosted App");
  btnHostedWeb.type = "button";
  btnHostedWeb.addEventListener("click", () => { els.inpWebUrl.value = "https://baitlens-rose.vercel.app"; });
  webPresetRow.appendChild(btnLocalWeb);
  webPresetRow.appendChild(btnHostedWeb);
  body.appendChild(webPresetRow);

  els.inpBaseUrl = document.createElement("input");
  els.inpBaseUrl.id = "inpBaseUrl";
  els.inpBaseUrl.type = "text";
  els.inpBaseUrl.placeholder = "Custom base URL (openai_compat only, optional)";
  body.appendChild(field("Custom Base URL", els.inpBaseUrl));

  const btnRow = el("div", "btn-row");
  const btnSave = el("button", null, "Save Settings");
  btnSave.id = "btnSave";
  btnSave.type = "button";
  btnSave.addEventListener("click", () => saveSettings(true));
  const btnTest = el("button", "secondary", "Test Connection");
  btnTest.id = "btnTest";
  btnTest.type = "button";
  btnTest.addEventListener("click", () => { void testConnection(); });
  btnRow.appendChild(btnSave);
  btnRow.appendChild(btnTest);
  body.appendChild(btnRow);

  els.testResult = el("div", "result");
  els.testResult.id = "testResult";
  body.appendChild(els.testResult);

  details.appendChild(body);
  s3.appendChild(details);
  root.appendChild(s3);
}

function init() {
  buildPopup();
  chrome.storage.local.get(
    {
      apiUrl: "http://localhost:8019", webUrl: "https://baitlens-rose.vercel.app",
      antiClickbaitEnabled: true, stickerEnabled: true, llmConfig: null,
      replaceNonSubmittedThumbnails: true, formatNonSubmittedTitles: true,
    },
    (s) => {
      state.apiUrl = (s.apiUrl && s.apiUrl !== "http://localhost:8000") ? s.apiUrl : "http://localhost:8019";
      state.webUrl = s.webUrl || state.webUrl;
      // Sync BOTH the property and the attribute so :checked styling always
      // renders the true stored boolean (green/right = true, grey/left = false).
      const syncToggle = (input, val) => {
        input.checked = !!val;
        if (val) input.setAttribute("checked", ""); else input.removeAttribute("checked");
      };
      syncToggle(els.tglAnti, s.antiClickbaitEnabled !== false);
      syncToggle(els.tglThumbFrame, s.replaceNonSubmittedThumbnails !== false);
      syncToggle(els.tglFormatTitles, s.formatNonSubmittedTitles !== false);
      syncToggle(els.tglSticker, s.stickerEnabled !== false);
      els.inpApiUrl.value = state.apiUrl;
      els.inpWebUrl.value = state.webUrl;
      const cfg = s.llmConfig || {};
      const providerKey = `${cfg.provider || "auto"}|${cfg.tier === "paid" ? "paid" : "free"}`;
      els.selProvider.value = PROVIDER_MODELS[providerKey] ? providerKey : "auto|free";
      els.inpApiKey.value = typeof cfg.api_key === "string" ? cfg.api_key : "";
      els.inpBaseUrl.value = typeof cfg.base_url === "string" ? cfg.base_url : "";
      fillModelOptions(els.selProvider.value, typeof cfg.model === "string" ? cfg.model : null);
    }
  );
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs && tabs[0];
    state.currentTabId = tab ? tab.id : null;
    state.currentTabUrl = (tab && tab.url) || "";
    if (isYoutubeVideoUrl(state.currentTabUrl)) {
      els.qcVideo.textContent = state.currentTabUrl;
    } else if (state.currentTabUrl) {
      els.qcVideo.textContent = `Current tab is not a YouTube video: ${state.currentTabUrl}`;
    } else {
      els.qcVideo.textContent = "No active tab detected.";
    }
  });
}

init();
