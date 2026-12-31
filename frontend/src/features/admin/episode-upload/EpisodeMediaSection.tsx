import type { RefObject } from "react";
import { AlertTriangle, Film, Image as ImageIcon, X } from "lucide-react";
import { formatFileSize } from "./episodeUploadUtils";

interface EpisodeMediaSectionProps {
  videoInputRef: RefObject<HTMLInputElement | null>;
  thumbInputRef: RefObject<HTMLInputElement | null>;
  videoFile: File | null;
  thumbFile: File | null;
  isUploading: boolean;
  onSelectVideo: (file: File | null) => void;
  onSelectThumbnail: (file: File | null) => void;
}

export default function EpisodeMediaSection({
  videoInputRef,
  thumbInputRef,
  videoFile,
  thumbFile,
  isUploading,
  onSelectVideo,
  onSelectThumbnail,
}: EpisodeMediaSectionProps) {
  const isMkvOrMov = Boolean(videoFile && /\.(mkv|mov)$/i.test(videoFile.name));

  return (
    <section className="rounded-2xl border border-border bg-card p-6">
      <div className="mb-4 flex items-center gap-2">
        <Film className="h-4 w-4 text-primary" />
        <h2 className="font-bold text-foreground">2. Episode Media</h2>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {/* Video dropzone */}
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const dropped = e.dataTransfer.files?.[0];
            if (dropped) onSelectVideo(dropped);
          }}
          onClick={() => !isUploading && videoInputRef.current?.click()}
          className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-border bg-muted/20 p-5 text-center transition-colors hover:border-primary/50 hover:bg-muted/35"
        >
          <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-primary/15 text-primary">
            <Film className="h-5 w-5" />
          </div>
          <p className="text-sm font-semibold text-foreground">
            Episode Video *
          </p>
          {videoFile ? (
            <div className="mt-1.5 flex items-center gap-2 text-xs text-emerald-400">
              <span className="max-w-[180px] truncate font-medium">
                {videoFile.name}
              </span>
              <span className="text-muted-foreground">
                ({formatFileSize(videoFile.size)})
              </span>
              {!isUploading && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectVideo(null);
                    if (videoInputRef.current) {
                      videoInputRef.current.value = "";
                    }
                  }}
                  className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ) : (
            <p className="mt-1 text-xs text-muted-foreground">
              MP4, WebM, MKV, MOV · Up to 25 GB (chunked)
            </p>
          )}
          <input
            ref={videoInputRef}
            type="file"
            accept="video/mp4,video/webm,video/x-matroska,video/quicktime,.mp4,.mkv,.webm,.mov"
            className="hidden"
            onChange={(e) => onSelectVideo(e.target.files?.[0] ?? null)}
          />
        </div>

        {/* Thumbnail dropzone */}
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const dropped = e.dataTransfer.files?.[0];
            if (dropped) onSelectThumbnail(dropped);
          }}
          onClick={() => !isUploading && thumbInputRef.current?.click()}
          className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-border bg-muted/20 p-5 text-center transition-colors hover:border-primary/50 hover:bg-muted/35"
        >
          <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-muted text-muted-foreground">
            <ImageIcon className="h-5 w-5" />
          </div>
          <p className="text-sm font-semibold text-foreground">
            Episode Thumbnail (Optional)
          </p>
          {thumbFile ? (
            <div className="mt-1.5 flex items-center gap-2 text-xs text-emerald-400">
              <span className="max-w-[180px] truncate font-medium">
                {thumbFile.name}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectThumbnail(null);
                  if (thumbInputRef.current) {
                    thumbInputRef.current.value = "";
                  }
                }}
                className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <p className="mt-1 text-xs text-muted-foreground">
              16:9 JPG/PNG/WebP · Falls back to Series artwork
            </p>
          )}
          <input
            ref={thumbInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
            className="hidden"
            onChange={(e) => onSelectThumbnail(e.target.files?.[0] ?? null)}
          />
        </div>
      </div>

      {isMkvOrMov && (
        <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-400" />
          <span>
            MKV/MOV detected: CineVault will preserve 100% lossless video and
            automatically remux Dolby/DTS audio to browser-compatible MP4 (AAC)
            if FFmpeg is available.
          </span>
        </div>
      )}
    </section>
  );
}
