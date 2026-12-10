// SeriesService — series > season > episode catalog & inheritance mapping
import type { Episode, PricePreset, Season, Series } from "@prisma/client";
import type { CastMember } from "../types/content";
import type { AccessUser } from "../middlewares/auth";
import { prisma } from "../config/prisma";
import { AccessService } from "./AccessService";
import {
  getPresetSources,
  resolvePriceSourceLabel,
  type PriceSourceLabel,
} from "./MovieService";
import { notFound } from "../utils/httpError";
import { resolveEpisodeAccess } from "../utils/price";

export type EpisodeWithPreset = Episode & { pricePreset: PricePreset | null };
export type SeasonWithPreset = Season & {
  defaultPricePreset: PricePreset | null;
  episodes: EpisodeWithPreset[];
};
export type SeriesWithSeasons = Series & {
  defaultPricePreset: PricePreset | null;
  seasons: SeasonWithPreset[];
};

export interface EpisodeDTO {
  id: string;
  seriesId: string;
  seasonId: string;
  episodeNumber: number;
  title: string;
  overview: string;
  thumbnailUrl?: string | undefined;
  playbackUrl?: string | undefined;
  durationMinutes: number;
  publicationStatus: "PUBLISHED" | "HIDDEN";
  accessMode: "FREE" | "LOCKED";
  priceSource: PriceSourceLabel;
  customPrice?: number | undefined;
  resolvedPrice: number;
  unlockDurationHours: number;
  settingSource: "SEASON" | "OVERRIDE";
}

export interface SeasonDTO {
  id: string;
  seriesId: string;
  seasonNumber: number;
  title: string;
  overview?: string | undefined;
  airDate?: string | undefined;
  publicationStatus: "PUBLISHED" | "HIDDEN";
  defaultAccessMode: "FREE" | "LOCKED";
  defaultPriceSource: PriceSourceLabel;
  defaultCustomPrice?: number | undefined;
  defaultUnlockDurationHours: number;
  episodes: EpisodeDTO[];
}

export interface SeriesDTO {
  id: string;
  title: string;
  originalTitle?: string | undefined;
  overview: string;
  posterUrl: string;
  backdropUrl?: string | undefined;
  genres: string[];
  releaseYear: number;
  director: string;
  cast: CastMember[];
  voteAverage: number;
  popularity: number;
  trailerYoutubeId?: string | undefined;
  publicationStatus: "PUBLISHED" | "HIDDEN";
  defaultAccessMode: "FREE" | "LOCKED";
  defaultPriceSource: PriceSourceLabel;
  defaultCustomPrice?: number | undefined;
  defaultUnlockDurationHours: number;
  seasons: SeasonDTO[];
  isFeatured?: boolean | undefined;
}

export function mapEpisode(
  season: SeasonWithPreset,
  ep: EpisodeWithPreset,
  presetSources: Record<string, "PRESET_1" | "PRESET_2">,
): EpisodeDTO {
  const access = resolveEpisodeAccess(ep, season);
  const priceSource =
    ep.settingSource === "OVERRIDE"
      ? resolvePriceSourceLabel(ep.customPrice, ep.pricePresetId, presetSources)
      : resolvePriceSourceLabel(
          season.defaultCustomPrice,
          season.defaultPricePresetId,
          presetSources,
        );
  const customPrice =
    ep.settingSource === "OVERRIDE"
      ? (ep.customPrice ?? undefined)
      : (season.defaultCustomPrice ?? undefined);

  return {
    id: ep.id,
    seriesId: season.seriesId,
    seasonId: ep.seasonId,
    episodeNumber: ep.episodeNumber,
    title: ep.title,
    overview: ep.overview,
    thumbnailUrl: ep.thumbnailUrl ?? undefined,
    playbackUrl: ep.playbackUrl ?? undefined,
    durationMinutes: ep.durationMinutes,
    publicationStatus: ep.publicationStatus,
    accessMode: access.accessMode,
    priceSource,
    customPrice,
    resolvedPrice: access.resolvedPrice,
    unlockDurationHours: access.unlockDurationHours,
    settingSource: ep.settingSource,
  };
}

export function mapSeason(
  season: SeasonWithPreset,
  presetSources: Record<string, "PRESET_1" | "PRESET_2">,
  includeHidden = false,
): SeasonDTO {
  return {
    id: season.id,
    seriesId: season.seriesId,
    seasonNumber: season.seasonNumber,
    title: season.title,
    overview: season.overview ?? undefined,
    airDate: season.airDate?.toISOString(),
    publicationStatus: season.publicationStatus,
    defaultAccessMode: season.defaultAccessMode,
    defaultPriceSource: resolvePriceSourceLabel(
      season.defaultCustomPrice,
      season.defaultPricePresetId,
      presetSources,
    ),
    defaultCustomPrice: season.defaultCustomPrice ?? undefined,
    defaultUnlockDurationHours: season.defaultUnlockDurationHours,
    episodes: season.episodes
      .filter((ep) => includeHidden || ep.publicationStatus === "PUBLISHED")
      .sort((a, b) => a.episodeNumber - b.episodeNumber)
      .map((ep) => mapEpisode(season, ep, presetSources)),
  };
}

