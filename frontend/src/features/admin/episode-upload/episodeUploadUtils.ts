import type {
  AccessMode,
  EpisodeSettingSource,
  PricePreset,
  PriceSource,
  PublicationStatus,
  Season,
} from "@/types";

export const GENRE_OPTIONS = [
  "Action",
  "Adventure",
  "Animation",
  "Comedy",
  "Crime",
  "Documentary",
  "Drama",
  "Fantasy",
  "Horror",
  "Mystery",
  "Romance",
  "SciFi",
  "Thriller",
];

export interface EpisodeFormState {
  title: string;
  overview: string;
  durationMinutes: string;
  publicationStatus: PublicationStatus;
  settingSource: EpisodeSettingSource;
  accessMode: AccessMode;
  priceSource: PriceSource;
  customPrice: string;
  unlockDurationHours: string;
}

export function formatFileSize(bytes: number) {
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function readVideoDurationMinutes(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      const minutes =
        Number.isFinite(video.duration) && video.duration > 0
          ? Math.max(1, Math.round(video.duration / 60))
          : null;
      URL.revokeObjectURL(url);
      resolve(minutes);
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    video.src = url;
  });
}

export function resolveSeasonPrice(
  season: Season | undefined,
  presets: PricePreset[],
) {
  if (!season || season.defaultAccessMode === "FREE") return 0;
  if (season.defaultPriceSource === "PRESET_1") return presets[0]?.amount ?? 0;
  if (season.defaultPriceSource === "PRESET_2") return presets[1]?.amount ?? 0;
  return season.defaultCustomPrice ?? 0;
}

export function nextEpisodeNumberFor(season: Season | undefined): string {
  if (!season || season.episodes.length === 0) return "1";
  const maxEp = season.episodes.reduce(
    (max, ep) => Math.max(max, ep.episodeNumber),
    0,
  );
  return String(maxEp + 1);
}
