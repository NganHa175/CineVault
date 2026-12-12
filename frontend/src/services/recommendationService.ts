import { apiClient } from "./apiClient";
import type { Movie } from "@/types";

export interface FeatureSimilarityBreakdown {
  description: number;
  keywords: number;
  genres: number;
  director: number;
  cast: number;
}

export interface SimilarMovieItem {
  movie: Movie;
  similarityScore: number;
  distance: number;
  breakdown: FeatureSimilarityBreakdown;
  matchedReasons: string[];
}

export interface PersonalizedRecommendationItem {
  movie: Movie;
  matchScore: number;
  reason: string;
  basedOnTitle?: string;
}

export type PopularityClassCode = "SDH" | "SH" | "H" | "AA" | "A" | "F";

export interface PopularityPrediction {
  predictedRating: number;
  popularityClass: PopularityClassCode;
  popularityLabel: string;
  similarMovies: SimilarMovieItem[];
}

export async function getRecommendedMovies(
  limit = 10,
): Promise<PersonalizedRecommendationItem[]> {
  const { data } = await apiClient.get<{
    recommendations: PersonalizedRecommendationItem[];
  }>("/movies/recommendations", { params: { limit } });
  return data.recommendations;
}

export async function getSimilarMovies(
  movieId: string,
  limit = 8,
): Promise<SimilarMovieItem[]> {
  const { data } = await apiClient.get<{ similar: SimilarMovieItem[] }>(
    `/movies/${movieId}/similar`,
    { params: { limit } },
  );
  return data.similar;
}

export async function predictUpcomingMovieApi(input: {
  title: string;
  overview: string;
  genres: string[];
  director?: string;
  cast?: string;
}): Promise<PopularityPrediction> {
  const { data } = await apiClient.post<PopularityPrediction>(
    "/admin/movies/predict",
    input,
  );
  return data;
}
