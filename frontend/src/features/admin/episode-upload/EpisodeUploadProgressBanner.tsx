import { Pause, Play, WifiOff, X } from "lucide-react";
import { formatEta, type ChunkUploadProgress } from "@/lib/chunkedUpload";
import { formatFileSize } from "./episodeUploadUtils";

interface EpisodeUploadProgressBannerProps {
  isUploading: boolean;
  isPaused: boolean;
  uploadProgress: number;
  chunkStatus: ChunkUploadProgress | null;
  onPause: () => void;
  onResume: () => void;
  onCancel: () => void;
}

export default function EpisodeUploadProgressBanner({
  isUploading,
  isPaused,
  uploadProgress,
  chunkStatus,
  onPause,
  onResume,
  onCancel,
}: EpisodeUploadProgressBannerProps) {
  return (
    <div className="mb-6 rounded-2xl border border-primary/30 bg-primary/5 p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm">
        <div className="flex items-center gap-2 font-semibold text-foreground">
          {chunkStatus?.phase === "retrying" ? (
            <WifiOff className="h-4 w-4 animate-pulse text-amber-400" />
          ) : (
            <span
              className={`h-2 w-2 rounded-full ${
                isPaused ? "bg-amber-400" : "animate-pulse bg-primary"
              }`}
            />
          )}
          <span>
            {isPaused
              ? "Episode upload paused — progress saved on server"
              : (chunkStatus?.statusMessage ??
                "Uploading episode video in 10 MB lossless chunks")}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="font-bold text-primary">{uploadProgress}%</span>
          {isUploading && chunkStatus?.phase !== "assembling" && (
            <button
              type="button"
              onClick={onPause}
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-semibold text-foreground hover:bg-muted"
            >
              <Pause className="h-3 w-3" /> Pause
            </button>
          )}
          {isPaused && (
            <button
              type="button"
              onClick={onResume}
              className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700"
            >
              <Play className="h-3 w-3" /> Resume
            </button>
          )}
          {chunkStatus?.phase !== "assembling" && (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-semibold text-red-400 hover:bg-muted"
            >
              <X className="h-3 w-3" /> Cancel
            </button>
          )}
        </div>
      </div>

      <div className="h-2 overflow-hidden rounded-full bg-muted">
        <div
          className={`h-full rounded-full transition-all duration-300 ${
            isPaused ? "bg-amber-400" : "bg-primary"
          }`}
          style={{ width: `${uploadProgress}%` }}
        />
      </div>

      {chunkStatus && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>
            Chunk {chunkStatus.completedChunks}/{chunkStatus.totalChunks} (
            {formatFileSize(chunkStatus.uploadedBytes)} /{" "}
            {formatFileSize(chunkStatus.totalBytes)})
          </span>
          {isUploading && chunkStatus.speedMBps > 0 && (
            <span>
              {chunkStatus.speedMBps.toFixed(1)} MB/s
              {formatEta(chunkStatus.etaSeconds)
                ? ` · ${formatEta(chunkStatus.etaSeconds)}`
                : ""}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
