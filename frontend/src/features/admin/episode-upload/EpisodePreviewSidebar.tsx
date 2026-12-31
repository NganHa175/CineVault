import { Link } from "react-router";
import { Clock, Lock, Play, Tv, Unlock, Upload } from "lucide-react";
import Button from "@/components/ui/Button";
import type {
  AccessMode,
  EpisodeSettingSource,
  Season,
  Series,
} from "@/types";

interface EpisodePreviewSidebarProps {
  previewImage: string;
  activeSeries?: Series;
  activeSeason?: Season;
  episodeNumber: string;
  title: string;
  durationMinutes: string;
  effectiveAccessMode: AccessMode;
  resolvedPrice: number;
  effectiveUnlockHours: number;
  settingSource: EpisodeSettingSource;
  isUploading: boolean;
  isPaused: boolean;
  onUpload: () => void;
}

export default function EpisodePreviewSidebar({
  previewImage,
  activeSeries,
  activeSeason,
  episodeNumber,
  title,
  durationMinutes,
  effectiveAccessMode,
  resolvedPrice,
  effectiveUnlockHours,
  settingSource,
  isUploading,
  isPaused,
  onUpload,
}: EpisodePreviewSidebarProps) {
  return (
    <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
      <div className="overflow-hidden rounded-2xl border border-border bg-card">
        <div className="relative aspect-video bg-muted">
          {previewImage ? (
            <img
              src={previewImage}
              alt="Episode preview"
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-muted-foreground">
              <Tv className="h-8 w-8 opacity-40" />
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent" />
          <div className="absolute left-3 top-3 flex items-center gap-1.5">
            <span className="rounded-md bg-primary px-2 py-0.5 text-[11px] font-bold text-white">
              S{activeSeason?.seasonNumber ?? 1} · E{episodeNumber}
            </span>
            <span className="rounded-md bg-black/60 px-2 py-0.5 text-[11px] font-semibold text-white/90 backdrop-blur">
              {effectiveAccessMode === "FREE" ? "FREE" : "LOCKED"}
            </span>
          </div>
          <div className="absolute bottom-3 left-3 right-3">
            <p className="truncate text-[11px] font-semibold uppercase tracking-wider text-white/70">
              {activeSeries?.title ?? "Select a Series"}
            </p>
            <p className="truncate text-sm font-bold text-white">
              {title.trim() || `Episode ${episodeNumber}`}
            </p>
          </div>
        </div>

        <div className="space-y-3 p-4 text-xs">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5" /> Duration
            </span>
            <span className="font-semibold text-foreground">
              {durationMinutes ? `${durationMinutes} min` : "—"}
            </span>
          </div>
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="flex items-center gap-1.5">
              {effectiveAccessMode === "LOCKED" ? (
                <Lock className="h-3.5 w-3.5 text-amber-400" />
              ) : (
                <Unlock className="h-3.5 w-3.5 text-emerald-400" />
              )}
              Price
            </span>
            <span className="font-semibold text-foreground">
              {effectiveAccessMode === "FREE"
                ? "Free"
                : `${resolvedPrice.toLocaleString("vi-VN")} VND / ${effectiveUnlockHours}h`}
            </span>
          </div>
          <div className="flex items-center justify-between text-muted-foreground">
            <span>Pricing Rule</span>
            <span className="font-semibold text-foreground">
              {settingSource === "SEASON"
                ? "Inherited from Season"
                : "Episode Override"}
            </span>
          </div>

          <div className="space-y-2 border-t border-border pt-3">
            <Button
              className="w-full"
              onClick={onUpload}
              disabled={isUploading || !activeSeason}
            >
              {isPaused ? (
                <>
                  <Play className="h-4 w-4" /> Resume Episode Upload
                </>
              ) : (
                <>
                  <Upload className="h-4 w-4" /> Upload Episode
                </>
              )}
            </Button>

            {activeSeries && activeSeason && (
              <Link
                to={`/admin/series/${activeSeries.id}/seasons/${activeSeason.id}`}
                className="block w-full rounded-xl border border-border bg-muted/30 py-2 text-center text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                Manage Season Episodes ({activeSeason.episodes.length})
              </Link>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}
