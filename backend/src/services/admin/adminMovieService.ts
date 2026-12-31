import { prisma } from "../../config/prisma";
import { notFound } from "../../utils/httpError";
import {
  getPresetSources,
  mapMovie,
  type MovieDTO,
  type PriceSourceLabel,
} from "../MovieService";
import { mapSeries, type SeriesDTO } from "../SeriesService";
import {
  cleanupOrphanedMedia,
  extractYoutubeId,
  invalidateCatalogCaches,
  mergeCastFromString,
  resolvePriceColumns,
} from "./adminMediaHelpers";

export const adminMovieService = {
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
    if (existing.playbackUrl && existing.playbackUrl !== updated.playbackUrl) {
      replacedUrls.push(existing.playbackUrl);
    }
    if (existing.posterUrl && existing.posterUrl !== updated.posterUrl) {
      replacedUrls.push(existing.posterUrl);
    }
    if (existing.backdropUrl && existing.backdropUrl !== updated.backdropUrl) {
      replacedUrls.push(existing.backdropUrl);
    }
    if (replacedUrls.length > 0) {
      void cleanupOrphanedMedia(replacedUrls).catch(() => undefined);
    }

    invalidateCatalogCaches();
    const presetSources = await getPresetSources();
    return mapMovie(updated, presetSources, "raw");
  },
};
