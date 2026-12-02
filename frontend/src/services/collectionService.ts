import { MOCK_FAVORITES, MOCK_WATCH_HISTORY } from "@/mocks/collections";
import type { Favorite, WatchHistory } from "@/types";

/** Danh sach yeu thich. TODO.API: GET /favorites?userId= */
export async function getFavorites(userId: string): Promise<Favorite[]> {
  return MOCK_FAVORITES.filter((f) => f.userId === userId);
}

/** Lich su xem. TODO.API: GET /history?userId= */
export async function getWatchHistory(userId: string): Promise<WatchHistory[]> {
  return MOCK_WATCH_HISTORY.filter((h) => h.userId === userId);
}