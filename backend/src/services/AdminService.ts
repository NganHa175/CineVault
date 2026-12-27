// AdminService — dashboard metrics, content CRUD, pricing presets, user lock, and wallet adjustments
import fs from "node:fs";
import path from "node:path";
import { prisma } from "../config/prisma";
import { UPLOADS_ROOT } from "../middlewares/upload";
import { badRequest, conflict, notFound } from "../utils/httpError";
import { normalizeMediaUrl } from "../utils/mediaUrl";
import { lockUserWallet } from "../utils/walletLock";
import { toUserDTO, type PremiumInfo, type UserDTO } from "./AuthService";
import { StorageService } from "./StorageService";
import {
  getPresetSources,
  invalidateLeaderboardCache,
  mapMovie,
  type MovieDTO,
  type PriceSourceLabel,
} from "./MovieService";
import { invalidateRecommendationCache } from "./RecommendationService";

function invalidateCatalogCaches() {
  invalidateRecommendationCache();
  invalidateLeaderboardCache();
}
import {
  mapEpisode,
  mapSeason,
  mapSeries,
  type EpisodeDTO,
  type SeasonDTO,
  type SeriesDTO,
} from "./SeriesService";
import { mapTxDTO, type WalletTxDTO } from "./WalletService";

export interface AdminTxDTO extends WalletTxDTO {
  userName: string;
  userEmail: string;
}

function extractYoutubeId(raw?: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const vMatch = /[?&]v=([A-Za-z0-9_-]{6,})/.exec(trimmed);
  if (vMatch?.[1]) return vMatch[1];
  const shortMatch = /youtu\.be\/([A-Za-z0-9_-]{6,})/.exec(trimmed);
  if (shortMatch?.[1]) return shortMatch[1];
  const embedMatch = /embed\/([A-Za-z0-9_-]{6,})/.exec(trimmed);
  if (embedMatch?.[1]) return embedMatch[1];
  return trimmed;
}

function extractUploadedObjectKey(url: string | null | undefined): string | null {
  const normalized = normalizeMediaUrl(url);
  if (!normalized) return null;
  const cleanPath = normalized.split("?")[0] ?? normalized;
  if (
    !cleanPath.startsWith("/uploads/videos/") &&
    !cleanPath.startsWith("/uploads/images/")
  ) {
    return null;
  }
  const key = cleanPath.slice("/uploads/".length);
  if (!key || key.includes("..") || key.includes("\\")) return null;
  return key;
}

async function cleanupOrphanedMedia(urls: Array<string | null | undefined>) {
  const uniqueKeys = new Set<string>();
  for (const url of urls) {
    const key = extractUploadedObjectKey(url);
    if (key) uniqueKeys.add(key);
  }
  if (uniqueKeys.size === 0) return;

  for (const key of uniqueKeys) {
    const mediaPath = `/uploads/${key}`;
    const [movieRefs, seriesRefs, episodeRefs] = await Promise.all([
      prisma.movie.count({
        where: {
          OR: [
            { playbackUrl: mediaPath },
            { posterUrl: mediaPath },
            { backdropUrl: mediaPath },
          ],
        },
      }),
      prisma.series.count({
        where: {
          OR: [{ posterUrl: mediaPath }, { backdropUrl: mediaPath }],
        },
      }),
      prisma.episode.count({
        where: {
          OR: [{ playbackUrl: mediaPath }, { thumbnailUrl: mediaPath }],
        },
      }),
    ]);

    if (movieRefs + seriesRefs + episodeRefs > 0) continue;

    if (StorageService.isS3Enabled()) {
      await StorageService.deleteObject(key).catch(() => undefined);
    }

    const localFilePath = path.resolve(UPLOADS_ROOT, key);
    const uploadsPrefix = `${path.resolve(UPLOADS_ROOT)}${path.sep}`;
    if (localFilePath.startsWith(uploadsPrefix) && fs.existsSync(localFilePath)) {
      await fs.promises.unlink(localFilePath).catch(() => undefined);
    }
  }
}

function mergeCastFromString(
  rawCast: string,
  existingCast: unknown,
): Array<{ name: string; role: string; photoUrl?: string }> {
  const existingMap = new Map<
    string,
    { name: string; role: string; photoUrl?: string }
  >();
  if (Array.isArray(existingCast)) {
    for (const entry of existingCast) {
      if (
        entry &&
        typeof entry === "object" &&
        typeof (entry as { name?: unknown }).name === "string"
      ) {
        const castObj = entry as {
          name: string;
          role?: unknown;
          photoUrl?: unknown;
        };
        const key = castObj.name.trim().toLowerCase();
        if (key && !existingMap.has(key)) {
          existingMap.set(key, {
            name: castObj.name.trim(),
            role:
              typeof castObj.role === "string" && castObj.role.trim()
                ? castObj.role.trim()
                : "Cast",
            ...(typeof castObj.photoUrl === "string" && castObj.photoUrl.trim()
              ? { photoUrl: castObj.photoUrl.trim() }
              : {}),
          });
        }
      }
    }
  }

  return rawCast
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((name) => {
      const prev = existingMap.get(name.toLowerCase());
      if (prev) {
        return {
          name,
          role: prev.role,
          ...(prev.photoUrl ? { photoUrl: prev.photoUrl } : {}),
        };
      }
      return { name, role: "Cast" };
    });
}

