// CollectionService — Favorites and Watch History backed by PostgreSQL
import { prisma } from "../config/prisma";
import { AccessService } from "./AccessService";
import { invalidateUserRecommendationCache } from "./RecommendationService";
import { notFound } from "../utils/httpError";
import { normalizeMediaUrl } from "../utils/mediaUrl";

export interface FavoriteDTO {
  id: string;
  userId: string;
  contentId: string;
  contentType: "MOVIE" | "SERIES";
  title: string;
  posterUrl: string;
  addedAt: string;
}

export interface WatchHistoryDTO {
  id: string;
  userId: string;
  contentId: string;
  contentType: "MOVIE" | "EPISODE";
  contentTitle: string;
  posterUrl: string;
  progressSeconds: number;
  totalSeconds: number;
  lastWatchedAt: string;
  episodeInfo?:
    | { seriesTitle: string; season: number; episode: number }
    | undefined;
}

export const CollectionService = {
  async listFavorites(userId: string): Promise<{ favorites: FavoriteDTO[] }> {
    const rows = await prisma.favorite.findMany({
      where: { userId },
      orderBy: { addedAt: "desc" },
      include: {
        movie: { select: { id: true, title: true, posterUrl: true, publicationStatus: true } },
        series: { select: { id: true, title: true, posterUrl: true, publicationStatus: true } },
      },
    });

    const favorites: FavoriteDTO[] = [];
    for (const row of rows) {
      if (row.movie && row.movie.publicationStatus === "PUBLISHED") {
        favorites.push({
          id: row.id,
          userId: row.userId,
          contentId: row.movie.id,
          contentType: "MOVIE",
          title: row.movie.title,
          posterUrl: normalizeMediaUrl(row.movie.posterUrl) ?? row.movie.posterUrl,
          addedAt: row.addedAt.toISOString(),
        });
      } else if (row.series && row.series.publicationStatus === "PUBLISHED") {
        favorites.push({
          id: row.id,
          userId: row.userId,
          contentId: row.series.id,
          contentType: "SERIES",
          title: row.series.title,
          posterUrl: normalizeMediaUrl(row.series.posterUrl) ?? row.series.posterUrl,
          addedAt: row.addedAt.toISOString(),
        });
      }
    }

    return { favorites };
  },

  async toggleFavorite(
    userId: string,
    input: { contentType: "MOVIE" | "SERIES"; contentId: string },
  ): Promise<{ favorited: boolean; favorite?: FavoriteDTO | undefined }> {
    if (input.contentType === "MOVIE") {
      const movie = await prisma.movie.findUnique({
        where: { id: input.contentId },
        select: { id: true, title: true, posterUrl: true, publicationStatus: true },
      });
      if (!movie || movie.publicationStatus !== "PUBLISHED") {
        throw notFound("Movie not found");
      }

      const existing = await prisma.favorite.findUnique({
        where: { userId_movieId: { userId, movieId: movie.id } },
      });
      if (existing) {
        await prisma.favorite.delete({ where: { id: existing.id } });
        invalidateUserRecommendationCache(userId);
        return { favorited: false };
      }

      const created = await prisma.favorite.create({
        data: { userId, movieId: movie.id },
      });
      invalidateUserRecommendationCache(userId);
      return {
        favorited: true,
        favorite: {
          id: created.id,
          userId,
          contentId: movie.id,
          contentType: "MOVIE",
          title: movie.title,
          posterUrl: normalizeMediaUrl(movie.posterUrl) ?? movie.posterUrl,
          addedAt: created.addedAt.toISOString(),
        },
      };
    }

    const series = await prisma.series.findUnique({
      where: { id: input.contentId },
      select: { id: true, title: true, posterUrl: true, publicationStatus: true },
    });
    if (!series || series.publicationStatus !== "PUBLISHED") {
      throw notFound("Series not found");
    }

    const existing = await prisma.favorite.findUnique({
      where: { userId_seriesId: { userId, seriesId: series.id } },
    });
    if (existing) {
      await prisma.favorite.delete({ where: { id: existing.id } });
      return { favorited: false };
    }

    const created = await prisma.favorite.create({
      data: { userId, seriesId: series.id },
    });
    return {
      favorited: true,
      favorite: {
        id: created.id,
        userId,
        contentId: series.id,
        contentType: "SERIES",
        title: series.title,
        posterUrl: normalizeMediaUrl(series.posterUrl) ?? series.posterUrl,
        addedAt: created.addedAt.toISOString(),
      },
    };
  },

  async removeFavorite(userId: string, id: string): Promise<void> {
    const existing = await prisma.favorite.findUnique({ where: { id } });
    if (!existing || existing.userId !== userId) {
      throw notFound("Favorite item not found");
    }
    await prisma.favorite.delete({ where: { id } });
    invalidateUserRecommendationCache(userId);
  },

  async listHistory(userId: string): Promise<{ history: WatchHistoryDTO[] }> {
    const [rows, activeAccesses] = await Promise.all([
      prisma.watchHistory.findMany({
        where: { userId },
        orderBy: { lastWatchedAt: "desc" },
        include: {
          movie: {
            select: {
              id: true,
              title: true,
              posterUrl: true,
              backdropUrl: true,
              publicationStatus: true,
            },
          },
          episode: {
            select: {
              id: true,
              title: true,
              episodeNumber: true,
              thumbnailUrl: true,
              publicationStatus: true,
              season: {
                select: {
                  seasonNumber: true,
                  publicationStatus: true,
                  series: {
                    select: {
                      id: true,
                      title: true,
                      posterUrl: true,
                      publicationStatus: true,
                    },
                  },
                },
              },
            },
          },
        },
      }),
      prisma.contentAccess.findMany({
        where: { userId, expiresAt: { gt: new Date() } },
        select: { movieId: true, episodeId: true },
      }),
    ]);

    const rentedMovieIds = new Set(
      activeAccesses.map((a) => a.movieId).filter((id): id is string => Boolean(id)),
    );
    const rentedEpisodeIds = new Set(
      activeAccesses.map((a) => a.episodeId).filter((id): id is string => Boolean(id)),
    );

    const history: WatchHistoryDTO[] = [];
    for (const row of rows) {
      if (
        row.movie &&
        (row.movie.publicationStatus === "PUBLISHED" ||
          rentedMovieIds.has(row.movie.id))
      ) {
        history.push({
          id: row.id,
          userId: row.userId,
          contentId: row.movie.id,
          contentType: "MOVIE",
          contentTitle: row.movie.title,
          posterUrl:
            normalizeMediaUrl(row.movie.backdropUrl ?? row.movie.posterUrl) ??
            row.movie.posterUrl,
          progressSeconds: row.progressSeconds,
          totalSeconds: row.totalSeconds,
          lastWatchedAt: row.lastWatchedAt.toISOString(),
        });
      } else if (
        row.episode &&
        ((row.episode.publicationStatus === "PUBLISHED" &&
          row.episode.season.publicationStatus === "PUBLISHED" &&
          row.episode.season.series.publicationStatus === "PUBLISHED") ||
          rentedEpisodeIds.has(row.episode.id))
      ) {
        const ep = row.episode;
        history.push({
          id: row.id,
          userId: row.userId,
          contentId: ep.id,
          contentType: "EPISODE",
          contentTitle: ep.title,
          posterUrl:
            normalizeMediaUrl(ep.thumbnailUrl ?? ep.season.series.posterUrl) ??
            ep.season.series.posterUrl,
          progressSeconds: row.progressSeconds,
          totalSeconds: row.totalSeconds,
          lastWatchedAt: row.lastWatchedAt.toISOString(),
          episodeInfo: {
            seriesTitle: ep.season.series.title,
            season: ep.season.seasonNumber,
            episode: ep.episodeNumber,
          },
        });
      }
    }

    return { history };
  },

  async upsertHistory(
    userId: string,
    input: {
      contentType: "MOVIE" | "EPISODE";
      contentId: string;
      progressSeconds: number;
      totalSeconds: number;
    },
  ): Promise<void> {
    const progressSeconds = Math.max(0, Math.round(input.progressSeconds));
    const totalSeconds = Math.max(
      progressSeconds,
      Math.round(input.totalSeconds),
    );

    if (input.contentType === "MOVIE") {
      const movie = await prisma.movie.findUnique({
        where: { id: input.contentId },
        select: { id: true, publicationStatus: true },
      });
      if (!movie) {
        throw notFound("Movie not found");
      }
      if (movie.publicationStatus !== "PUBLISHED") {
        const access = await AccessService.findActiveAccess(userId, {
          movieId: movie.id,
        });
        if (!access) {
          throw notFound("Movie not found");
        }
      }
      await prisma.watchHistory.upsert({
        where: { userId_movieId: { userId, movieId: input.contentId } },
        create: {
          userId,
          movieId: input.contentId,
          progressSeconds,
          totalSeconds,
        },
        update: {
          progressSeconds,
          totalSeconds,
          lastWatchedAt: new Date(),
        },
      });
      invalidateUserRecommendationCache(userId);
      return;
    }

    const ep = await prisma.episode.findUnique({
      where: { id: input.contentId },
      select: {
        id: true,
        publicationStatus: true,
        season: {
          select: {
            publicationStatus: true,
            series: { select: { publicationStatus: true } },
          },
        },
      },
    });
    if (!ep) {
      throw notFound("Episode not found");
    }
    const epPublished =
      ep.publicationStatus === "PUBLISHED" &&
      ep.season.publicationStatus === "PUBLISHED" &&
      ep.season.series.publicationStatus === "PUBLISHED";
    if (!epPublished) {
      const access = await AccessService.findActiveAccess(userId, {
        episodeId: ep.id,
      });
      if (!access) {
        throw notFound("Episode not found");
      }
    }

    await prisma.watchHistory.upsert({
      where: { userId_episodeId: { userId, episodeId: input.contentId } },
      create: {
        userId,
        episodeId: input.contentId,
        progressSeconds,
        totalSeconds,
      },
      update: {
        progressSeconds,
        totalSeconds,
        lastWatchedAt: new Date(),
      },
    });
  },

  async removeHistoryItem(userId: string, id: string): Promise<void> {
    const existing = await prisma.watchHistory.findUnique({ where: { id } });
    if (!existing || existing.userId !== userId) {
      throw notFound("History item not found");
    }
    await prisma.watchHistory.delete({ where: { id } });
    invalidateUserRecommendationCache(userId);
  },

  async clearHistory(userId: string): Promise<void> {
    await prisma.watchHistory.deleteMany({ where: { userId } });
    invalidateUserRecommendationCache(userId);
  },
};