export function mapSeries(
  s: SeriesWithSeasons,
  presetSources: Record<string, "PRESET_1" | "PRESET_2">,
  includeHidden = false,
): SeriesDTO {
  return {
    id: s.id,
    title: s.title,
    originalTitle: s.originalTitle ?? undefined,
    overview: s.overview,
    posterUrl: s.posterUrl,
    backdropUrl: s.backdropUrl ?? undefined,
    genres: s.genres,
    releaseYear: s.releaseYear,
    director: s.director,
    cast: Array.isArray(s.cast) ? (s.cast as unknown as CastMember[]) : [],
    voteAverage: s.voteAverage,
    popularity: s.popularity,
    trailerYoutubeId: s.trailerYoutubeId ?? undefined,
    publicationStatus: s.publicationStatus,
    defaultAccessMode: s.defaultAccessMode,
    defaultPriceSource: resolvePriceSourceLabel(
      s.defaultCustomPrice,
      s.defaultPricePresetId,
      presetSources,
    ),
    defaultCustomPrice: s.defaultCustomPrice ?? undefined,
    defaultUnlockDurationHours: s.defaultUnlockDurationHours,
    seasons: s.seasons
      .filter((sn) => includeHidden || sn.publicationStatus === "PUBLISHED")
      .sort((a, b) => a.seasonNumber - b.seasonNumber)
      .map((sn) => mapSeason(sn, presetSources, includeHidden)),
    isFeatured: s.isFeatured,
  };
}

export const SeriesService = {
  async list(query: {
    q?: string | undefined;
    genre?: string | undefined;
    page?: number | undefined;
    limit?: number | undefined;
  }) {
    const page = Math.max(1, Math.trunc(query.page ?? 1));
    const limit = Math.min(100, Math.max(1, Math.trunc(query.limit ?? 60)));
    const where = {
      publicationStatus: "PUBLISHED" as const,
      ...(query.genre ? { genres: { has: query.genre } } : {}),
      ...(query.q
        ? { title: { contains: query.q, mode: "insensitive" as const } }
        : {}),
    };

    const [rows, total, presetSources] = await Promise.all([
      prisma.series.findMany({
        where,
        orderBy: [{ popularity: "desc" }, { id: "asc" }],
        skip: (page - 1) * limit,
        take: limit,
        include: {
          defaultPricePreset: true,
          seasons: {
            include: {
              defaultPricePreset: true,
              episodes: { include: { pricePreset: true } },
            },
          },
        },
      }),
      prisma.series.count({ where }),
      getPresetSources(),
    ]);

    const items = rows.map((s) => mapSeries(s, presetSources, false));
    return { series: items, pagination: { total, page, limit } };
  },

  async detail(id: string, viewer?: AccessUser | undefined) {
    const [series, presetSources] = await Promise.all([
      prisma.series.findUnique({
        where: { id },
        include: {
          defaultPricePreset: true,
          seasons: {
            include: {
              defaultPricePreset: true,
              episodes: { include: { pricePreset: true } },
            },
          },
        },
      }),
      getPresetSources(),
    ]);
    if (!series || series.publicationStatus !== "PUBLISHED") {
      throw notFound("Series not found");
    }
    const dto = mapSeries(series, presetSources, false);

    const episodesAccess = await Promise.all(
      dto.seasons.flatMap((sn) =>
        sn.episodes.map(async (ep) => ({
          episodeId: ep.id,
          viewer: await AccessService.viewerInfo(viewer, {
            accessMode: ep.accessMode,
            episodeId: ep.id,
          }),
        })),
      ),
    );
    const accessMap = new Map(
      episodesAccess.map((item) => [item.episodeId, item.viewer]),
    );

    return {
      series: dto,
      viewerByEpisode: Object.fromEntries(accessMap),
    };
  },

  // GET /api/series/episodes/:episodeId
  async episodeDetail(episodeId: string, viewer?: AccessUser | undefined) {
    const epRecord = await prisma.episode.findUnique({
      where: { id: episodeId },
      include: { season: { select: { seriesId: true } } },
    });
    if (!epRecord || epRecord.publicationStatus !== "PUBLISHED") {
      throw notFound("Episode not found");
    }

    const { series, viewerByEpisode } = await this.detail(
      epRecord.season.seriesId,
      viewer,
    );

    let activeSeason: SeasonDTO | undefined;
    let activeEpisode: EpisodeDTO | undefined;
    const allPublishedEpisodes: EpisodeDTO[] = [];

    for (const sn of series.seasons) {
      for (const ep of sn.episodes) {
        allPublishedEpisodes.push(ep);
        if (ep.id === episodeId) {
          activeSeason = sn;
          activeEpisode = ep;
        }
      }
    }

    if (!activeEpisode || !activeSeason) {
      throw notFound("Episode not found");
    }

    const idx = allPublishedEpisodes.findIndex((e) => e.id === episodeId);
    const nextEpisode = idx >= 0 ? allPublishedEpisodes[idx + 1] : undefined;

    return {
      episode: activeEpisode,
      season: activeSeason,
      series,
      nextEpisode,
      viewer: viewerByEpisode[episodeId],
    };
  },
};
