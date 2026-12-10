import { apiClient } from "./apiClient";
import type { Favorite, WatchHistory } from "@/types";

export async function getFavorites(): Promise<Favorite[]> {
  const { data } = await apiClient.get<{ favorites: Favorite[] }>(
    "/collections/favorites",
  );
  return data.favorites;
}

export async function toggleFavoriteApi(
  contentType: "MOVIE" | "SERIES",
  contentId: string,
): Promise<{ favorited: boolean; favorite?: Favorite }> {
  const { data } = await apiClient.post<{
    favorited: boolean;
    favorite?: Favorite;
  }>("/collections/favorites/toggle", { contentType, contentId });
  return data;
}

export async function removeFavoriteApi(id: string): Promise<void> {
  await apiClient.delete(`/collections/favorites/${id}`);
}

export async function getWatchHistory(): Promise<WatchHistory[]> {
  const { data } = await apiClient.get<{ history: WatchHistory[] }>(
    "/collections/history",
  );
  return data.history;
}

export async function saveWatchProgressApi(input: {
  contentType: "MOVIE" | "EPISODE";
  contentId: string;
  progressSeconds: number;
  totalSeconds: number;
}): Promise<void> {
  await apiClient.put("/collections/history", input);
}

export async function removeHistoryItemApi(id: string): Promise<void> {
  await apiClient.delete(`/collections/history/${id}`);
}

export async function clearWatchHistoryApi(): Promise<void> {
  await apiClient.delete("/collections/history");
}
