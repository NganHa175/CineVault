import { apiClient } from "./apiClient";
import type { Movie } from "@/types";

export async function getRecommendedMovies(): Promise<Movie[]> {
  const { data } = await apiClient.get<{ movies: Movie[] }>(
    "/movies/recommendations",
  );
  return data.movies;
}
