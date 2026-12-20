/**
 * Build-time extension packaging (runs via prebuild/predev):
 *  - copies the clean runtime files from ../extension into
 *    public/extension-files/ (served at /extension-files/*) so Chromium
 *    users can save a real unpacked folder via showDirectoryPicker,
 *  - writes extension-files/manifest-index.json (relative file list),
 *  - writes public/baitlens-extension.zip (stored, no compression) with a
 *    top-level BaitLens-Extension/ folder for Firefox/Safari downloads.
 * Pure Node stdlib — no dependencies.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const frontendRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const extDir = join(frontendRoot, "..", "extension");
const outDir = join(frontendRoot, "public", "extension-files");
const zipPath = join(frontendRoot, "public", "baitlens-extension.zip");

const RUNTIME_FILES = [
  "manifest.json",
  "background.js",
  "content.js",
  "anti_clickbait.js",
  "page_bridge.js",
  "player_sticker.js",
  "popup.html",
  "popup.js",
  "styles.css",
];

// On Vercel CLI uploads only frontend/ is present (no ../extension): keep the
// committed prebuilt outputs in public/extension-files + the zip as-is.
if (!existsSync(extDir)) {
  console.warn(`bundle-extension: extension source not found at ${extDir} — keeping committed bundle outputs`);
  process.exit(0);
}

const iconFiles = readdirSync(join(extDir, "icons"))
  .filter((f) => statSync(join(extDir, "icons", f)).isFile())
  .sort()
  .map((f) => `icons/${f}`);

const relFiles = [...RUNTIME_FILES, ...iconFiles];

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
for (const rel of relFiles) {
  const dest = join(outDir, rel);
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(join(extDir, rel), dest);
}
writeFileSync(join(outDir, "manifest-index.json"), JSON.stringify(relFiles, null, 2) + "\n");

// --- minimal stored-ZIP writer (CRC32, deterministic timestamps) ---
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const zipEntries = relFiles.map((rel) => ({
  name: `BaitLens-Extension/${rel}`,
  data: readFileSync(join(extDir, rel)),
}));
zipEntries.push({
  name: "BaitLens-Extension/manifest-index.json",
  data: Buffer.from(JSON.stringify(relFiles, null, 2) + "\n", "utf8"),
});

const localParts = [];
const centralParts = [];
let offset = 0;
const DOS_DATE = ((2024 - 1980) << 9) | (1 << 5) | 1;
for (const entry of zipEntries) {
  const nameBuf = Buffer.from(entry.name, "utf8");
  const crc = crc32(entry.data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4); // version needed
  local.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
  local.writeUInt16LE(0, 8); // stored
  local.writeUInt16LE(0, 10); // time
  local.writeUInt16LE(DOS_DATE, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(entry.data.length, 18);
  local.writeUInt32LE(entry.data.length, 22);
  local.writeUInt16LE(nameBuf.length, 26);
  local.writeUInt16LE(0, 28);
  localParts.push(local, nameBuf, entry.data);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(0x0800, 8);
  central.writeUInt16LE(0, 10);
  central.writeUInt16LE(0, 12);
  central.writeUInt16LE(DOS_DATE, 14);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(entry.data.length, 20);
  central.writeUInt32LE(entry.data.length, 24);
  central.writeUInt16LE(nameBuf.length, 28);
  central.writeUInt16LE(0, 30);
  central.writeUInt16LE(0, 32);
  central.writeUInt16LE(0, 34);
  central.writeUInt16LE(0, 36);
  central.writeUInt32LE(0o644 * 65536, 38);
  central.writeUInt32LE(offset, 42);
  centralParts.push(central, nameBuf);

  offset += local.length + nameBuf.length + entry.data.length;
}
const centralSize = centralParts.reduce((s, b) => s + b.length, 0);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(zipEntries.length, 8);
end.writeUInt16LE(zipEntries.length, 10);
end.writeUInt32LE(centralSize, 12);
end.writeUInt32LE(offset, 16);
writeFileSync(zipPath, Buffer.concat([...localParts, ...centralParts, end]));

console.log(
  `bundle-extension: copied ${relFiles.length} files to public/extension-files/ and wrote public/baitlens-extension.zip (${zipEntries.length} entries)`,
);
