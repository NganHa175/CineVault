import type { Episode, Movie, Season, Series } from "@/types";

export interface ResolvedContent {
  item: Movie | Episode;
  contentType: "MOVIE" | "EPISODE";
  title: string;
  eyebrow: string;
  overview: string;
  image: string;
  playbackUrl?: string;
  durationMinutes: number;
  accessMode: "FREE" | "LOCKED";
  resolvedPrice: number;
  unlockDurationHours: number;
  backHref: string;
  favoriteTargetId: string;
  favoriteTargetType: "MOVIE" | "SERIES";
  voteAverage: number;
  director: string;
  movie?: Movie;
  series?: Series;
  season?: Season;
  nextEpisode?: Episode;
}

export type SubtitleOption = "OFF" | "EN" | "VI";
export type QualityOption = "4K UHD" | "1080p HD" | "720p";
export type PlayerMenu = "subtitles" | "settings" | null;

export interface WatchLocationState {
  autoStart?: boolean;
}

export const PLAYBACK_SPEEDS = [0.75, 1, 1.25, 1.5, 2] as const;
export const QUALITY_OPTIONS: QualityOption[] = ["4K UHD", "1080p HD", "720p"];
export const SUBTITLE_OPTIONS: { value: SubtitleOption; label: string }[] = [
  { value: "OFF", label: "Off" },
  { value: "EN", label: "English" },
  { value: "VI", label: "Tiếng Việt" },
];

// --- Playback tuning -------------------------------------------------------
export const PROGRESS_SAVE_INTERVAL_SECONDS = 10;
export const RESUME_MIN_SECONDS = 5;
export const NEXT_EPISODE_PREFETCH_SECONDS = 45;
export const MAX_STREAM_RECOVERY_ATTEMPTS = 4;
export const STALL_RECOVERY_TIMEOUT_MS = 15_000;
export const RECOVERY_RESET_AFTER_MS = 30_000;
export const MEDIA_TOKEN_REFRESH_MARGIN_MS = 60_000;
export const WATCH_DETAIL_STALE_MS = 5 * 60_000;
export const CONTROLS_HIDE_DELAY_MS = 2_500;
