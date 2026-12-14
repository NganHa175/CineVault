// MovieService — public movie catalog, personalized recommendations, and DTO mapping
import type { Prisma } from "@prisma/client";
import type { CastMember } from "../types/content";
import type { AccessUser } from "../middlewares/auth";
import { prisma } from "../config/prisma";
import { AccessService } from "./AccessService";
import { notFound } from "../utils/httpError";
import {
  normalizeMediaUrl,
  resolvePlaybackUrl,
  type PlaybackVisibility,
} from "../utils/mediaUrl";
import { resolveMovieAccess } from "../utils/price";

export { normalizeMediaUrl };

export type PriceSourceLabel = "PRESET_1" | "PRESET_2" | "CUSTOM";

export interface MovieDTO {
  id: string;
  title: string;
  originalTitle?: string | undefined;
  overview: string;
  posterUrl: string;
  backdropUrl?: string | undefined;
  genres: string[];
  releaseYear: number;
  runtimeMinutes: number;
  director: string;
  cast: CastMember[];
  voteAverage: number;
  popularity: number;
  trailerYoutubeId?: string | undefined;
  playbackUrl?: string | undefined;
  publicationStatus: "PUBLISHED" | "HIDDEN";
  accessMode: "FREE" | "LOCKED";
  priceSource: PriceSourceLabel;
  customPrice?: number | undefined;
  resolvedPrice: number;
  unlockDurationHours: number;
  isFeatured?: boolean | undefined;
}

export async function getPresetSources(): Promise<
  Record<string, "PRESET_1" | "PRESET_2">
> {
  const presets = await prisma.pricePreset.findMany({
    where: { isActive: true },
    orderBy: { amount: "asc" },
    take: 2,
  });
  const map: Record<string, "PRESET_1" | "PRESET_2"> = {};
  presets.forEach((p, index) => {
    map[p.id] = index === 0 ? "PRESET_1" : "PRESET_2";
  });
  return map;
}

export function resolvePriceSourceLabel(
  customPrice: number | null | undefined,
  pricePresetId: string | null | undefined,
  presetSources: Record<string, "PRESET_1" | "PRESET_2">,
): PriceSourceLabel {
  if (customPrice != null) return "CUSTOM";
  if (pricePresetId != null) return presetSources[pricePresetId] ?? "PRESET_1";
  return "PRESET_1";
}

function parseCast(value: unknown): CastMember[] {
  if (!Array.isArray(value)) return [];
  return (value as CastMember[]).map((member) => ({
    ...member,
    ...(member.photoUrl
      ? { photoUrl: normalizeMediaUrl(member.photoUrl) ?? member.photoUrl }
      : {}),
  }));
}

export function mapMovie(
  m: Parameters<typeof resolveMovieAccess>[0],
  presetSources: Record<string, "PRESET_1" | "PRESET_2">,
  playbackVisibility: PlaybackVisibility = "omit",
): MovieDTO {
  const access = resolveMovieAccess(m);
  const priceSource = resolvePriceSourceLabel(
    m.customPrice,
    m.pricePresetId,
    presetSources,
  );
  return {
    id: m.id,
    title: m.title,
    originalTitle: m.originalTitle ?? undefined,
    overview: m.overview,
    posterUrl: normalizeMediaUrl(m.posterUrl) ?? m.posterUrl,
    backdropUrl: normalizeMediaUrl(m.backdropUrl),
    genres: m.genres,
    releaseYear: m.releaseYear,
    runtimeMinutes: m.runtimeMinutes,
    director: m.director,
    cast: parseCast(m.cast),
    voteAverage: m.voteAverage,
    popularity: m.popularity,
    trailerYoutubeId: m.trailerYoutubeId ?? undefined,
    playbackUrl: resolvePlaybackUrl(m.playbackUrl, playbackVisibility),
    publicationStatus: m.publicationStatus,
    accessMode: access.accessMode,
    priceSource,
    customPrice: m.customPrice ?? undefined,
    resolvedPrice: access.resolvedPrice,
    unlockDurationHours: access.unlockDurationHours,
    isFeatured: m.isFeatured,
  };
}

const SORT_OPTIONS = [
  "popularity",
  "voteAverage",
  "releaseYear",
  "title",
] as const;
type SortKey = (typeof SORT_OPTIONS)[number];

