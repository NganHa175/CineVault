import { prisma } from "../../config/prisma";
import { conflict, notFound } from "../../utils/httpError";
import { getPresetSources, type PriceSourceLabel } from "../MovieService";
import { mapEpisode, type EpisodeDTO } from "../SeriesService";
import { cleanupOrphanedMedia, resolvePriceColumns } from "./adminMediaHelpers";

export const adminEpisodeService = {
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
    if (existing.playbackUrl && existing.playbackUrl !== updated.playbackUrl) {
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
};
