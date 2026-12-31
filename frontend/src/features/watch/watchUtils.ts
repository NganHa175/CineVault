import {
  MEDIA_TOKEN_REFRESH_MARGIN_MS,
  RESUME_MIN_SECONDS,
} from "./watchTypes";

/**
 * Decide where playback should resume:
 * - Ignore tiny offsets (< 5s) -> start from the beginning.
 * - If the viewer already reached the end credits (last 5% / last 10s) -> restart from 0
 *   instead of resuming into the credits.
 */
export function resolveResumePoint(
  savedSeconds: number,
  durationSeconds: number,
) {
  if (!Number.isFinite(savedSeconds) || savedSeconds < RESUME_MIN_SECONDS) {
    return 0;
  }
  if (durationSeconds > 0) {
    const creditsTail = Math.max(10, durationSeconds * 0.05);
    if (durationSeconds - savedSeconds <= creditsTail) return 0;
  }
  return Math.floor(savedSeconds);
}

/**
 * Read the expiry timestamp of either:
 * - A signed `?token=` stream JWT (`exp` claim), OR
 * - An S3 SigV4 Pre-signed URL (`X-Amz-Date` + `X-Amz-Expires`).
 */
export function getMediaTokenExpiryMs(url?: string): number | null {
  if (!url) return null;
  try {
    const parsedUrl = new URL(url, window.location.origin);

    // 1) S3 SigV4 Pre-signed URL (direct Object Storage / CDN streaming)
    const amzDate = parsedUrl.searchParams.get("X-Amz-Date");
    const amzExpires = parsedUrl.searchParams.get("X-Amz-Expires");
    if (amzDate && amzExpires) {
      const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(amzDate);
      const ttlSec = Number(amzExpires);
      if (m && Number.isFinite(ttlSec) && ttlSec > 0) {
        const signedAtMs = Date.UTC(
          Number(m[1]),
          Number(m[2]) - 1,
          Number(m[3]),
          Number(m[4]),
          Number(m[5]),
          Number(m[6]),
        );
        return signedAtMs + ttlSec * 1000;
      }
    }

    // 2) Signed proxy stream JWT (?token=...)
    const token = parsedUrl.searchParams.get("token");
    const payloadPart = token?.split(".")[1];
    if (!payloadPart) return null;
    const base64 = payloadPart.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const payload = JSON.parse(atob(padded)) as { exp?: unknown };
    return typeof payload.exp === "number" ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

export function isMediaTokenStale(url?: string) {
  const expiresAt = getMediaTokenExpiryMs(url);
  return (
    expiresAt !== null && expiresAt - Date.now() < MEDIA_TOKEN_REFRESH_MARGIN_MS
  );
}

export function formatTime(seconds: number) {
  const safeSeconds = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const remainingSeconds = safeSeconds % 60;

  return hours > 0
    ? `${hours}:${minutes.toString().padStart(2, "0")}:${remainingSeconds.toString().padStart(2, "0")}`
    : `${minutes}:${remainingSeconds.toString().padStart(2, "0")}`;
}

export function formatDurationHours(hours: number) {
  if (hours >= 24) {
    const days = Math.round(hours / 24);
    return `${days} day${days !== 1 ? "s" : ""}`;
  }
  return `${hours} hour${hours !== 1 ? "s" : ""}`;
}
