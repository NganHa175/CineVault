import { API_BASE_URL } from "@/services/apiClient";

const LOCAL_UPLOAD_URL_RE =
  /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(\/uploads\/.+)$/i;

/**
 * Resolves relative `/uploads/...` or legacy `http://localhost:3000/uploads/...` URLs
 * against `VITE_API_URL` when the SPA is hosted separately, or keeps them same-origin.
 */
export function resolveMediaUrl(url?: string): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  const localMatch = LOCAL_UPLOAD_URL_RE.exec(trimmed);
  const normalized = localMatch?.[1] ?? trimmed;
  if (/^https?:\/\//i.test(normalized) || normalized.startsWith("blob:") || normalized.startsWith("data:")) {
    return normalized;
  }
  const origin = /^https?:\/\//i.test(API_BASE_URL)
    ? API_BASE_URL.replace(/\/api\/?$/, "")
    : "";
  return `${origin}${normalized.startsWith("/") ? "" : "/"}${normalized}`;
}
