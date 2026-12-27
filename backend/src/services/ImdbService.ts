// ImdbService — fetches real IMDb ratings & metadata via OMDb API (omdbapi.com)
import { env } from "../config/env";
import { badRequest, HttpError, notFound } from "../utils/httpError";

export interface ImdbLookupInput {
  imdbId?: string | undefined;
  title?: string | undefined;
  year?: number | undefined;
  type?: "movie" | "series" | undefined;
}

export interface ImdbLookupResult {
  imdbId: string;
  imdbUrl: string;
  title: string;
  releaseYear?: number | undefined;
  runtimeMinutes?: number | undefined;
  imdbRating?: number | undefined;
  imdbVotes?: string | undefined;
  metascore?: number | undefined;
  genres: string[];
  director?: string | undefined;
  cast?: string | undefined;
  overview?: string | undefined;
  posterUrl?: string | undefined;
}

interface OmdbRawResponse {
  Response?: string;
  Error?: string;
  imdbID?: string;
  Title?: string;
  Year?: string;
  Runtime?: string;
  Genre?: string;
  Director?: string;
  Actors?: string;
  Plot?: string;
  Poster?: string;
  Metascore?: string;
  imdbRating?: string;
  imdbVotes?: string;
}

const CACHE_TTL_MS = 15 * 60 * 1000;
const CACHE_MAX_ENTRIES = 300;
const lookupCache = new Map<string, { data: ImdbLookupResult; cachedAt: number }>();

function rememberCache(key: string, data: ImdbLookupResult) {
  lookupCache.delete(key);
  lookupCache.set(key, { data, cachedAt: Date.now() });
  while (lookupCache.size > CACHE_MAX_ENTRIES) {
    const oldest = lookupCache.keys().next().value;
    if (oldest === undefined) break;
    lookupCache.delete(oldest);
  }
}

function cleanOmdbField(value?: string): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.toUpperCase() === "N/A") return undefined;
  return trimmed;
}

function extractImdbId(raw?: string): string | undefined {
  if (!raw) return undefined;
  const match = /(tt\d{6,10})/i.exec(raw.trim());
  return match?.[1]?.toLowerCase();
}

function normalizeGenre(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.toLowerCase() === "sci-fi") return "SciFi";
  return trimmed;
}

function parseOmdbResult(raw: OmdbRawResponse): ImdbLookupResult {
  const imdbId = cleanOmdbField(raw.imdbID) ?? "";
  const yearStr = cleanOmdbField(raw.Year);
  const yearMatch = yearStr ? /^(\d{4})/.exec(yearStr) : null;
  const releaseYear = yearMatch?.[1] ? Number(yearMatch[1]) : undefined;

  const runtimeStr = cleanOmdbField(raw.Runtime);
  const runtimeMatch = runtimeStr ? /(\d+)\s*min/i.exec(runtimeStr) : null;
  const runtimeMinutes = runtimeMatch?.[1] ? Number(runtimeMatch[1]) : undefined;

  const ratingStr = cleanOmdbField(raw.imdbRating);
  const parsedRating = ratingStr ? Number(ratingStr) : NaN;
  const imdbRating =
    Number.isFinite(parsedRating) && parsedRating >= 0 && parsedRating <= 10
      ? Math.round(parsedRating * 10) / 10
      : undefined;

  const metaStr = cleanOmdbField(raw.Metascore);
  const parsedMeta = metaStr ? Number(metaStr) : NaN;
  const metascore = Number.isFinite(parsedMeta) ? parsedMeta : undefined;

  const genreStr = cleanOmdbField(raw.Genre);
  const genres = genreStr
    ? genreStr
        .split(",")
        .map(normalizeGenre)
        .filter(Boolean)
    : [];

  return {
    imdbId,
    imdbUrl: imdbId ? `https://www.imdb.com/title/${imdbId}/` : "https://www.imdb.com/",
    title: cleanOmdbField(raw.Title) ?? "",
    releaseYear,
    runtimeMinutes,
    imdbRating,
    imdbVotes: cleanOmdbField(raw.imdbVotes),
    metascore,
    genres,
    director: cleanOmdbField(raw.Director),
    cast: cleanOmdbField(raw.Actors),
    overview: cleanOmdbField(raw.Plot),
    posterUrl: cleanOmdbField(raw.Poster),
  };
}

async function queryOmdb(params: URLSearchParams): Promise<OmdbRawResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(`https://www.omdbapi.com/?${params.toString()}`, {
      signal: controller.signal,
    });
    const body = (await res.json()) as OmdbRawResponse;
    if (!res.ok) {
      if (res.status === 401 || /invalid api key/i.test(body.Error ?? "")) {
        throw new HttpError(
          401,
          "OMDB_API_KEY không hợp lệ hoặc chưa kích hoạt qua email xác nhận từ OMDb.",
        );
      }
      throw new HttpError(
        502,
        body.Error || `OMDb API trả về lỗi HTTP ${res.status}`,
      );
    }
    return body;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new HttpError(504, "Kết nối tới OMDb API bị quá thời gian (timeout).");
    }
    throw new HttpError(502, "Không thể kết nối tới OMDb API. Vui lòng thử lại.");
  } finally {
    clearTimeout(timer);
  }
}

export const ImdbService = {
  async lookup(input: ImdbLookupInput): Promise<ImdbLookupResult> {
    if (!env.OMDB_API_KEY) {
      throw badRequest(
        "Chưa cấu hình OMDB_API_KEY trong backend/.env. Đăng ký key miễn phí tại https://www.omdbapi.com/apikey.aspx rồi khởi động lại backend.",
      );
    }

    const imdbId = extractImdbId(input.imdbId);
    const title = input.title?.trim();

    if (!imdbId && !title) {
      throw badRequest("Nhập tên phim hoặc IMDb ID (ví dụ: tt1375666) để tra cứu.");
    }

    const cacheKey = imdbId
      ? `id:${imdbId}`
      : `t:${title!.toLowerCase()}|y:${input.year ?? ""}|type:${input.type ?? ""}`;
    const cached = lookupCache.get(cacheKey);
    if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
      return cached.data;
    }

    const buildParams = (includeYear: boolean) => {
      const params = new URLSearchParams({
        apikey: env.OMDB_API_KEY,
        plot: "full",
      });
      if (imdbId) {
        params.set("i", imdbId);
      } else if (title) {
        params.set("t", title);
        if (includeYear && input.year) {
          params.set("y", String(input.year));
        }
        if (input.type) {
          params.set("type", input.type);
        }
      }
      return params;
    };

    let raw = await queryOmdb(buildParams(true));

    // Release year can differ by +/- 1 year between festival & theatrical dates -> retry without year
    if (raw.Response === "False" && !imdbId && title && input.year) {
      raw = await queryOmdb(buildParams(false));
    }

    if (raw.Response === "False") {
      if (/invalid api key/i.test(raw.Error ?? "")) {
        throw new HttpError(
          401,
          "OMDB_API_KEY không hợp lệ hoặc chưa kích hoạt qua email xác nhận từ OMDb.",
        );
      }
      throw notFound(
        raw.Error ||
          "Không tìm thấy phim trên IMDb. Hãy thử tên tiếng Anh hoặc dán trực tiếp IMDb ID (ví dụ: tt1375666).",
      );
    }

    const parsed = parseOmdbResult(raw);
    rememberCache(cacheKey, parsed);
    return parsed;
  },
};