function orderByFor(key: SortKey): Prisma.MovieOrderByWithRelationInput {
  switch (key) {
    case "voteAverage":
      return { voteAverage: "desc" };
    case "releaseYear":
      return { releaseYear: "desc" };
    case "title":
      return { title: "asc" };
    default:
      return { popularity: "desc" };
  }
}

export const MovieService = {
  // GET /api/movies?q&genre&sort&page&limit&featured
  async list(query: {
    q?: string | undefined;
    genre?: string | undefined;
    sort?: string | undefined;
    page?: number | undefined;
    limit?: number | undefined;
    featured?: boolean | undefined;
  }) {
    const page = Math.max(1, Math.trunc(query.page ?? 1));
    const limit = Math.min(100, Math.max(1, Math.trunc(query.limit ?? 60)));
    const sortKey: SortKey =
      SORT_OPTIONS.find((s) => s === query.sort) ?? "popularity";

    const where = {
      publicationStatus: "PUBLISHED" as const,
      ...(query.featured !== undefined ? { isFeatured: query.featured } : {}),
      ...(query.genre ? { genres: { has: query.genre } } : {}),
      ...(query.q
        ? {
            OR: [
              { title: { contains: query.q, mode: "insensitive" as const } },
              {
                originalTitle: {
                  contains: query.q,
                  mode: "insensitive" as const,
                },
              },
              { director: { contains: query.q, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    const [rows, total, presetSources] = await Promise.all([
      prisma.movie.findMany({
        where,
        include: { pricePreset: true },
        orderBy: [orderByFor(sortKey), { id: "asc" }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.movie.count({ where }),
      getPresetSources(),
    ]);

    return {
      movies: rows.map((row) => mapMovie(row, presetSources)),
      pagination: { total, page, limit },
    };
  },

  // GET /api/movies/recommendations
  async recommendations(userId: string) {
    const [favorites, history, allMovies, presetSources] = await Promise.all([
      prisma.favorite.findMany({
        where: { userId },
        include: {
          movie: { select: { id: true, genres: true } },
          series: { select: { genres: true } },
        },
      }),
      prisma.watchHistory.findMany({
        where: { userId },
        include: {
          movie: { select: { id: true, genres: true } },
          episode: {
            select: {
              season: { select: { series: { select: { genres: true } } } },
            },
          },
        },
      }),
      prisma.movie.findMany({
        where: { publicationStatus: "PUBLISHED" },
        include: { pricePreset: true },
        orderBy: { popularity: "desc" },
      }),
      getPresetSources(),
    ]);

    const genreWeights = new Map<string, number>();
    const bump = (genres: string[] | undefined, weight: number) => {
      if (!genres) return;
      for (const g of genres) {
        genreWeights.set(g, (genreWeights.get(g) ?? 0) + weight);
      }
    };

    for (const fav of favorites) {
      bump(fav.movie?.genres, 3);
      bump(fav.series?.genres, 2);
    }

    const completedMovieIds = new Set<string>();
    for (const h of history) {
      bump(h.movie?.genres, 2);
      bump(h.episode?.season.series.genres, 1);
      if (
        h.movieId &&
        h.totalSeconds > 0 &&
        h.progressSeconds / h.totalSeconds >= 0.9
      ) {
        completedMovieIds.add(h.movieId);
      }
    }

    const scored = allMovies
      .filter((m) => !completedMovieIds.has(m.id))
      .map((m) => {
        const genreScore = m.genres.reduce(
          (acc, g) => acc + (genreWeights.get(g) ?? 0),
          0,
        );
        return {
          movie: mapMovie(m, presetSources),
          score: genreScore * 10 + m.voteAverage + m.popularity / 50,
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 10)
      .map((item) => item.movie);

    return { movies: scored };
  },

  // GET /api/movies/:id
  async detail(id: string, viewer?: AccessUser | undefined) {
    const movie = await prisma.movie.findUnique({
      where: { id },
      include: { pricePreset: true },
    });
    if (!movie || movie.publicationStatus !== "PUBLISHED") {
      throw notFound("Movie not found");
    }
    const presetSources = await getPresetSources();
    const viewerInfo = await AccessService.viewerInfo(viewer, {
      accessMode: movie.accessMode,
      movieId: movie.id,
    });
    return {
      movie: mapMovie(movie, presetSources, {
        canWatch: viewerInfo.canWatch,
        userId: viewer?.userId,
      }),
      viewer: viewerInfo,
    };
  },
};