async function resolvePriceColumns(input: {
  accessMode: "FREE" | "LOCKED";
  priceSource?: PriceSourceLabel | undefined;
  customPrice?: number | null | undefined;
}): Promise<{
  accessMode: "FREE" | "LOCKED";
  pricePresetId: string | null;
  customPrice: number | null;
}> {
  if (input.accessMode === "FREE") {
    return { accessMode: "FREE", pricePresetId: null, customPrice: null };
  }

  const activePresets = await prisma.pricePreset.findMany({
    where: { isActive: true },
    orderBy: { amount: "asc" },
    take: 2,
  });

  const source = input.priceSource ?? "PRESET_1";
  if (source === "PRESET_1") {
    const p1 = activePresets[0];
    if (!p1) throw badRequest("No active Default Price 1 preset configured");
    return { accessMode: "LOCKED", pricePresetId: p1.id, customPrice: null };
  }
  if (source === "PRESET_2") {
    const p2 = activePresets[1];
    if (!p2) throw badRequest("No active Default Price 2 preset configured");
    return { accessMode: "LOCKED", pricePresetId: p2.id, customPrice: null };
  }

  const custom = Number(input.customPrice ?? 0);
  if (!Number.isFinite(custom) || custom <= 0) {
    throw badRequest("Custom price must be greater than 0 VND");
  }
  return {
    accessMode: "LOCKED",
    pricePresetId: null,
    customPrice: Math.round(custom),
  };
}

