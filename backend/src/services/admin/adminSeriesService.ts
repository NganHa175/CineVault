import { prisma } from "../../config/prisma";
import { badRequest, conflict, notFound } from "../../utils/httpError";
import { getPresetSources, type PriceSourceLabel } from "../MovieService";
import {
  mapSeason,
  mapSeries,
  type SeasonDTO,
  type SeriesDTO,
} from "../SeriesService";
import { extractYoutubeId, resolvePriceColumns } from "./adminMediaHelpers";

export const adminSeriesService = {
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
};
