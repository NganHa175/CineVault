import { ALL_GENRES, MOCK_MOVIES, MOCK_SERIES } from "@/mocks/movies";
import type { Movie, Series } from "@/types";

/** Lay danh sach phim da xuat ban. TODO.API: GET /movies */
export async function getPublishedMovies(): Promise<Movie[]> {
  return MOCK_MOVIES.filter((m) => m.publicationStatus === "PUBLISHED");
}

export async function getMovieById(id: string): Promise<Movie | null> {
  return MOCK_MOVIES.find((m) => m.id === id) ?? null;
}

/** TODO.API: GET /series */
export async function getPublishedSeries(): Promise<Series[]> {
  return MOCK_SERIES.filter((s) => s.publicationStatus === "PUBLISHED");
}

export async function getSeriesById(id: string): Promise<Series | null> {
  return MOCK_SERIES.find((s) => s.id === id) ?? null;
}

export async function getAllGenres(): Promise<string[]> {
  return ALL_GENRES;
}