export const AdminService = {
  async dashboard() {
    const now = new Date();
    const sixMonthsStart = new Date(now.getFullYear(), now.getMonth() - 5, 1);

    const [
      totalUsers,
      activePremGrouped,
      totalMovies,
      totalSeries,
      totalEpisodes,
      totalTransactions,
      revenueAgg,
      topUpAgg,
      monthlyRows,
      unlockGroups,
      recentRows,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.premiumSubscription.groupBy({
        by: ["userId"],
        where: { expirationDate: { gt: now } },
      }),
      prisma.movie.count(),
      prisma.series.count(),
      prisma.episode.count(),
      prisma.walletTransaction.count(),
      // Recognized platform revenue = paid unlocks + Premium subscriptions (DB-side SUM, O(1) memory)
      prisma.walletTransaction.aggregate({
        where: {
          status: "COMPLETED",
          type: {
            in: ["MOVIE_UNLOCK", "EPISODE_UNLOCK", "SUBSCRIPTION_PAYMENT"],
          },
        },
        _sum: { amount: true },
      }),
      prisma.walletTransaction.aggregate({
        where: { status: "COMPLETED", type: "TOP_UP" },
        _sum: { amount: true },
      }),
      prisma.$queryRaw<Array<{ month_start: Date; revenue: bigint | number }>>`
        SELECT date_trunc('month', "createdAt") AS month_start,
               COALESCE(SUM(ABS(amount)), 0)::bigint AS revenue
        FROM wallet_transactions
        WHERE status::text = 'COMPLETED'
          AND type::text IN ('MOVIE_UNLOCK', 'EPISODE_UNLOCK', 'SUBSCRIPTION_PAYMENT')
          AND "createdAt" >= ${sixMonthsStart}
        GROUP BY 1
        ORDER BY 1 ASC
      `,
      prisma.walletTransaction.groupBy({
        by: ["movieId"],
        where: {
          type: "MOVIE_UNLOCK",
          status: "COMPLETED",
          movieId: { not: null },
        },
        _count: { _all: true },
      }),
      prisma.walletTransaction.findMany({
        orderBy: { createdAt: "desc" },
        take: 8,
        include: { user: { select: { name: true, email: true } } },
      }),
    ]);

    const premiumUsers = activePremGrouped.length;
    const totalRevenue = Math.abs(revenueAgg._sum.amount ?? 0);
    const totalTopUps = topUpAgg._sum.amount ?? 0;

    // Group monthly recognized revenue (last 6 months) from at most 6 aggregated rows
    const monthNames = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ];
    const monthBuckets = new Map<string, number>();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const label = `${monthNames[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`;
      monthBuckets.set(label, 0);
    }
    for (const row of monthlyRows) {
      const d = new Date(row.month_start);
      const label = `${monthNames[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`;
      if (monthBuckets.has(label)) {
        monthBuckets.set(label, Number(row.revenue));
      }
    }
    const revenueData = Array.from(monthBuckets.entries()).map(
      ([month, revenue]) => ({ month, revenue }),
    );

    // Top 5 most unlocked movies (combine unlock counts with top popular fallback)
    const unlockCounts = new Map<string, number>();
    for (const g of unlockGroups) {
      if (g.movieId) unlockCounts.set(g.movieId, g._count._all);
    }
    const unlockedIds = Array.from(unlockCounts.keys());
    const [unlockedMovies, popularMovies] = await Promise.all([
      unlockedIds.length > 0
        ? prisma.movie.findMany({
            where: { id: { in: unlockedIds } },
            select: { id: true, title: true, popularity: true },
          })
        : Promise.resolve([]),
      prisma.movie.findMany({
        select: { id: true, title: true, popularity: true },
        orderBy: { popularity: "desc" },
        take: 10,
      }),
    ]);

    const candidateMovies = new Map<
      string,
      { id: string; title: string; popularity: number }
    >();
    for (const m of [...unlockedMovies, ...popularMovies]) {
      candidateMovies.set(m.id, m);
    }

    const topMovies = Array.from(candidateMovies.values())
      .map((m) => ({
        title: m.title,
        unlocks: unlockCounts.get(m.id) ?? 0,
        popularity: m.popularity,
      }))
      .sort((a, b) => b.unlocks - a.unlocks || b.popularity - a.popularity)
      .slice(0, 5)
      .map(({ title, unlocks }) => ({ title, unlocks }));

    const recentTransactions: AdminTxDTO[] = recentRows.map((tx) => ({
      ...mapTxDTO(tx),
      userName: tx.user.name,
      userEmail: tx.user.email,
    }));

    return {
      totalUsers,
      premiumUsers,
      totalMovies,
      totalSeries,
      totalEpisodes,
      totalTransactions,
      totalRevenue,
      totalTopUps,
      revenueData,
      topMovies,
      recentTransactions,
    };
  },

  async listContent(): Promise<{
    movies: MovieDTO[];
    series: SeriesDTO[];
    totalEpisodes: number;
  }> {
    const [movies, series, totalEpisodes, presetSources] = await Promise.all([
      prisma.movie.findMany({
        include: { pricePreset: true },
        orderBy: [{ popularity: "desc" }, { createdAt: "desc" }],
      }),
      prisma.series.findMany({
        include: {
          defaultPricePreset: true,
          seasons: {
            include: {
              defaultPricePreset: true,
              episodes: { include: { pricePreset: true } },
            },
          },
        },
        orderBy: [{ popularity: "desc" }, { createdAt: "desc" }],
      }),
      prisma.episode.count(),
      getPresetSources(),
    ]);

    return {
      movies: movies.map((m) => mapMovie(m, presetSources, "raw")),
      series: series.map((s) => mapSeries(s, presetSources, true)),
      totalEpisodes,
    };
  },

  async createMovie(input: {
    title: string;
    originalTitle?: string | undefined;
    overview: string;
    posterUrl: string;
    backdropUrl?: string | undefined;
    playbackUrl?: string | undefined;
    trailerUrl?: string | undefined;
    genres: string[];
    releaseYear: number;
    runtimeMinutes: number;
    director?: string | undefined;
    cast?: string | undefined;
    voteAverage?: number | undefined;
    accessMode: "FREE" | "LOCKED";
    priceSource?: PriceSourceLabel | undefined;
    customPrice?: number | undefined;
    unlockDurationHours?: number | undefined;
    publicationStatus: "PUBLISHED" | "HIDDEN";
    isFeatured?: boolean | undefined;
  }): Promise<MovieDTO> {
    const priceCols = await resolvePriceColumns({
      accessMode: input.accessMode,
      priceSource: input.priceSource,
      customPrice: input.customPrice,
    });

    const castList = input.cast
      ? input.cast
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
          .map((name) => ({ name, role: "Cast" }))
      : [];

    const created = await prisma.movie.create({
      data: {
        title: input.title.trim(),
        originalTitle: input.originalTitle?.trim() || null,
        overview: input.overview.trim(),
        posterUrl: input.posterUrl,
        backdropUrl: input.backdropUrl || null,
        playbackUrl: input.playbackUrl?.trim() || null,
        trailerYoutubeId: extractYoutubeId(input.trailerUrl),
        genres: input.genres,
        releaseYear: input.releaseYear,
        runtimeMinutes: input.runtimeMinutes,
        director: input.director?.trim() || "Unknown Director",
        cast: castList,
        voteAverage:
          input.voteAverage !== undefined
            ? Math.round(input.voteAverage * 10) / 10
            : 8.0,
        popularity: 85.0,
        isFeatured: input.isFeatured ?? false,
        publicationStatus: input.publicationStatus,
        accessMode: priceCols.accessMode,
        pricePresetId: priceCols.pricePresetId,
        customPrice: priceCols.customPrice,
        unlockDurationHours: input.unlockDurationHours ?? 48,
      },
      include: { pricePreset: true },
    });

    invalidateCatalogCaches();
    const presetSources = await getPresetSources();
    return mapMovie(created, presetSources, "raw");
  },

  async updateMovie(
    id: string,
    input: {
      title?: string | undefined;
      originalTitle?: string | undefined;
      overview?: string | undefined;
      posterUrl?: string | undefined;
      backdropUrl?: string | undefined;
      genres?: string[] | undefined;
      releaseYear?: number | undefined;
      runtimeMinutes?: number | undefined;
      director?: string | undefined;
      cast?: string | undefined;
      voteAverage?: number | undefined;
      publicationStatus?: "PUBLISHED" | "HIDDEN" | undefined;
      playbackUrl?: string | undefined;
      trailerUrl?: string | undefined;
      accessMode?: "FREE" | "LOCKED" | undefined;
      priceSource?: PriceSourceLabel | undefined;
      customPrice?: number | undefined;
      unlockDurationHours?: number | undefined;
      isFeatured?: boolean | undefined;
    },
  ): Promise<MovieDTO> {
    const existing = await prisma.movie.findUnique({ where: { id } });
    if (!existing) throw notFound("Movie not found");

    const nextAccessMode = input.accessMode ?? existing.accessMode;
    const shouldUpdatePricing =
      input.accessMode !== undefined ||
      input.priceSource !== undefined ||
      input.customPrice !== undefined;

    let pricingPatch: {
      accessMode?: "FREE" | "LOCKED";
      pricePresetId?: string | null;
      customPrice?: number | null;
    } = {};

    if (shouldUpdatePricing) {
      if (
        nextAccessMode === "LOCKED" &&
        input.priceSource === undefined &&
        input.customPrice === undefined &&
        (existing.pricePresetId || existing.customPrice)
      ) {
        pricingPatch = { accessMode: "LOCKED" };
      } else {
        pricingPatch = await resolvePriceColumns({
          accessMode: nextAccessMode,
          priceSource: input.priceSource,
          customPrice: input.customPrice,
        });
      }
    }

    const updated = await prisma.movie.update({
      where: { id },
      data: {
        ...(input.title !== undefined ? { title: input.title.trim() } : {}),
        ...(input.originalTitle !== undefined
          ? { originalTitle: input.originalTitle.trim() || null }
          : {}),
        ...(input.overview !== undefined
          ? { overview: input.overview.trim() }
          : {}),
        ...(input.posterUrl !== undefined
          ? { posterUrl: input.posterUrl.trim() }
          : {}),
        ...(input.backdropUrl !== undefined
          ? { backdropUrl: input.backdropUrl.trim() || null }
          : {}),
        ...(input.genres !== undefined ? { genres: input.genres } : {}),
        ...(input.releaseYear !== undefined
          ? { releaseYear: input.releaseYear }
          : {}),
        ...(input.runtimeMinutes !== undefined
          ? { runtimeMinutes: input.runtimeMinutes }
          : {}),
        ...(input.director !== undefined
          ? { director: input.director.trim() || "Unknown Director" }
          : {}),
        ...(input.cast !== undefined
          ? { cast: mergeCastFromString(input.cast, existing.cast) }
          : {}),
        ...(input.voteAverage !== undefined
          ? { voteAverage: Math.round(input.voteAverage * 10) / 10 }
          : {}),
        ...(input.publicationStatus !== undefined
          ? { publicationStatus: input.publicationStatus }
          : {}),
        ...(input.playbackUrl !== undefined
          ? { playbackUrl: input.playbackUrl.trim() || null }
          : {}),
        ...(input.trailerUrl !== undefined
          ? { trailerYoutubeId: extractYoutubeId(input.trailerUrl) }
          : {}),
        ...(input.unlockDurationHours !== undefined
          ? { unlockDurationHours: input.unlockDurationHours }
          : {}),
        ...(input.isFeatured !== undefined
          ? { isFeatured: input.isFeatured }
          : {}),
        ...pricingPatch,
      },
      include: { pricePreset: true },
    });

    // Clean up replaced uploaded media files (old mistaken videos / posters / backdrops)
    const replacedUrls: Array<string | null | undefined> = [];
    if (
      existing.playbackUrl &&
      existing.playbackUrl !== updated.playbackUrl
    ) {
      replacedUrls.push(existing.playbackUrl);
    }
    if (existing.posterUrl && existing.posterUrl !== updated.posterUrl) {
      replacedUrls.push(existing.posterUrl);
    }
    if (
      existing.backdropUrl &&
      existing.backdropUrl !== updated.backdropUrl
    ) {
      replacedUrls.push(existing.backdropUrl);
    }
    if (replacedUrls.length > 0) {
      void cleanupOrphanedMedia(replacedUrls).catch(() => undefined);
    }

    invalidateCatalogCaches();
    const presetSources = await getPresetSources();
    return mapMovie(updated, presetSources, "raw");
  },

  async updateSeries(
    id: string,
    input: {
      publicationStatus?: "PUBLISHED" | "HIDDEN" | undefined;
      defaultAccessMode?: "FREE" | "LOCKED" | undefined;
    },
  ): Promise<SeriesDTO> {
    const existing = await prisma.series.findUnique({
      where: { id },
      include: { seasons: true },
    });
    if (!existing) throw notFound("Series not found");

    let resolvedLockedPresetId: string | null = existing.defaultPricePresetId;
    let resolvedLockedCustomPrice: number | null = existing.defaultCustomPrice;

    if (
      input.defaultAccessMode === "LOCKED" &&
      !resolvedLockedPresetId &&
      resolvedLockedCustomPrice == null
    ) {
      const p1 = await prisma.pricePreset.findFirst({
        where: { isActive: true },
        orderBy: { amount: "asc" },
      });
      if (!p1) {
        throw badRequest("No active Default Price 1 preset configured");
      }
      resolvedLockedPresetId = p1.id;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const nextSeries = await tx.series.update({
        where: { id },
        data: {
          ...(input.publicationStatus !== undefined
            ? { publicationStatus: input.publicationStatus }
            : {}),
          ...(input.defaultAccessMode !== undefined
            ? {
                defaultAccessMode: input.defaultAccessMode,
                defaultPricePresetId:
                  input.defaultAccessMode === "FREE"
                    ? null
                    : resolvedLockedPresetId,
                defaultCustomPrice:
                  input.defaultAccessMode === "FREE"
                    ? null
                    : resolvedLockedCustomPrice,
              }
            : {}),
        },
      });

      // Cascade series-level FREE/LOCKED change to existing seasons so inheriting episodes reflect it immediately
      if (input.defaultAccessMode === "FREE") {
        await tx.season.updateMany({
          where: { seriesId: id },
          data: {
            defaultAccessMode: "FREE",
            defaultPricePresetId: null,
            defaultCustomPrice: null,
          },
        });
      } else if (input.defaultAccessMode === "LOCKED") {
        for (const sn of existing.seasons) {
          const hasSeasonPrice =
            sn.defaultCustomPrice != null || sn.defaultPricePresetId != null;
          await tx.season.update({
            where: { id: sn.id },
            data: {
              defaultAccessMode: "LOCKED",
              ...(hasSeasonPrice
                ? {}
                : {
                    defaultPricePresetId: resolvedLockedPresetId,
                    defaultCustomPrice: resolvedLockedCustomPrice,
                  }),
            },
          });
        }
      }

      return tx.series.findUniqueOrThrow({
        where: { id: nextSeries.id },
        include: {
          defaultPricePreset: true,
          seasons: {
            include: {
              defaultPricePreset: true,
              episodes: { include: { pricePreset: true } },
            },
          },
        },
      });
    });

    const presetSources = await getPresetSources();
    return mapSeries(updated, presetSources, true);
  },

  async updateSeason(
    seasonId: string,
    input: {
      publicationStatus?: "PUBLISHED" | "HIDDEN" | undefined;
      defaultAccessMode: "FREE" | "LOCKED";
      defaultPriceSource?: PriceSourceLabel | undefined;
      defaultCustomPrice?: number | undefined;
      defaultUnlockDurationHours: number;
      applyMode?: "future" | "inheriting" | "all" | undefined;
    },
  ) {
    const season = await prisma.season.findUnique({ where: { id: seasonId } });
    if (!season) throw notFound("Season not found");

    const priceCols = await resolvePriceColumns({
      accessMode: input.defaultAccessMode,
      priceSource: input.defaultPriceSource,
      customPrice: input.defaultCustomPrice,
    });

    await prisma.$transaction(async (tx) => {
      // For applyMode="future": snapshot existing SEASON-inheriting episodes into OVERRIDE
      // with the season's PREVIOUS settings BEFORE mutating the season, so old episodes keep their old price/mode.
      if (input.applyMode === "future") {
        await tx.episode.updateMany({
          where: { seasonId, settingSource: "SEASON" },
          data: {
            settingSource: "OVERRIDE",
            accessMode: season.defaultAccessMode,
            pricePresetId: season.defaultPricePresetId,
            customPrice: season.defaultCustomPrice,
            unlockDurationHours: season.defaultUnlockDurationHours,
          },
        });
      }

      await tx.season.update({
        where: { id: seasonId },
        data: {
          ...(input.publicationStatus !== undefined
            ? { publicationStatus: input.publicationStatus }
            : {}),
          defaultAccessMode: priceCols.accessMode,
          defaultPricePresetId: priceCols.pricePresetId,
          defaultCustomPrice: priceCols.customPrice,
          defaultUnlockDurationHours: input.defaultUnlockDurationHours,
        },
      });

      if (input.applyMode === "all") {
        await tx.episode.updateMany({
          where: { seasonId },
          data: {
            settingSource: "SEASON",
            accessMode: null,
            pricePresetId: null,
            customPrice: null,
            unlockDurationHours: null,
          },
        });
      }
    });
  },

  async updateEpisode(
    episodeId: string,
    input: {
      episodeNumber?: number | undefined;
      title?: string | undefined;
      overview?: string | undefined;
      durationMinutes?: number | undefined;
      thumbnailUrl?: string | undefined;
      playbackUrl?: string | undefined;
      publicationStatus?: "PUBLISHED" | "HIDDEN" | undefined;
      settingSource?: "SEASON" | "OVERRIDE" | undefined;
      accessMode?: "FREE" | "LOCKED" | undefined;
      priceSource?: PriceSourceLabel | undefined;
      customPrice?: number | undefined;
      unlockDurationHours?: number | undefined;
    },
  ): Promise<EpisodeDTO> {
    const existing = await prisma.episode.findUnique({
      where: { id: episodeId },
      include: {
        season: {
          include: {
            defaultPricePreset: true,
            episodes: { include: { pricePreset: true } },
          },
        },
      },
    });
    if (!existing) throw notFound("Episode not found");

    if (
      input.episodeNumber !== undefined &&
      input.episodeNumber !== existing.episodeNumber
    ) {
      const duplicate = await prisma.episode.findUnique({
        where: {
          seasonId_episodeNumber: {
            seasonId: existing.seasonId,
            episodeNumber: input.episodeNumber,
          },
        },
      });
      if (duplicate) {
        throw conflict(
          `Episode ${input.episodeNumber} already exists in "${existing.season.title}"`,
        );
      }
    }

    const hasPricingInput =
      input.accessMode !== undefined ||
      input.priceSource !== undefined ||
      input.customPrice !== undefined ||
      input.unlockDurationHours !== undefined;

    let accessPatch: {
      settingSource?: "SEASON" | "OVERRIDE";
      accessMode?: "FREE" | "LOCKED" | null;
      pricePresetId?: string | null;
      customPrice?: number | null;
      unlockDurationHours?: number | null;
    } = {};

    if (input.settingSource === "SEASON") {
      accessPatch = {
        settingSource: "SEASON",
        accessMode: null,
        pricePresetId: null,
        customPrice: null,
        unlockDurationHours: null,
      };
    } else if (input.settingSource === "OVERRIDE" || hasPricingInput) {
      const effectiveAccessMode =
        input.accessMode ??
        existing.accessMode ??
        existing.season.defaultAccessMode;

      let resolvedPricePresetId: string | null = null;
      let resolvedCustomPrice: number | null = null;

      if (effectiveAccessMode === "LOCKED") {
        const explicitPriceProvided =
          input.priceSource !== undefined || input.customPrice !== undefined;

        if (explicitPriceProvided) {
          const priceCols = await resolvePriceColumns({
            accessMode: "LOCKED",
            priceSource: input.priceSource,
            customPrice: input.customPrice,
          });
          resolvedPricePresetId = priceCols.pricePresetId;
          resolvedCustomPrice = priceCols.customPrice;
        } else if (
          existing.settingSource === "OVERRIDE" &&
          (existing.customPrice != null || existing.pricePresetId != null)
        ) {
          // Preserve existing episode override price when only unlockDurationHours / accessMode was sent
          resolvedPricePresetId = existing.pricePresetId;
          resolvedCustomPrice = existing.customPrice;
        } else if (
          existing.season.defaultCustomPrice != null ||
          existing.season.defaultPricePresetId != null
        ) {
          // Inherit season's configured price when promoting from SEASON to OVERRIDE without explicit price
          resolvedPricePresetId = existing.season.defaultPricePresetId;
          resolvedCustomPrice = existing.season.defaultCustomPrice;
        } else {
          const priceCols = await resolvePriceColumns({ accessMode: "LOCKED" });
          resolvedPricePresetId = priceCols.pricePresetId;
          resolvedCustomPrice = priceCols.customPrice;
        }
      }

      accessPatch = {
        settingSource: "OVERRIDE",
        accessMode: effectiveAccessMode,
        pricePresetId: resolvedPricePresetId,
        customPrice: resolvedCustomPrice,
        unlockDurationHours:
          input.unlockDurationHours ??
          existing.unlockDurationHours ??
          existing.season.defaultUnlockDurationHours,
      };
    }

    const updated = await prisma.episode.update({
      where: { id: episodeId },
      data: {
        ...(input.episodeNumber !== undefined
          ? { episodeNumber: input.episodeNumber }
          : {}),
        ...(input.title !== undefined ? { title: input.title.trim() } : {}),
        ...(input.overview !== undefined
          ? { overview: input.overview.trim() }
          : {}),
        ...(input.durationMinutes !== undefined
          ? { durationMinutes: input.durationMinutes }
          : {}),
        ...(input.thumbnailUrl !== undefined
          ? { thumbnailUrl: input.thumbnailUrl.trim() || null }
          : {}),
        ...(input.playbackUrl !== undefined
          ? { playbackUrl: input.playbackUrl.trim() || null }
          : {}),
        ...(input.publicationStatus !== undefined
          ? { publicationStatus: input.publicationStatus }
          : {}),
        ...accessPatch,
      },
      include: { pricePreset: true },
    });

    const replacedUrls: Array<string | null | undefined> = [];
    if (
      existing.playbackUrl &&
      existing.playbackUrl !== updated.playbackUrl
    ) {
      replacedUrls.push(existing.playbackUrl);
    }
    if (
      existing.thumbnailUrl &&
      existing.thumbnailUrl !== updated.thumbnailUrl
    ) {
      replacedUrls.push(existing.thumbnailUrl);
    }
    if (replacedUrls.length > 0) {
      void cleanupOrphanedMedia(replacedUrls).catch(() => undefined);
    }

    const presetSources = await getPresetSources();
    return mapEpisode(existing.season, updated, presetSources, "raw");
  },

  async createSeries(input: {
    title: string;
    originalTitle?: string | undefined;
    overview: string;
    posterUrl: string;
    backdropUrl?: string | undefined;
    trailerUrl?: string | undefined;
    genres: string[];
    releaseYear: number;
    director?: string | undefined;
    cast?: string | undefined;
    voteAverage?: number | undefined;
    defaultAccessMode: "FREE" | "LOCKED";
    defaultPriceSource?: PriceSourceLabel | undefined;
    defaultCustomPrice?: number | undefined;
    defaultUnlockDurationHours?: number | undefined;
    publicationStatus: "PUBLISHED" | "HIDDEN";
    isFeatured?: boolean | undefined;
    createInitialSeason?: boolean | undefined;
    initialSeasonTitle?: string | undefined;
  }): Promise<SeriesDTO> {
    const priceCols = await resolvePriceColumns({
      accessMode: input.defaultAccessMode,
      priceSource: input.defaultPriceSource,
      customPrice: input.defaultCustomPrice,
    });

    const castList = input.cast
      ? input.cast
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
          .map((name) => ({ name, role: "Cast" }))
      : [];

    const unlockHours = input.defaultUnlockDurationHours ?? 48;
    const shouldCreateSeason = input.createInitialSeason !== false;

    const created = await prisma.series.create({
      data: {
        title: input.title.trim(),
        originalTitle: input.originalTitle?.trim() || null,
        overview: input.overview.trim(),
        posterUrl: input.posterUrl,
        backdropUrl: input.backdropUrl || null,
        trailerYoutubeId: extractYoutubeId(input.trailerUrl),
        genres: input.genres,
        releaseYear: input.releaseYear,
        director: input.director?.trim() || "Unknown Director",
        cast: castList,
        voteAverage:
          input.voteAverage !== undefined
            ? Math.round(input.voteAverage * 10) / 10
            : 8.0,
        popularity: 85.0,
        isFeatured: input.isFeatured ?? false,
        publicationStatus: input.publicationStatus,
        defaultAccessMode: priceCols.accessMode,
        defaultPricePresetId: priceCols.pricePresetId,
        defaultCustomPrice: priceCols.customPrice,
        defaultUnlockDurationHours: unlockHours,
        ...(shouldCreateSeason
          ? {
              seasons: {
                create: {
                  seasonNumber: 1,
                  title: input.initialSeasonTitle?.trim() || "Season 1",
                  publicationStatus: input.publicationStatus,
                  defaultAccessMode: priceCols.accessMode,
                  defaultPricePresetId: priceCols.pricePresetId,
                  defaultCustomPrice: priceCols.customPrice,
                  defaultUnlockDurationHours: unlockHours,
                },
              },
            }
          : {}),
      },
      include: {
        defaultPricePreset: true,
        seasons: {
          include: {
            defaultPricePreset: true,
            episodes: { include: { pricePreset: true } },
          },
        },
      },
    });

    const presetSources = await getPresetSources();
    return mapSeries(created, presetSources, true);
  },

  async createSeason(
    seriesId: string,
    input: {
      seasonNumber: number;
      title: string;
      overview?: string | undefined;
      airDate?: string | undefined;
      publicationStatus: "PUBLISHED" | "HIDDEN";
      defaultAccessMode: "FREE" | "LOCKED";
      defaultPriceSource?: PriceSourceLabel | undefined;
      defaultCustomPrice?: number | undefined;
      defaultUnlockDurationHours: number;
    },
  ): Promise<SeasonDTO> {
    const series = await prisma.series.findUnique({ where: { id: seriesId } });
    if (!series) throw notFound("Series not found");

    const duplicate = await prisma.season.findUnique({
      where: {
        seriesId_seasonNumber: { seriesId, seasonNumber: input.seasonNumber },
      },
    });
    if (duplicate) {
      throw conflict(
        `Season ${input.seasonNumber} already exists for "${series.title}"`,
      );
    }

    const priceCols = await resolvePriceColumns({
      accessMode: input.defaultAccessMode,
      priceSource: input.defaultPriceSource,
      customPrice: input.defaultCustomPrice,
    });

    const parsedAirDate = input.airDate ? new Date(input.airDate) : null;
    const validAirDate =
      parsedAirDate && !Number.isNaN(parsedAirDate.getTime())
        ? parsedAirDate
        : null;

    const created = await prisma.season.create({
      data: {
        seriesId,
        seasonNumber: input.seasonNumber,
        title: input.title.trim(),
        overview: input.overview?.trim() || null,
        airDate: validAirDate,
        publicationStatus: input.publicationStatus,
        defaultAccessMode: priceCols.accessMode,
        defaultPricePresetId: priceCols.pricePresetId,
        defaultCustomPrice: priceCols.customPrice,
        defaultUnlockDurationHours: input.defaultUnlockDurationHours,
      },
      include: {
        defaultPricePreset: true,
        episodes: { include: { pricePreset: true } },
      },
    });

    const presetSources = await getPresetSources();
    return mapSeason(created, presetSources, true);
  },

  async createEpisode(
    seasonId: string,
    input: {
      episodeNumber: number;
      title: string;
      overview: string;
      durationMinutes: number;
      playbackUrl: string;
      thumbnailUrl?: string | undefined;
      publicationStatus: "PUBLISHED" | "HIDDEN";
      settingSource: "SEASON" | "OVERRIDE";
      accessMode?: "FREE" | "LOCKED" | undefined;
      priceSource?: PriceSourceLabel | undefined;
      customPrice?: number | undefined;
      unlockDurationHours?: number | undefined;
    },
  ): Promise<EpisodeDTO> {
    const season = await prisma.season.findUnique({
      where: { id: seasonId },
      include: {
        defaultPricePreset: true,
        episodes: { include: { pricePreset: true } },
      },
    });
    if (!season) throw notFound("Season not found");

    const duplicate = await prisma.episode.findUnique({
      where: {
        seasonId_episodeNumber: {
          seasonId,
          episodeNumber: input.episodeNumber,
        },
      },
    });
    if (duplicate) {
      throw conflict(
        `Episode ${input.episodeNumber} already exists in "${season.title}"`,
      );
    }

    let overrideData: {
      accessMode: "FREE" | "LOCKED" | null;
      pricePresetId: string | null;
      customPrice: number | null;
      unlockDurationHours: number | null;
    } = {
      accessMode: null,
      pricePresetId: null,
      customPrice: null,
      unlockDurationHours: null,
    };

    if (input.settingSource === "OVERRIDE") {
      const priceCols = await resolvePriceColumns({
        accessMode: input.accessMode ?? "FREE",
        priceSource: input.priceSource,
        customPrice: input.customPrice,
      });
      overrideData = {
        accessMode: priceCols.accessMode,
        pricePresetId: priceCols.pricePresetId,
        customPrice: priceCols.customPrice,
        unlockDurationHours: input.unlockDurationHours ?? 24,
      };
    }

    const created = await prisma.episode.create({
      data: {
        seasonId,
        episodeNumber: input.episodeNumber,
        title: input.title.trim(),
        overview: input.overview.trim(),
        durationMinutes: input.durationMinutes,
        playbackUrl: input.playbackUrl.trim(),
        thumbnailUrl: input.thumbnailUrl || null,
        publicationStatus: input.publicationStatus,
        settingSource: input.settingSource,
        ...overrideData,
      },
      include: { pricePreset: true },
    });

    const presetSources = await getPresetSources();
    return mapEpisode(season, created, presetSources, "raw");
  },

  async getPricing() {
    const [presets, plan] = await Promise.all([
      prisma.pricePreset.findMany({ orderBy: { amount: "asc" } }),
      prisma.premiumPlan.findFirst({
        where: { isActive: true },
        orderBy: { durationDays: "asc" },
      }),
    ]);

    return {
      presets: presets.map((p) => ({
        id: p.id,
        name: p.name,
        amount: p.amount,
        isActive: p.isActive,
      })),
      premiumPrice: plan?.price ?? 99000,
    };
  },

  async createPricePreset(input: { name: string; amount: number }) {
    const activeCount = await prisma.pricePreset.count({
      where: { isActive: true },
    });
    if (activeCount >= 2) {
      throw conflict("Maximum of 2 active price presets reached");
    }

    const created = await prisma.pricePreset.create({
      data: {
        name: input.name.trim(),
        amount: Math.round(input.amount),
        isActive: true,
      },
    });

    return {
      id: created.id,
      name: created.name,
      amount: created.amount,
      isActive: created.isActive,
    };
  },

  async updatePricePreset(id: string, input: { name: string; amount: number }) {
    const existing = await prisma.pricePreset.findUnique({ where: { id } });
    if (!existing) throw notFound("Price preset not found");

    const updated = await prisma.pricePreset.update({
      where: { id },
      data: {
        name: input.name.trim(),
        amount: Math.round(input.amount),
      },
    });
    invalidateCatalogCaches();

    return {
      id: updated.id,
      name: updated.name,
      amount: updated.amount,
      isActive: updated.isActive,
    };
  },

  async deletePricePreset(id: string) {
    const existing = await prisma.pricePreset.findUnique({ where: { id } });
    if (!existing) throw notFound("Price preset not found");

    await prisma.$transaction([
      prisma.movie.updateMany({
        where: { pricePresetId: id },
        data: { pricePresetId: null, customPrice: existing.amount },
      }),
      prisma.series.updateMany({
        where: { defaultPricePresetId: id },
        data: { defaultPricePresetId: null, defaultCustomPrice: existing.amount },
      }),
      prisma.season.updateMany({
        where: { defaultPricePresetId: id },
        data: { defaultPricePresetId: null, defaultCustomPrice: existing.amount },
      }),
      prisma.episode.updateMany({
        where: { pricePresetId: id },
        data: { pricePresetId: null, customPrice: existing.amount },
      }),
      prisma.pricePreset.delete({ where: { id } }),
    ]);
    invalidateCatalogCaches();
  },

  async listUsers(): Promise<{ users: UserDTO[] }> {
    const rows = await prisma.user.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        subscriptions: {
          orderBy: { expirationDate: "desc" },
          take: 1,
        },
      },
    });

    const now = new Date();
    const users = rows.map((u) => {
      const latest = u.subscriptions[0];
      const premium: PremiumInfo = !latest
        ? { status: "NONE" }
        : {
            status: latest.expirationDate > now ? "ACTIVE" : "EXPIRED",
            startDate: latest.startDate.toISOString(),
            expirationDate: latest.expirationDate.toISOString(),
          };
      return toUserDTO(u, premium);
    });

    return { users };
  },

  async updateUserStatus(
    adminId: string,
    userId: string,
    accountStatus: "ACTIVE" | "LOCKED",
  ) {
    if (adminId === userId && accountStatus === "LOCKED") {
      throw badRequest("You cannot lock your own admin account");
    }
    const existing = await prisma.user.findUnique({ where: { id: userId } });
    if (!existing) throw notFound("User not found");

    await prisma.user.update({
      where: { id: userId },
      data: { accountStatus },
    });
  },

  async listTransactions(): Promise<{ transactions: AdminTxDTO[] }> {
    const rows = await prisma.walletTransaction.findMany({
      orderBy: { createdAt: "desc" },
      include: { user: { select: { name: true, email: true } } },
    });

    return {
      transactions: rows.map((tx) => ({
        ...mapTxDTO(tx),
        userName: tx.user.name,
        userEmail: tx.user.email,
      })),
    };
  },

  async adjustWallet(
    adminId: string,
    input: {
      userId: string;
      direction: "increase" | "decrease";
      amount: number;
      reason: string;
    },
  ): Promise<AdminTxDTO> {
    return prisma.$transaction(async (tx) => {
      const user = await lockUserWallet(tx, input.userId);

      const signedAmount =
        input.direction === "increase" ? input.amount : -input.amount;
      const balanceBefore = user.walletBalance;
      const balanceAfter = balanceBefore + signedAmount;

      if (balanceAfter < 0) {
        throw badRequest(
          `Adjustment would result in a negative balance (${balanceBefore.toLocaleString("vi-VN")} VND available)`,
        );
      }

      await tx.user.update({
        where: { id: user.id },
        data: { walletBalance: { increment: signedAmount } },
      });

      const created = await tx.walletTransaction.create({
        data: {
          userId: user.id,
          type: "ADMIN_ADJUSTMENT",
          status: "COMPLETED",
          amount: signedAmount,
          balanceBefore,
          balanceAfter,
          reason: input.reason.trim(),
          adminId,
        },
      });

      return {
        ...mapTxDTO(created),
        userName: user.name,
        userEmail: user.email,
      };
    });
  },
};
