// SeriesService — series > season > episode catalog & inheritance mapping
import type { Episode, PricePreset, Season, Series } from "@prisma/client";
import type { CastMember } from "../types/content";
import type { AccessUser } from "../middlewares/auth";
import { prisma } from "../config/prisma";
import { AccessService, type ViewerInfo } from "./AccessService";
import {
  getPresetSources,
  resolvePriceSourceLabel,
  type PriceSourceLabel,
} from "./MovieService";
import { notFound } from "../utils/httpError";
import {
  normalizeMediaUrl,
  resolvePlaybackUrl,
  resolvePlaybackUrlAsync,
  type PlaybackVisibility,
} from "../utils/mediaUrl";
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
  playbackVisibility: PlaybackVisibility = "omit",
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
    thumbnailUrl: normalizeMediaUrl(ep.thumbnailUrl),
    playbackUrl: resolvePlaybackUrl(ep.playbackUrl, playbackVisibility),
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
      .map((ep) =>
        mapEpisode(
          season,
          ep,
          presetSources,
          includeHidden ? "raw" : "omit",
        ),
      ),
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
    posterUrl: normalizeMediaUrl(s.posterUrl) ?? s.posterUrl,
    backdropUrl: normalizeMediaUrl(s.backdropUrl),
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

  async detail(
    id: string,
    viewer?: AccessUser | undefined,
    reqHostname?: string | undefined,
  ) {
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
    if (!series) {
      throw notFound("Series not found");
    }

    const allSeriesEpisodeIds = series.seasons.flatMap((sn) =>
      sn.episodes.map((ep) => ep.id),
    );

    let hasPremium = false;
    const activeAccessByEpId = new Map<string, Date>();

    if (viewer && allSeriesEpisodeIds.length > 0) {
      const [premium, accesses] = await Promise.all([
        AccessService.hasActivePremium(viewer.userId),
        prisma.contentAccess.findMany({
          where: {
            userId: viewer.userId,
            episodeId: { in: allSeriesEpisodeIds },
            expiresAt: { gt: new Date() },
          },
          orderBy: { expiresAt: "desc" },
        }),
      ]);
      hasPremium = premium;
      for (const acc of accesses) {
        if (acc.episodeId && !activeAccessByEpId.has(acc.episodeId)) {
          activeAccessByEpId.set(acc.episodeId, acc.expiresAt);
        }
      }
    }

    const seriesPublished = series.publicationStatus === "PUBLISHED";
    if (!seriesPublished && activeAccessByEpId.size === 0) {
      throw notFound("Series not found");
    }

    // Build visible seasons & episodes: include normally published items PLUS any hidden episodes
    // for which the current viewer still holds an active paid rental (ContentAccess).
    const accessMap = new Map<string, ViewerInfo>();
    const visibleSeasons: SeasonDTO[] = [];

    const sortedSeasons = [...series.seasons].sort(
      (a, b) => a.seasonNumber - b.seasonNumber,
    );

    for (const sn of sortedSeasons) {
      const seasonPublished =
        seriesPublished && sn.publicationStatus === "PUBLISHED";
      const sortedEpisodes = [...sn.episodes].sort(
        (a, b) => a.episodeNumber - b.episodeNumber,
      );

      const visibleEpisodes: EpisodeDTO[] = [];
      for (const ep of sortedEpisodes) {
        const epPubliclyVisible =
          seasonPublished && ep.publicationStatus === "PUBLISHED";
        const paidExpiresAt = activeAccessByEpId.get(ep.id);

        if (!epPubliclyVisible && !paidExpiresAt) {
          continue;
        }

        const epDto = mapEpisode(sn, ep, presetSources, "omit");
        let epViewer: ViewerInfo;

        if (!epPubliclyVisible) {
          // Hidden content: watchable strictly by the active paid renter until expiresAt
          epViewer = {
            isAuthenticated: true,
            hasPremium: false,
            accessExpiresAt: paidExpiresAt!.toISOString(),
            canWatch: true,
          };
        } else if (epDto.accessMode === "FREE") {
          epViewer = {
            isAuthenticated: Boolean(viewer),
            hasPremium: false,
            canWatch: true,
          };
        } else if (!viewer) {
          epViewer = {
            isAuthenticated: false,
            hasPremium: false,
            canWatch: false,
          };
        } else {
          epViewer = {
            isAuthenticated: true,
            hasPremium,
            accessExpiresAt: paidExpiresAt?.toISOString(),
            canWatch: hasPremium || Boolean(paidExpiresAt),
          };
        }

        accessMap.set(ep.id, epViewer);
        epDto.playbackUrl = await resolvePlaybackUrlAsync(
          ep.playbackUrl,
          {
            canWatch: epViewer.canWatch,
            userId: viewer?.userId,
          },
          { reqHostname },
        );
        visibleEpisodes.push(epDto);
      }

      if (seasonPublished || visibleEpisodes.length > 0) {
        visibleSeasons.push({
          id: sn.id,
          seriesId: sn.seriesId,
          seasonNumber: sn.seasonNumber,
          title: sn.title,
          overview: sn.overview ?? undefined,
          airDate: sn.airDate?.toISOString(),
          publicationStatus: sn.publicationStatus,
          defaultAccessMode: sn.defaultAccessMode,
          defaultPriceSource: resolvePriceSourceLabel(
            sn.defaultCustomPrice,
            sn.defaultPricePresetId,
            presetSources,
          ),
          defaultCustomPrice: sn.defaultCustomPrice ?? undefined,
          defaultUnlockDurationHours: sn.defaultUnlockDurationHours,
          episodes: visibleEpisodes,
        });
      }
    }

    const dto: SeriesDTO = {
      ...mapSeries(series, presetSources, true),
      seasons: visibleSeasons,
    };

    return {
      series: dto,
      viewerByEpisode: Object.fromEntries(accessMap),
    };
  },

  // GET /api/series/episodes/:episodeId
  async episodeDetail(
    episodeId: string,
    viewer?: AccessUser | undefined,
    reqHostname?: string | undefined,
  ) {
    const epRecord = await prisma.episode.findUnique({
      where: { id: episodeId },
      include: { season: { select: { seriesId: true } } },
    });
    if (!epRecord) {
      throw notFound("Episode not found");
    }

    const { series, viewerByEpisode } = await this.detail(
      epRecord.season.seriesId,
      viewer,
      reqHostname,
    );

    let activeSeason: SeasonDTO | undefined;
    let activeEpisode: EpisodeDTO | undefined;
    const allVisibleEpisodes: EpisodeDTO[] = [];

    for (const sn of series.seasons) {
      for (const ep of sn.episodes) {
        allVisibleEpisodes.push(ep);
        if (ep.id === episodeId) {
          activeSeason = sn;
          activeEpisode = ep;
        }
      }
    }

    if (!activeEpisode || !activeSeason) {
      throw notFound("Episode not found");
    }

    const idx = allVisibleEpisodes.findIndex((e) => e.id === episodeId);
    const nextEpisode = idx >= 0 ? allVisibleEpisodes[idx + 1] : undefined;

    return {
      episode: activeEpisode,
      season: activeSeason,
      series,
      nextEpisode,
      viewer: viewerByEpisode[episodeId],
    };
  },
};
