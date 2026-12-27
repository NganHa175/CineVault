import { apiClient } from "./apiClient";
import type { Episode, Movie, Season, Series } from "@/types";

export interface EpisodeWatchDetail {
  episode: Episode;
  season: Season;
  series: Series;
  nextEpisode?: Episode;
}

export async function getPublishedMovies(params?: {
  q?: string;
  genre?: string;
  sort?: string;
  featured?: boolean;
  limit?: number;
}): Promise<Movie[]> {
  const { data } = await apiClient.get<{ movies: Movie[] }>("/movies", {
    params: { limit: 100, ...params },
  });
  return data.movies;
}

export async function getMovieById(id: string): Promise<Movie | null> {
  const { data } = await apiClient.get<{ movie: Movie }>(`/movies/${id}`);
  return data.movie;
}

export async function getPublishedSeries(params?: {
  q?: string;
  genre?: string;
  limit?: number;
}): Promise<Series[]> {
  const { data } = await apiClient.get<{ series: Series[] }>("/series", {
    params: { limit: 100, ...params },
  });
  return data.series;
}

export async function getSeriesById(id: string): Promise<Series | null> {
  const { data } = await apiClient.get<{ series: Series }>(`/series/${id}`);
  return data.series;
}

export type LeaderboardPeriod = "day" | "week" | "month" | "year" | "all";

export interface LeaderboardItem {
  rank: number;
  movie: Movie;
  hotScore: number;
  views: number;
  favorites: number;
  unlocks: number;
  trendLabel: string;
}

export interface LeaderboardResponse {
  period: LeaderboardPeriod;
  updatedAt: string;
  items: LeaderboardItem[];
}

export async function getMovieLeaderboard(
  period: LeaderboardPeriod = "week",
  limit = 20,
): Promise<LeaderboardResponse> {
  const { data } = await apiClient.get<LeaderboardResponse>(
    "/movies/leaderboard",
    {
      params: { period, limit },
    },
  );
  return data;
}

export async function getEpisodeWatchDetail(
  episodeId: string,
): Promise<EpisodeWatchDetail> {
  const { data } = await apiClient.get<EpisodeWatchDetail>(
    `/series/episodes/${episodeId}`,
  );
  return data;
}
