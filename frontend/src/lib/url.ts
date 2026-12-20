export function safeExternalUrl(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const p = new URL(raw).protocol;
    return p === "https:" || p === "http:" ? raw : null;
  } catch {
    return null;
  }
}

export function downloadTextFile(name: string, text: string, mime = "text/plain"): void {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: mime }));
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
