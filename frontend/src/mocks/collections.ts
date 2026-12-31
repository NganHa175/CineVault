// --- Collections: quyen truy cap, lich su xem, yeu thich (mock) ---
import type { ContentAccess, WatchHistory, Favorite } from "@/types";

export const MOCK_CONTENT_ACCESS: ContentAccess[] = [
  { contentId: "m3", contentType: "MOVIE", userId: "u1", purchasedAt: "2026-09-11T09:15:00Z", expiresAt: "2026-09-13T09:15:00Z", pricePaid: 3000, durationHours: 48 },
  { contentId: "ep4", contentType: "EPISODE", userId: "u1", purchasedAt: "2026-09-11T20:00:00Z", expiresAt: "2026-09-12T20:00:00Z", pricePaid: 3000, durationHours: 24 },
];

export const MOCK_WATCH_HISTORY: WatchHistory[] = [
  { id: "wh1", userId: "u1", contentId: "m2", contentType: "MOVIE", contentTitle: "Labyrinth of Glass", posterUrl: "", progressSeconds: 4320, totalSeconds: 8880, lastWatchedAt: "2026-09-12T21:00:00Z" },
  { id: "wh2", userId: "u1", contentId: "ep1", contentType: "EPISODE", contentTitle: "The Boy Who Vanished", posterUrl: "", progressSeconds: 1800, totalSeconds: 2940, lastWatchedAt: "2026-09-11T19:30:00Z", episodeInfo: { seriesTitle: "Signal from Pinewood", season: 1, episode: 1 } },
  { id: "wh3", userId: "u1", contentId: "m7", contentType: "MOVIE", contentTitle: "Roar of the Red River", posterUrl: "", progressSeconds: 10620, totalSeconds: 11220, lastWatchedAt: "2026-09-10T23:00:00Z" },
  { id: "wh4", userId: "u2", contentId: "m1", contentType: "MOVIE", contentTitle: "Whisper of the Cedar Grove", posterUrl: "", progressSeconds: 9000, totalSeconds: 9000, lastWatchedAt: "2026-09-09T18:00:00Z" },
];

export const MOCK_FAVORITES: Favorite[] = [
  { id: "fav1", userId: "u1", contentId: "m1", contentType: "MOVIE", title: "Whisper of the Cedar Grove", posterUrl: "", addedAt: "2026-09-08T10:00:00Z" },
  { id: "fav2", userId: "u1", contentId: "s1", contentType: "SERIES", title: "Signal from Pinewood", posterUrl: "", addedAt: "2026-09-07T15:00:00Z" },
  { id: "fav3", userId: "u1", contentId: "m2", contentType: "MOVIE", title: "Labyrinth of Glass", posterUrl: "", addedAt: "2026-09-05T09:00:00Z" },
  { id: "fav4", userId: "u2", contentId: "m6", contentType: "MOVIE", title: "Aegis: Shattered Sky", posterUrl: "", addedAt: "2026-09-01T11:00:00Z" },
];
