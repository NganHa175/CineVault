// Shared media URL normalizer & short-lived signed / S3 Pre-signed video stream URL builder
import { env } from "../config/env";
import { StorageService } from "../services/StorageService";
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

/**
 * Async variant that issues a direct short-lived S3 Pre-signed URL when Object Storage
 * is directly reachable by the browser (offloading 100% of video bytes from Node.js).
 * Automatically falls back to the signed `/uploads/videos/<file>?token=<jwt>` URL otherwise.
 */
export async function resolvePlaybackUrlAsync(
  rawUrl: string | null | undefined,
  visibility: PlaybackVisibility = "omit",
  options?: { reqHostname?: string | undefined },
): Promise<string | undefined> {
  if (visibility === "omit") return undefined;
  const normalized = normalizeMediaUrl(rawUrl);
  if (!normalized) return undefined;
  if (visibility === "raw") return normalized;
  if (!visibility.canWatch) return undefined;

  if (normalized.startsWith("/uploads/videos/")) {
    const cleanPath = normalized.split("?")[0] ?? normalized;
    const objectKey = cleanPath.slice("/uploads/".length);

    if (StorageService.shouldUsePresignedUrl(options?.reqHostname)) {
      try {
        const presigned = await StorageService.getPresignedGetUrl(
          objectKey,
          env.MEDIA_TOKEN_TTL_SECONDS,
        );
        if (presigned) return presigned;
      } catch (err) {
        console.warn(
          "[mediaUrl] Failed to generate S3 pre-signed URL, falling back to signed proxy:",
          err instanceof Error ? err.message : err,
        );
      }
    }

    const token = signMediaToken(objectKey, visibility.userId);
    return `${cleanPath}?token=${encodeURIComponent(token)}`;
  }

  return normalized;
}
