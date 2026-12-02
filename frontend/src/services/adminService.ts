import { MOCK_MOVIES, MOCK_SERIES } from "@/mocks/movies";
import { MOCK_USERS } from "@/mocks/users";
import { MOCK_PRICE_PRESETS, PREMIUM_PRICE } from "@/mocks/pricing";
import { MOCK_TRANSACTIONS } from "@/mocks/wallet";
import type { Movie, PricePreset, Series, User, WalletTransaction } from "@/types";

export interface ContentOverview {
  movies: Movie[];
  series: Series[];
  totalEpisodes: number;
}

/** Du lieu cho trang Content Management. TODO.API: GET /admin/content */
export async function getContentOverview(): Promise<ContentOverview> {
  const totalEpisodes = MOCK_SERIES.reduce(
    (sum, s) => sum + s.seasons.reduce((epSum, season) => epSum + season.episodes.length, 0),
    0
  );
  return { movies: MOCK_MOVIES, series: MOCK_SERIES, totalEpisodes };
}

/** TODO.API: GET /admin/users */
export async function getAllUsers(): Promise<User[]> {
  return MOCK_USERS;
}

/** TODO.API: GET /admin/transactions */
export async function getAllTransactions(): Promise<WalletTransaction[]> {
  return MOCK_TRANSACTIONS;
}

/** Preset gia mac dinh + gia Premium. TODO.API: GET /admin/pricing */
export async function getPricingSettings(): Promise<{ presets: PricePreset[]; premiumPrice: number }> {
  return { presets: MOCK_PRICE_PRESETS, premiumPrice: PREMIUM_PRICE };
}