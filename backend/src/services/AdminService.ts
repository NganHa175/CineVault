// AdminService — dashboard metrics, content CRUD, pricing presets, user lock, and wallet adjustments
import { prisma } from "../config/prisma";
import { badRequest, conflict, notFound } from "../utils/httpError";
import { lockUserWallet } from "../utils/walletLock";
import { toUserDTO, type PremiumInfo, type UserDTO } from "./AuthService";
import {
  getPresetSources,
  mapMovie,
  type MovieDTO,
  type PriceSourceLabel,
} from "./MovieService";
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
    const [
      totalUsers,
      activePremGrouped,
      totalMovies,
      totalSeries,
      totalEpisodes,
      transactions,
      movies,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.premiumSubscription.groupBy({
        by: ["userId"],
        where: { expirationDate: { gt: now } },
      }),
      prisma.movie.count(),
      prisma.series.count(),
      prisma.episode.count(),
      prisma.walletTransaction.findMany({
        orderBy: { createdAt: "desc" },
        include: { user: { select: { name: true, email: true } } },
      }),
      prisma.movie.findMany({
        select: { id: true, title: true, popularity: true },
        orderBy: { popularity: "desc" },
        take: 10,
      }),
    ]);

    const premiumUsers = activePremGrouped.length;
    const totalTransactions = transactions.length;
    const totalRevenue = transactions
      .filter((t) => t.type === "TOP_UP" && t.status === "COMPLETED")
      .reduce((sum, t) => sum + t.amount, 0);

    // Group monthly top-up volume (last 6 months)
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
    for (const tx of transactions) {
      if (tx.type === "TOP_UP" && tx.status === "COMPLETED") {
        const d = tx.createdAt;
        const label = `${monthNames[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`;
        if (monthBuckets.has(label)) {
          monthBuckets.set(label, (monthBuckets.get(label) ?? 0) + tx.amount);
        }
      }
    }
    const revenueData = Array.from(monthBuckets.entries()).map(
      ([month, revenue]) => ({ month, revenue }),
    );

    // Count movie unlocks per movie
    const unlockCounts = new Map<string, number>();
    for (const tx of transactions) {
      if (
        tx.type === "MOVIE_UNLOCK" &&
        tx.status === "COMPLETED" &&
        tx.movieId
      ) {
        unlockCounts.set(tx.movieId, (unlockCounts.get(tx.movieId) ?? 0) + 1);
      }
    }
    const topMovies = movies
      .map((m) => ({
        title: m.title,
        unlocks: unlockCounts.get(m.id) ?? 0,
        popularity: m.popularity,
      }))
      .sort((a, b) => b.unlocks - a.unlocks || b.popularity - a.popularity)
      .slice(0, 5)
      .map(({ title, unlocks }) => ({ title, unlocks }));

    const recentTransactions: AdminTxDTO[] = transactions
      .slice(0, 8)
      .map((tx) => ({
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
        voteAverage: 8.0,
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

    const presetSources = await getPresetSources();
    return mapMovie(created, presetSources, "raw");
  },

  async updateMovie(
    id: string,
    input: {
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
    const existing = await prisma.series.findUnique({ where: { id } });
    if (!existing) throw notFound("Series not found");

    let presetPatch: { defaultPricePresetId?: string | null } = {};
    if (
      input.defaultAccessMode === "LOCKED" &&
      !existing.defaultPricePresetId &&
      !existing.defaultCustomPrice
    ) {
      const p1 = await prisma.pricePreset.findFirst({
        where: { isActive: true },
        orderBy: { amount: "asc" },
      });
      if (p1) presetPatch = { defaultPricePresetId: p1.id };
    }

    const updated = await prisma.series.update({
      where: { id },
      data: {
        ...(input.publicationStatus !== undefined
          ? { publicationStatus: input.publicationStatus }
          : {}),
        ...(input.defaultAccessMode !== undefined
          ? { defaultAccessMode: input.defaultAccessMode }
          : {}),
        ...presetPatch,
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
      publicationStatus: "PUBLISHED" | "HIDDEN";
      accessMode: "FREE" | "LOCKED";
      priceSource?: PriceSourceLabel | undefined;
      customPrice?: number | undefined;
      unlockDurationHours: number;
      playbackUrl?: string | undefined;
    },
  ) {
    const ep = await prisma.episode.findUnique({ where: { id: episodeId } });
    if (!ep) throw notFound("Episode not found");

    const priceCols = await resolvePriceColumns({
      accessMode: input.accessMode,
      priceSource: input.priceSource,
      customPrice: input.customPrice,
    });

    await prisma.episode.update({
      where: { id: episodeId },
      data: {
        publicationStatus: input.publicationStatus,
        settingSource: "OVERRIDE",
        accessMode: priceCols.accessMode,
        pricePresetId: priceCols.pricePresetId,
        customPrice: priceCols.customPrice,
        unlockDurationHours: input.unlockDurationHours,
        ...(input.playbackUrl !== undefined
          ? { playbackUrl: input.playbackUrl.trim() || null }
          : {}),
      },
    });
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
        voteAverage: 8.0,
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
