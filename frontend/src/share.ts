const YT_URL_RE =
  /(?:https?:\/\/)?(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?[^ \s]*[?&]v=[\w-]{6,20}|watch\?v=[\w-]{6,20}|shorts\/[\w-]{6,20}|embed\/[\w-]{6,20}|live\/[\w-]{6,20})|youtu\.be\/[\w-]{6,20})/i;

/** Extract the first YouTube URL from shared text (watch / shorts / embed / live / youtu.be). */
export function extractYouTubeUrl(text: string | null | undefined): string | null {
  if (!text) return null;
  const m = text.match(YT_URL_RE);
  if (!m) return null;
  const raw = m[0].replace(/[.,)]+$/, "");
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
}

export interface LastShare {
  url: string;
  at: number;
}

/** Dedupe repeat deliveries of the same intent payload within a short window. */
export function shouldProcessShare(last: LastShare | null, url: string, now: number, windowMs = 3000): boolean {
  if (!last) return true;
  if (last.url !== url) return true;
  return now - last.at > windowMs;
}
