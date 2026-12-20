/**
 * Live smoke check (read-only): loads /, /app, and /?yt=… in headless
 * Chromium at desktop + mobile viewports and asserts:
 *   - 0 console errors (favicon excluded)
 *   - 0 pageerrors
 *   - 0 failed network requests (HTTP >= 400 or requestfailed, favicon excluded)
 *   - 0px horizontal overflow
 *   - signed-out Sign-In Wall on /app, AuthModal on Launch Analyzer /
 *     Chrome Extension clicks
 *
 * Usage:
 *   node scripts/smoke-check.mjs [--base URL] [--base URL]
 *   SMOKE_BASES=http://localhost:5173,https://baitlens-rose.vercel.app node scripts/smoke-check.mjs
 * Chromium resolution: $BAITLENS_CHROMIUM_PATH → playwright cache →
 * google-chrome/chromium on PATH → macOS Chrome.app.
 */
import { chromium } from "playwright-core";
import { existsSync } from "node:fs";
import { execSync } from "node:child_process";

function findChromium() {
  if (process.env.BAITLENS_CHROMIUM_PATH && existsSync(process.env.BAITLENS_CHROMIUM_PATH)) {
    return process.env.BAITLENS_CHROMIUM_PATH;
  }
  try {
    const fromCache = chromium.executablePath();
    if (fromCache && existsSync(fromCache)) return fromCache;
  } catch {
    // playwright browser cache not installed; fall through to system Chrome.
  }
  for (const name of ["google-chrome", "chromium", "chromium-browser"]) {
    try {
      const found = execSync(`which ${name}`, { encoding: "utf8" }).trim();
      if (found) return found;
    } catch {
      // not on PATH
    }
  }
  const macChrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  if (existsSync(macChrome)) return macChrome;
  throw new Error("No Chromium executable found. Set BAITLENS_CHROMIUM_PATH or install playwright chromium.");
}

function parseBases() {
  const fromArgs = [];
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--base" && argv[i + 1]) {
      fromArgs.push(argv[i + 1]);
      i += 1;
    }
  }
  if (fromArgs.length) return fromArgs;
  if (process.env.SMOKE_BASES) return process.env.SMOKE_BASES.split(",").map((s) => s.trim()).filter(Boolean);
  return ["http://localhost:5173"];
}

const VIEWPORTS = [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
];
const ROUTES = ["/", "/app", "/?yt=https://youtu.be/dQw4w9WgXcQ"];

async function checkPage(page, base, route, collect) {
  await page.goto(`${base}${route}`, { waitUntil: "domcontentloaded", timeout: 30_000 });
  await page.waitForTimeout(1800);
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement;
    return Math.max(0, doc.scrollWidth - window.innerWidth);
  });
  collect(`horizontal overflow ${route}`, overflow, 0);
  if (route === "/app" || route.startsWith("/?yt=")) {
    const wallText = (await page.locator("body").innerText().catch(() => "")).includes(
      "Sign in to access BaitLens Workspace",
    );
    collect(`sign-in wall on ${route}`, wallText ? 0 : 1, 0);
  }
}

async function run() {
  const bases = parseBases();
  const executablePath = findChromium();
  const failures = [];
  console.log(`smoke-check: chromium=${executablePath}`);
  console.log(`smoke-check: bases=${bases.join(", ")}`);

  for (const base of bases) {
    for (const viewport of VIEWPORTS) {
      const label = `${base} @${viewport.width}x${viewport.height}`;
      const browser = await chromium.launch({ executablePath, headless: true, args: ["--no-sandbox"] });
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      const errors = [];
      page.on("console", (msg) => {
        if (msg.type() === "error" && !msg.text().includes("favicon")) {
          errors.push(`console.error: ${msg.text().slice(0, 220)}`);
        }
      });
      page.on("pageerror", (err) => errors.push(`pageerror: ${String(err).slice(0, 220)}`));
      page.on("response", (res) => {
        if (res.status() >= 400 && !res.url().includes("favicon")) {
          errors.push(`HTTP ${res.status()}: ${res.url()}`);
        }
      });
      page.on("requestfailed", (req) => {
        if (!req.url().includes("favicon")) {
          errors.push(`requestfailed: ${req.url()} :: ${req.failure()?.errorText ?? ""}`);
        }
      });

      const collect = (what, actual, expected) => {
        if (actual !== expected) failures.push(`[${label}] ${what}: expected ${expected}, got ${actual}`);
      };

      try {
        for (const route of ROUTES) {
          await checkPage(page, base, route, collect);
        }
        // Hero CTAs must open the AuthModal cleanly while signed out.
        await page.goto(`${base}/`, { waitUntil: "domcontentloaded", timeout: 30_000 });
        await page.waitForTimeout(1500);
        await page.getByRole("button", { name: /Launch Analyzer/ }).first().click({ timeout: 10_000 });
        await page.waitForTimeout(700);
        const modalAfterLaunch = await page.locator('[data-testid="auth-modal"]').first().isVisible().catch(() => false);
        collect("auth modal after Launch Analyzer", modalAfterLaunch ? 0 : 1, 0);
        await page.keyboard.press("Escape");
        await page.waitForTimeout(400);
        await page.getByRole("button", { name: "Chrome Extension" }).first().click({ timeout: 10_000 });
        await page.waitForTimeout(700);
        const modalAfterExtension = await page.locator('[data-testid="auth-modal"]').first().isVisible().catch(() => false);
        collect("auth modal after Chrome Extension", modalAfterExtension ? 0 : 1, 0);
      } catch (err) {
        failures.push(`[${label}] script error: ${String(err).slice(0, 300)}`);
      }

      for (const line of [...new Set(errors)]) {
        failures.push(`[${label}] ${line}`);
      }
      console.log(`smoke-check: ${label} -> ${errors.length === 0 ? "clean" : `${errors.length} error(s)`}`);
      await browser.close();
    }
  }

  if (failures.length) {
    console.log("\nFAILURES:");
    for (const f of failures) console.log(` - ${f}`);
    process.exit(1);
  }
  console.log("\nsmoke-check: ALL CLEAN (0 console errors, 0 pageerrors, 0 failed requests, 0px overflow)");
}

await run();
