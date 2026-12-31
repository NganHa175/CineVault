import { apiClient } from "./apiClient";
import type {
  AccessMode,
  Episode,
  EpisodeSettingSource,
  Movie,
  PricePreset,
  PriceSource,
  PublicationStatus,
  Season,
  Series,
  User,
  WalletTransaction,
} from "@/types";

export interface AdminTransaction extends WalletTransaction {
  userName?: string;
  userEmail?: string;
  isRefunded?: boolean;
}

export interface PaginatedAdminTransactions {
  transactions: AdminTransaction[];
  pagination: {
    total: number;
    page: number;
    limit: number;
  };
}

export interface DashboardData {
  totalUsers: number;
  premiumUsers: number;
  totalMovies: number;
  totalSeries: number;
  totalEpisodes: number;
  totalTransactions: number;
  totalRevenue: number;
  totalTopUps?: number;
  revenueData: { month: string; revenue: number }[];
  topMovies: { title: string; unlocks: number }[];
  recentTransactions: AdminTransaction[];
}

export interface ContentOverview {
  movies: Movie[];
  series: Series[];
  totalEpisodes: number;
}

export async function getAdminDashboard(): Promise<DashboardData> {
  const { data } = await apiClient.get<DashboardData>("/admin/dashboard");
  return data;
}

export async function getContentOverview(): Promise<ContentOverview> {
  const { data } = await apiClient.get<ContentOverview>("/admin/content");
  return data;
}

export async function createMovieApi(input: {
  title: string;
  originalTitle?: string;
  overview: string;
  posterUrl: string;
  backdropUrl?: string;
  playbackUrl?: string;
  trailerUrl?: string;
  genres: string[];
  releaseYear: number;
  runtimeMinutes: number;
  director?: string;
  cast?: string;
  accessMode: AccessMode;
  priceSource?: PriceSource;
  customPrice?: number;
  unlockDurationHours?: number;
  publicationStatus: PublicationStatus;
  isFeatured?: boolean;
}): Promise<Movie> {
  const { data } = await apiClient.post<{ movie: Movie }>(
    "/admin/movies",
    input,
  );
  return data.movie;
}

export async function uploadMovieApi(
  formData: FormData,
  onProgress?: (percent: number) => void,
): Promise<Movie> {
  const { data } = await apiClient.post<{ movie: Movie }>(
    "/admin/movies/upload",
    formData,
    {
      timeout: 0,
      headers: { "Content-Type": undefined },
      onUploadProgress: (evt) => {
        if (!onProgress || !evt.total) return;
        const pct = Math.min(99, Math.round((evt.loaded / evt.total) * 100));
        onProgress(pct);
      },
    },
  );
  return data.movie;
}

export async function uploadMovieVideoApi(
  movieId: string,
  videoFile: File,
  onProgress?: (percent: number) => void,
): Promise<Movie> {
  const formData = new FormData();
  formData.append("video", videoFile);
  const { data } = await apiClient.post<{ movie: Movie }>(
    `/admin/movies/${movieId}/video`,
    formData,
    {
      timeout: 0,
      headers: { "Content-Type": undefined },
      onUploadProgress: (evt) => {
        if (!onProgress || !evt.total) return;
        const pct = Math.min(99, Math.round((evt.loaded / evt.total) * 100));
        onProgress(pct);
      },
    },
  );
  return data.movie;
}

export interface UpdateMovieInput {
  title?: string;
  originalTitle?: string;
  overview?: string;
  posterUrl?: string;
  backdropUrl?: string;
  clearBackdrop?: boolean;
  genres?: string[];
  releaseYear?: number;
  runtimeMinutes?: number;
  director?: string;
  cast?: string;
  voteAverage?: number;
  publicationStatus?: PublicationStatus;
  playbackUrl?: string;
  trailerUrl?: string;
  accessMode?: AccessMode;
  priceSource?: PriceSource;
  customPrice?: number;
  unlockDurationHours?: number;
  isFeatured?: boolean;
}

export async function updateMovieApi(
  id: string,
  input: UpdateMovieInput | FormData,
): Promise<Movie> {
  const isFormData = input instanceof FormData;
  const { data } = await apiClient.patch<{ movie: Movie }>(
    `/admin/movies/${id}`,
    input,
    isFormData
      ? { timeout: 0, headers: { "Content-Type": undefined } }
      : undefined,
  );
  return data.movie;
}

export async function updateSeriesApi(
  id: string,
  input: {
    publicationStatus?: PublicationStatus;
    defaultAccessMode?: AccessMode;
  },
): Promise<Series> {
  const { data } = await apiClient.patch<{ series: Series }>(
    `/admin/series/${id}`,
    input,
  );
  return data.series;
}

export async function updateSeasonApi(
  seasonId: string,
  input: {
    publicationStatus?: PublicationStatus;
    defaultAccessMode: AccessMode;
    defaultPriceSource?: PriceSource;
    defaultCustomPrice?: number;
    defaultUnlockDurationHours: number;
    applyMode?: "future" | "inheriting" | "all";
  },
): Promise<void> {
  await apiClient.patch(`/admin/seasons/${seasonId}`, input);
}

export interface UpdateEpisodeInput {
  episodeNumber?: number;
  title?: string;
  overview?: string;
  durationMinutes?: number;
  thumbnailUrl?: string;
  clearThumbnail?: boolean;
  playbackUrl?: string;
  publicationStatus?: PublicationStatus;
  settingSource?: EpisodeSettingSource;
  accessMode?: AccessMode;
  priceSource?: PriceSource;
  customPrice?: number;
  unlockDurationHours?: number;
}

