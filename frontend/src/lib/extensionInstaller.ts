/**
 * Direct unpacked-extension installer.
 *
 * Chromium (Chrome/Edge/Brave) exposes `showDirectoryPicker`: the user picks
 * a folder and we write a real `BaitLens-Extension/` unpacked folder into it
 * — no zip extraction step. Everywhere else (Firefox/Safari, picker errors,
 * or user cancellation) we fall back to downloading the prebuilt zip, which
 * extracts to the same `BaitLens-Extension/` folder.
 */

export type InstallMethod = "folder" | "zip";

interface WritableFileLike {
  write(data: Blob): Promise<void>;
  close(): Promise<void>;
}

interface DirHandleLike {
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirHandleLike>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<{
    createWritable(): Promise<WritableFileLike>;
  }>;
}

declare global {
  interface Window {
    showDirectoryPicker?: (options?: { mode?: string }) => Promise<DirHandleLike>;
  }
}

async function writeFile(dir: DirHandleLike, relPath: string, blob: Blob): Promise<void> {
  const parts = relPath.split("/").filter(Boolean);
  let current = dir;
  for (const part of parts.slice(0, -1)) {
    current = await current.getDirectoryHandle(part, { create: true });
  }
  const fileName = parts[parts.length - 1];
  const handle = await current.getFileHandle(fileName, { create: true });
  const writable = await handle.createWritable();
  await writable.write(blob);
  await writable.close();
}

export function downloadExtensionZip(): void {
  const a = document.createElement("a");
  a.href = "/baitlens-extension.zip";
  a.download = "baitlens-extension.zip";
  document.body.appendChild(a);
  a.click();
  // Defer removal: some browsers cancel a download whose anchor is detached
  // in the same task as the click.
  window.setTimeout(() => a.remove(), 1000);
}

/**
 * Installs the unpacked extension folder. Resolves with the method used.
 * Throws only when even the zip fallback cannot be triggered.
 */
export async function installExtension(): Promise<InstallMethod> {
  if (typeof window !== "undefined" && typeof window.showDirectoryPicker === "function") {
    const picked = await window.showDirectoryPicker({ mode: "readwrite" });
    const indexRes = await fetch("/extension-files/manifest-index.json");
    if (!indexRes.ok) throw new Error(`Extension index unavailable (HTTP ${indexRes.status})`);
    const files = (await indexRes.json()) as string[];
    const sub = await picked.getDirectoryHandle("BaitLens-Extension", { create: true });
    for (const rel of files) {
      const res = await fetch(`/extension-files/${rel}`);
      if (!res.ok) throw new Error(`Failed to fetch ${rel} (HTTP ${res.status})`);
      await writeFile(sub, rel, await res.blob());
    }
    return "folder";
  }
  downloadExtensionZip();
  return "zip";
}
