// Shared media URL normalizer & short-lived signed video stream URL builder
import { signMediaToken } from "./jwt";

const LOCAL_UPLOAD_URL_RE =
  /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(\/uploads\/.+)$/i;

export function normalizeMediaUrl(
  url: string | null | undefined,
): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  const match = LOCAL_UPLOAD_URL_RE.exec(trimmed);
  return match?.[1] ?? trimmed;
}

export type PlaybackVisibility =
  | "omit"
  | "raw"
  | { canWatch: boolean; userId?: string | undefined };

export function resolvePlaybackUrl(
  rawUrl: string | null | undefined,
  visibility: PlaybackVisibility = "omit",
): string | undefined {
  if (visibility === "omit") return undefined;

  const normalized = normalizeMediaUrl(rawUrl);
  if (!normalized) return undefined;

  if (visibility === "raw") {
    return normalized;
  }

  if (!visibility.canWatch) {
    return undefined;
  }

  if (normalized.startsWith("/uploads/videos/")) {
    const cleanPath = normalized.split("?")[0] ?? normalized;
    const objectKey = cleanPath.slice("/uploads/".length);
    const token = signMediaToken(objectKey, visibility.userId);
    return `${cleanPath}?token=${encodeURIComponent(token)}`;
  }

  return normalized;
}