export async function updateEpisodeApi(
  episodeId: string,
  input: UpdateEpisodeInput | FormData,
): Promise<Episode> {
  const isFormData = input instanceof FormData;
  const { data } = await apiClient.patch<{ episode: Episode }>(
    `/admin/episodes/${episodeId}`,
    input,
    isFormData
      ? { timeout: 0, headers: { "Content-Type": undefined } }
      : undefined,
  );
  return data.episode;
}

export async function uploadSeriesApi(formData: FormData): Promise<Series> {
  const { data } = await apiClient.post<{ series: Series }>(
    "/admin/series/upload",
    formData,
    {
      timeout: 0,
      headers: { "Content-Type": undefined },
    },
  );
  return data.series;
}

export async function createSeasonApi(
  seriesId: string,
  input: {
    seasonNumber: number;
    title: string;
    overview?: string;
    airDate?: string;
    publicationStatus: PublicationStatus;
    defaultAccessMode: AccessMode;
    defaultPriceSource?: PriceSource;
    defaultCustomPrice?: number;
    defaultUnlockDurationHours: number;
  },
): Promise<Season> {
  const { data } = await apiClient.post<{ season: Season }>(
    `/admin/series/${seriesId}/seasons`,
    input,
  );
  return data.season;
}

export async function uploadEpisodeApi(
  seasonId: string,
  formData: FormData,
): Promise<Episode> {
  const { data } = await apiClient.post<{ episode: Episode }>(
    `/admin/seasons/${seasonId}/episodes/upload`,
    formData,
    {
      timeout: 0,
      headers: { "Content-Type": undefined },
    },
  );
  return data.episode;
}

export async function getPricingSettings(): Promise<{
  presets: PricePreset[];
  premiumPrice: number;
}> {
  const { data } = await apiClient.get<{
    presets: PricePreset[];
    premiumPrice: number;
  }>("/admin/pricing");
  return data;
}

export async function createPricePresetApi(input: {
  name: string;
  amount: number;
}): Promise<PricePreset> {
  const { data } = await apiClient.post<{ preset: PricePreset }>(
    "/admin/pricing/presets",
    input,
  );
  return data.preset;
}

export async function updatePricePresetApi(
  id: string,
  input: { name: string; amount: number },
): Promise<PricePreset> {
  const { data } = await apiClient.patch<{ preset: PricePreset }>(
    `/admin/pricing/presets/${id}`,
    input,
  );
  return data.preset;
}

export async function deletePricePresetApi(id: string): Promise<void> {
  await apiClient.delete(`/admin/pricing/presets/${id}`);
}

export async function getAllUsers(): Promise<User[]> {
  const { data } = await apiClient.get<{ users: User[] }>("/admin/users");
  return data.users;
}

export interface UpdateUserStatusResponse {
  message: string;
  accountStatus: "ACTIVE" | "LOCKED";
  banReason: string | null;
  bannedAt: string | null;
  forcedLogoutSessions: number;
}

export async function updateUserStatusApi(
  userId: string,
  accountStatus: "ACTIVE" | "LOCKED",
  reason?: string,
): Promise<UpdateUserStatusResponse> {
  const { data } = await apiClient.patch<UpdateUserStatusResponse>(
    `/admin/users/${userId}/status`,
    {
      accountStatus,
      ...(reason !== undefined ? { reason } : {}),
    },
  );
  return data;
}

export async function getAllTransactions(): Promise<AdminTransaction[]> {
  const { data } = await apiClient.get<{ transactions: AdminTransaction[] }>(
    "/admin/transactions",
  );
  return data.transactions;
}

export async function getAdminTransactionsPage(params: {
  page?: number;
  limit?: number;
  type?: string;
  status?: string;
  q?: string;
}): Promise<PaginatedAdminTransactions> {
  const { data } = await apiClient.get<PaginatedAdminTransactions>(
    "/admin/transactions",
    {
      params: {
        page: params.page ?? 1,
        limit: params.limit ?? 20,
        ...(params.type ? { type: params.type } : {}),
        ...(params.status ? { status: params.status } : {}),
        ...(params.q?.trim() ? { q: params.q.trim() } : {}),
      },
    },
  );
  return data;
}

export async function refundTransactionApi(
  transactionId: string,
  reason: string,
): Promise<AdminTransaction> {
  const { data } = await apiClient.post<{
    message: string;
    transaction: AdminTransaction;
  }>(`/admin/transactions/${transactionId}/refund`, { reason });
  return data.transaction;
}

export interface ImdbLookupResult {
  imdbId: string;
  imdbUrl: string;
  title: string;
  releaseYear?: number;
  runtimeMinutes?: number;
  imdbRating?: number;
  imdbVotes?: string;
  metascore?: number;
  genres: string[];
  director?: string;
  cast?: string;
  overview?: string;
  posterUrl?: string;
}

export async function lookupImdbApi(input: {
  imdbId?: string;
  title?: string;
  year?: number;
  type?: "movie" | "series";
}): Promise<ImdbLookupResult> {
  const { data } = await apiClient.get<ImdbLookupResult>("/admin/imdb/lookup", {
    params: {
      ...(input.imdbId?.trim() ? { imdbId: input.imdbId.trim() } : {}),
      ...(input.title?.trim() ? { title: input.title.trim() } : {}),
      ...(input.year ? { year: input.year } : {}),
      ...(input.type ? { type: input.type } : {}),
    },
  });
  return data;
}

export async function adjustUserWalletApi(input: {
  userId: string;
  direction: "increase" | "decrease";
  amount: number;
  reason: string;
}): Promise<AdminTransaction> {
  const { data } = await apiClient.post<{ transaction: AdminTransaction }>(
    "/admin/transactions/adjust",
    input,
  );
  return data.transaction;
}
