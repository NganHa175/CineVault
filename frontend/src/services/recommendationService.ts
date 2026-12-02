import { MOCK_MOVIES } from "@/mocks/movies";
import { MOCK_FAVORITES, MOCK_WATCH_HISTORY } from "@/mocks/collections";
import type { Movie, Recommendation } from "@/types";

/**
 * De xuat tuong tu (cung the loai, khong ke phim cu).
 * TODO.API: GET /movies/:id/similar
 */
export async function getSimilarMovies(movie: Movie): Promise<Movie[]> {
  return MOCK_MOVIES
    .filter((m) => m.id !== movie.id && m.publicationStatus === "PUBLISHED")
    .map((m) => ({ m, common: m.genres.filter((g) => movie.genres.includes(g)).length }))
    .filter((x) => x.common > 0)
    .sort((x, y) => y.common - x.common)
    .slice(0, 8)
    .map((x) => x.m);
}

/**
 * De xuat cho ban dua tren the loai phim da xem/da thich, uu tien phim chua xem.
 * Spec muc 15: frontend chi hien ket qua, thuat toan thuc o backend.
 * TODO.API: GET /recommendations?userId=
 */
export async function getRecommendationsFor(userId: string): Promise<Recommendation[]> {
  const watchedIds = MOCK_WATCH_HISTORY.filter((h) => h.userId === userId).map((h) => h.contentId);
  const favoriteGenres = new Set<string>();
  for (const fav of MOCK_FAVORITES.filter((f) => f.userId === userId)) {
    const m = MOCK_MOVIES.find((movie) => movie.id === fav.contentId);
    if (m) m.genres.forEach((g) => favoriteGenres.add(g));
  }
  return MOCK_MOVIES
    .filter((m) => m.publicationStatus === "PUBLISHED" && !watchedIds.includes(m.id))
    .map((m) => ({
      contentId: m.id,
      contentType: "MOVIE" as const,
      title: m.title,
      posterUrl: m.posterUrl,
      score: m.genres.filter((g) => favoriteGenres.has(g)).length + m.popularity / 1000,
      reason: "Popular right now",
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 8);
}