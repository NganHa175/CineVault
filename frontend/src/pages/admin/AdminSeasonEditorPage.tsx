import { useEffect, useRef, useState, type DragEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  Edit,
  Eye,
  EyeOff,
  FileVideo,
  Film,
  Image as ImageIcon,
  Lock,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
  Unlock,
  Upload,
  WifiOff,
  X,
} from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import Button from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { AdminEditorSkeleton } from "@/components/ui/Skeleton";
import {
  buildFileFingerprint,
  cancelChunkUploadSession,
  formatEta,
  uploadVideoInChunks,
  UploadAbortedError,
  type ChunkUploadProgress,
} from "@/lib/chunkedUpload";
import { resolveMediaUrl } from "@/lib/mediaUrl";
import { getErrorMessage } from "@/services/apiClient";
import {
  getContentOverview,
  getPricingSettings,
  updateEpisodeApi,
  updateSeasonApi,
} from "@/services/adminService";
import type {
  AccessMode,
  Episode,
  EpisodeSettingSource,
  PricePreset,
  PriceSource,
  PublicationStatus,
  Season,
  Series,
} from "@/types";

const inputClass =
  "w-full rounded-xl border border-border bg-muted px-3.5 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary/60 focus:outline-none focus:ring-2 focus:ring-primary/10";

function formatFileSize(bytes: number) {
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function readVideoDurationMinutes(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      const mins =
        Number.isFinite(video.duration) && video.duration > 0
          ? Math.max(1, Math.round(video.duration / 60))
          : null;
      URL.revokeObjectURL(url);
      resolve(mins);
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    video.src = url;
  });
}

function getReadableVideoLabel(playbackUrl?: string): string {
  const trimmed = (playbackUrl ?? "").trim();
  if (!trimmed) return "";
  const cleanPath = trimmed.split("?")[0] ?? trimmed;
  const parts = cleanPath.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? cleanPath;
}

function EpisodeEditorModal({
  episode,
  season,
  activePresets,
  onClose,
  onSaved,
}: {
  episode: Episode;
  season: Season;
  activePresets: PricePreset[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const videoInputRef = useRef<HTMLInputElement>(null);
  const thumbInputRef = useRef<HTMLInputElement>(null);

  const [videoDragging, setVideoDragging] = useState(false);
  const [thumbDragging, setThumbDragging] = useState(false);

  const [stagedVideoFile, setStagedVideoFile] = useState<File | null>(null);
  const completedVideoRef = useRef<{
    fingerprint: string;
    playbackUrl: string;
  } | null>(null);
  const activeUploadIdRef = useRef<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const abortReasonRef = useRef<"paused" | "cancelled">("paused");

  const [videoUploading, setVideoUploading] = useState(false);
  const [videoPaused, setVideoPaused] = useState(false);
  const [videoUploadPct, setVideoUploadPct] = useState(0);
  const [videoChunkInfo, setVideoChunkInfo] =
    useState<ChunkUploadProgress | null>(null);

  const [thumbnailFile, setThumbnailFile] = useState<File | null>(null);
  const [thumbnailPreview, setThumbnailPreview] = useState("");
  const thumbnailPreviewRef = useRef("");
  const [clearThumbnail, setClearThumbnail] = useState(false);

  const [form, setForm] = useState({
    episodeNumber: String(episode.episodeNumber),
    title: episode.title,
    overview: episode.overview,
    durationMinutes: String(episode.durationMinutes),
    thumbnailUrl: episode.thumbnailUrl ?? "",
    playbackUrl: episode.playbackUrl ?? "",
    publicationStatus: episode.publicationStatus as PublicationStatus,
    settingSource: episode.settingSource as EpisodeSettingSource,
    accessMode: episode.accessMode as AccessMode,
    priceSource: episode.priceSource as PriceSource,
    customPrice: String(episode.customPrice ?? ""),
    unlockDurationHours: String(episode.unlockDurationHours || 24),
  });

  useEffect(() => {
    thumbnailPreviewRef.current = thumbnailPreview;
  }, [thumbnailPreview]);

  useEffect(() => {
    return () => {
      abortReasonRef.current = "paused";
      abortControllerRef.current?.abort();
      if (thumbnailPreviewRef.current) {
        URL.revokeObjectURL(thumbnailPreviewRef.current);
      }
    };
  }, []);

  function resolvedOverridePrice() {
    if (form.priceSource === "PRESET_1") return activePresets[0]?.amount ?? 0;
    if (form.priceSource === "PRESET_2") return activePresets[1]?.amount ?? 0;
    return Number(form.customPrice) || 0;
  }

  function resolvedSeasonPrice() {
    if (season.defaultPriceSource === "PRESET_1") {
      return activePresets[0]?.amount ?? 0;
    }
    if (season.defaultPriceSource === "PRESET_2") {
      return activePresets[1]?.amount ?? 0;
    }
    return season.defaultCustomPrice ?? 0;
  }

  function handleSelectThumbnail(file: File | null) {
    setThumbnailFile(file);
    if (file) setClearThumbnail(false);
    setThumbnailPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return file ? URL.createObjectURL(file) : "";
    });
  }

  function handleStageVideo(file: File | null) {
    if (!file) {
      setStagedVideoFile(null);
      completedVideoRef.current = null;
      setVideoPaused(false);
      setVideoUploadPct(0);
      setVideoChunkInfo(null);
      return;
    }
    setStagedVideoFile(file);
    completedVideoRef.current = null;
    setVideoPaused(false);
    setVideoUploadPct(0);
    setVideoChunkInfo(null);

    void readVideoDurationMinutes(file).then((mins) => {
      if (mins) {
        setForm((current) => ({ ...current, durationMinutes: String(mins) }));
        toast.info(`Detected replacement video duration: ${mins} min`);
      }
    });
  }

  function handlePauseUpload() {
    abortReasonRef.current = "paused";
    abortControllerRef.current?.abort();
  }

  async function handleCancelUpload() {
    abortReasonRef.current = "cancelled";
    abortControllerRef.current?.abort();
    const id = activeUploadIdRef.current;
    activeUploadIdRef.current = null;
    completedVideoRef.current = null;
    setStagedVideoFile(null);
    setVideoUploading(false);
    setVideoPaused(false);
    setVideoUploadPct(0);
    setVideoChunkInfo(null);
    if (id) {
      await cancelChunkUploadSession(id).catch(() => undefined);
    }
    toast.info("Episode video upload cancelled and temporary chunks cleared");
  }

  async function uploadStagedVideo(file: File): Promise<string> {
    const fingerprint = buildFileFingerprint(file);
    if (completedVideoRef.current?.fingerprint === fingerprint) {
      return completedVideoRef.current.playbackUrl;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    abortReasonRef.current = "paused";
    setVideoUploading(true);
    setVideoPaused(false);
    setVideoUploadPct((prev) => Math.max(prev, 1));

    const { playbackUrl } = await uploadVideoInChunks(file, {
      signal: controller.signal,
      abortReasonRef,
      onSessionReady: (id) => {
        activeUploadIdRef.current = id;
      },
      onProgress: (info) => {
        setVideoChunkInfo(info);
        setVideoUploadPct(info.percent);
      },
    });

    activeUploadIdRef.current = null;
    completedVideoRef.current = { fingerprint, playbackUrl };
    setVideoUploading(false);
    setVideoPaused(false);
    setVideoUploadPct(100);
    return playbackUrl;
  }

  async function handleReplaceVideoNow() {
    if (!stagedVideoFile) return;
    try {
      const playbackUrl = await uploadStagedVideo(stagedVideoFile);
      const parsedDuration = Number(form.durationMinutes);
      const updated = await updateEpisodeApi(episode.id, {
        playbackUrl,
        ...(Number.isFinite(parsedDuration) && parsedDuration >= 1
          ? { durationMinutes: Math.round(parsedDuration) }
          : {}),
      });
      setForm((current) => ({
        ...current,
        playbackUrl: updated.playbackUrl ?? playbackUrl,
        durationMinutes: String(updated.durationMinutes),
      }));
      setStagedVideoFile(null);
      completedVideoRef.current = null;
      setVideoUploadPct(0);
      setVideoChunkInfo(null);
      onSaved();
      toast.success(
        "Replacement episode video uploaded (100% lossless) and attached!",
      );
    } catch (err) {
      if (err instanceof UploadAbortedError && err.reason === "paused") {
        setVideoUploading(false);
        setVideoPaused(true);
        toast.info("Upload paused — click Resume to continue");
        return;
      }
      if (err instanceof UploadAbortedError && err.reason === "cancelled") {
        return;
      }
      setVideoUploading(false);
      setVideoPaused(true);
      toast.error(
        `${getErrorMessage(err, "Video upload interrupted")} — click Resume to continue`,
      );
    }
  }

  function validate(): string | null {
    const epNum = Number(form.episodeNumber);
    if (!Number.isInteger(epNum) || epNum < 1) {
      return "Episode number must be at least 1";
    }
    if (!form.title.trim()) return "Episode title is required";
    if (!form.overview.trim()) return "Episode description is required";
    const dur = Number(form.durationMinutes);
    if (!Number.isFinite(dur) || dur < 1) {
      return "Duration must be at least 1 minute";
    }
    if (
      form.settingSource === "OVERRIDE" &&
      form.accessMode === "LOCKED" &&
      resolvedOverridePrice() <= 0
    ) {
      return "Set a valid price for locked episodes";
    }
    return null;
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      let nextPlaybackUrl = form.playbackUrl;
      if (stagedVideoFile) {
        nextPlaybackUrl = await uploadStagedVideo(stagedVideoFile);
      }

      const epNum = Math.round(Number(form.episodeNumber));
      const durMins = Math.round(Number(form.durationMinutes));
      const unlockHours = Math.max(1, Number(form.unlockDurationHours) || 24);
      const customPrice =
        form.priceSource === "CUSTOM"
          ? Number(form.customPrice) || 0
          : undefined;

      if (thumbnailFile) {
        const formData = new FormData();
        formData.append("thumbnail", thumbnailFile);
        formData.append("episodeNumber", String(epNum));
        formData.append("title", form.title.trim());
        formData.append("overview", form.overview.trim());
        formData.append("durationMinutes", String(durMins));
        formData.append("playbackUrl", nextPlaybackUrl.trim());
        formData.append("publicationStatus", form.publicationStatus);
        formData.append("settingSource", form.settingSource);
        if (form.settingSource === "OVERRIDE") {
          formData.append("accessMode", form.accessMode);
          formData.append("priceSource", form.priceSource);
          if (customPrice !== undefined) {
            formData.append("customPrice", String(customPrice));
          }
          formData.append("unlockDurationHours", String(unlockHours));
        }
        return updateEpisodeApi(episode.id, formData);
      }

      return updateEpisodeApi(episode.id, {
        episodeNumber: epNum,
        title: form.title.trim(),
        overview: form.overview.trim(),
        durationMinutes: durMins,
        thumbnailUrl: clearThumbnail ? "" : form.thumbnailUrl.trim(),
        clearThumbnail,
        playbackUrl: nextPlaybackUrl.trim(),
        publicationStatus: form.publicationStatus,
        settingSource: form.settingSource,
        ...(form.settingSource === "OVERRIDE"
          ? {
              accessMode: form.accessMode,
              priceSource: form.priceSource,
              customPrice,
              unlockDurationHours: unlockHours,
            }
          : {}),
      });
    },
    onSuccess: (updated) => {
      setStagedVideoFile(null);
      completedVideoRef.current = null;
      toast.success(`Saved Episode ${updated.episodeNumber}: "${updated.title}"`);
      onSaved();
      onClose();
    },
    onError: (err) => {
      if (err instanceof UploadAbortedError && err.reason === "paused") {
        setVideoUploading(false);
        setVideoPaused(true);
        toast.info("Upload paused — click Resume to continue");
        return;
      }
      if (err instanceof UploadAbortedError && err.reason === "cancelled") {
        return;
      }
      if (stagedVideoFile) {
        setVideoUploading(false);
        setVideoPaused(true);
      }
      toast.error(getErrorMessage(err));
    },
  });

  function handleSave() {
    const error = validate();
    if (error) {
      toast.error(error);
      return;
    }
    saveMutation.mutate();
  }

  function handleRequestClose() {
    if (videoUploading || saveMutation.isPending) {
      toast.info("Pause or cancel the active upload before closing");
      return;
    }
    onClose();
  }

  const isBusy = videoUploading || saveMutation.isPending;
  const currentVideoLabel = getReadableVideoLabel(form.playbackUrl);
  const displayedThumbnail = thumbnailPreview
    ? thumbnailPreview
    : clearThumbnail
      ? ""
      : (resolveMediaUrl(form.thumbnailUrl) ?? form.thumbnailUrl);

  return (
    <Modal
      open
      onClose={handleRequestClose}
      title={`Edit Episode ${episode.episodeNumber} · ${episode.title}`}
      size="xl"
      className="max-h-[90vh] overflow-y-auto"
    >
      <div className="space-y-5">
        {/* 1. Episode Video Replacement */}
        <div className="space-y-3 rounded-xl border border-border bg-muted/25 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-foreground">
              <FileVideo className="h-4 w-4 text-primary" /> Episode Video
            </span>
            {form.playbackUrl.trim() ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-400">
                <Check className="h-3 w-3" />
                <span className="max-w-[220px] truncate font-mono">
                  {currentVideoLabel}
                </span>
              </span>
            ) : (
              <span className="inline-flex items-center rounded-full border border-amber-500/25 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-amber-400">
                No video attached
              </span>
            )}
          </div>

          {stagedVideoFile ? (
            <div className="overflow-hidden rounded-xl border border-primary/40 bg-primary/5">
              <div className="flex flex-wrap items-center gap-3 px-3.5 py-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
                  <FileVideo className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-bold text-foreground">
                    {stagedVideoFile.name}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {formatFileSize(stagedVideoFile.size)} · 10 MB lossless
                    chunks
                  </p>
                </div>
                {!videoUploading && !videoPaused && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleReplaceVideoNow()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-red-700"
                    >
                      <RefreshCw className="h-3 w-3" /> Upload & Replace Now
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStageVideo(null)}
                      className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2 py-1.5 text-xs text-muted-foreground hover:text-red-400"
                    >
                      <X className="h-3 w-3" /> Clear
                    </button>
                  </div>
                )}
              </div>

              {(videoUploading || videoPaused) && (
                <div className="border-t border-primary/20 px-3.5 py-2.5">
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                      {videoChunkInfo?.phase === "retrying" && (
                        <WifiOff className="h-3.5 w-3.5 animate-pulse text-amber-400" />
                      )}
                      {videoPaused
                        ? "Upload paused"
                        : (videoChunkInfo?.statusMessage ??
                          `Uploading ${videoUploadPct}%`)}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold text-primary">
                        {videoUploadPct}%
                      </span>
                      {videoUploading &&
                        videoChunkInfo?.phase !== "assembling" && (
                          <button
                            type="button"
                            onClick={handlePauseUpload}
                            className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-0.5 text-[11px] font-semibold text-foreground hover:bg-muted"
                          >
                            <Pause className="h-3 w-3" /> Pause
                          </button>
                        )}
                      {videoPaused && (
                        <button
                          type="button"
                          onClick={() => void handleReplaceVideoNow()}
                          className="inline-flex items-center gap-1 rounded-md bg-primary px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-red-700"
                        >
                          <Play className="h-3 w-3" /> Resume
                        </button>
                      )}
                      {videoChunkInfo?.phase !== "assembling" && (
                        <button
                          type="button"
                          onClick={() => void handleCancelUpload()}
                          className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-0.5 text-[11px] font-semibold text-red-400 hover:bg-muted"
                        >
                          <X className="h-3 w-3" /> Cancel
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        videoPaused ? "bg-amber-400" : "bg-primary"
                      }`}
                      style={{ width: `${videoUploadPct}%` }}
                    />
                  </div>
                  {videoChunkInfo && (
                    <div className="mt-1.5 flex items-center justify-between text-[11px] text-muted-foreground">
                      <span>
                        {formatFileSize(videoChunkInfo.uploadedBytes)} /{" "}
                        {formatFileSize(videoChunkInfo.totalBytes)} · Chunk{" "}
                        {videoChunkInfo.completedChunks}/
                        {videoChunkInfo.totalChunks}
                      </span>
                      {videoUploading && videoChunkInfo.speedMBps > 0 && (
                        <span>
                          {videoChunkInfo.speedMBps} MB/s
                          {videoChunkInfo.etaSeconds
                            ? ` · ${formatEta(videoChunkInfo.etaSeconds)}`
                            : ""}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => videoInputRef.current?.click()}
              onDragEnter={(event) => {
                event.preventDefault();
                if (!isBusy) setVideoDragging(true);
              }}
              onDragOver={(event) => event.preventDefault()}
              onDragLeave={() => setVideoDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setVideoDragging(false);
                if (isBusy) return;
                const dropped = event.dataTransfer.files[0];
                if (dropped) handleStageVideo(dropped);
              }}
              className={`flex w-full items-center justify-center gap-3 rounded-xl border border-dashed px-4 py-4 text-left transition-colors disabled:opacity-50 ${
                videoDragging
                  ? "border-primary bg-primary/10"
                  : "border-border bg-card/60 hover:border-primary/50 hover:bg-muted/60"
              }`}
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Upload className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-foreground">
                  {form.playbackUrl.trim()
                    ? "Drop or click to upload replacement episode video"
                    : "Drop or click to upload episode video"}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  MP4 (H.264/AAC), WebM, MKV or MOV · up to 25 GB. Old replaced
                  video is cleaned up automatically.
                </p>
              </div>
            </button>
          )}

          <input
            ref={videoInputRef}
            type="file"
            accept="video/mp4,video/webm,video/x-matroska,video/quicktime"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0] ?? null;
              if (file) handleStageVideo(file);
              event.target.value = "";
            }}
          />

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-[11px] text-muted-foreground">
                Playback URL
              </label>
              {form.playbackUrl.trim() && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() =>
                    setForm((current) => ({ ...current, playbackUrl: "" }))
                  }
                  className="text-[11px] text-muted-foreground hover:text-red-400"
                >
                  Clear URL
                </button>
              )}
            </div>
            <input
              value={form.playbackUrl}
              disabled={isBusy}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  playbackUrl: event.target.value,
                }))
              }
              placeholder="/uploads/videos/... or https://..."
              className={inputClass}
            />
          </div>
        </div>

        {/* 2. Thumbnail Cover */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-foreground">
              Episode Thumbnail (16:9)
            </label>
            <div className="flex items-center gap-2">
              {thumbnailFile && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleSelectThumbnail(null)}
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-amber-400"
                >
                  <RotateCcw className="h-3 w-3" /> Revert
                </button>
              )}
              {!thumbnailFile && displayedThumbnail && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setClearThumbnail(true)}
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-red-400"
                >
                  <Trash2 className="h-3 w-3" /> Remove
                </button>
              )}
              {!thumbnailFile && clearThumbnail && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => setClearThumbnail(false)}
                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                >
                  <RotateCcw className="h-3 w-3" /> Restore
                </button>
              )}
            </div>
          </div>

          <div
            onDragEnter={(event: DragEvent<HTMLDivElement>) => {
              event.preventDefault();
              if (!isBusy) setThumbDragging(true);
            }}
            onDragOver={(event) => event.preventDefault()}
            onDragLeave={() => setThumbDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setThumbDragging(false);
              if (isBusy) return;
              const dropped = event.dataTransfer.files[0];
              if (dropped) handleSelectThumbnail(dropped);
            }}
            className={`overflow-hidden rounded-xl border transition-colors ${
              thumbDragging
                ? "border-primary bg-primary/10"
                : "border-border bg-muted/40"
            }`}
          >
            {displayedThumbnail ? (
              <div className="relative aspect-video max-h-48 w-full bg-black/40">
                <img
                  src={displayedThumbnail}
                  alt="Episode thumbnail preview"
                  className="h-full w-full object-cover"
                />
                {thumbnailFile && (
                  <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-emerald-500/90 px-2 py-0.5 text-[11px] font-bold text-white">
                    <Check className="h-3 w-3" /> New file
                  </span>
                )}
                <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/85 via-black/40 to-transparent p-3 pt-8">
                  <span className="truncate text-[11px] text-white/80">
                    {thumbnailFile
                      ? `${thumbnailFile.name} (${formatFileSize(thumbnailFile.size)})`
                      : "JPG, PNG, WebP · 16:9 ratio"}
                  </span>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => thumbInputRef.current?.click()}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white/15 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur hover:bg-primary"
                  >
                    <Upload className="h-3 w-3" /> Replace
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => thumbInputRef.current?.click()}
                className="flex w-full items-center justify-center gap-2.5 px-4 py-5 text-xs text-muted-foreground hover:bg-muted/70"
              >
                <ImageIcon className="h-4 w-4 text-primary" />
                <span className="font-semibold text-foreground">
                  Drop thumbnail image or click to upload
                </span>
                <span>(JPG, PNG, WebP)</span>
              </button>
            )}
          </div>

          <input
            ref={thumbInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/avif"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0] ?? null;
              if (file) handleSelectThumbnail(file);
              event.target.value = "";
            }}
          />

          {!thumbnailFile && (
            <input
              value={clearThumbnail ? "" : form.thumbnailUrl}
              disabled={isBusy}
              onChange={(event) => {
                setClearThumbnail(false);
                setForm((current) => ({
                  ...current,
                  thumbnailUrl: event.target.value,
                }));
              }}
              placeholder="Or paste thumbnail URL (https://...)"
              className="w-full rounded-xl border border-border bg-muted/70 px-3.5 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary/60 focus:outline-none"
            />
          )}
        </div>

        {/* 3. Episode Details */}
        <div className="grid gap-3.5 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-muted-foreground">
              Episode Number *
            </label>
            <input
              type="number"
              min="1"
              value={form.episodeNumber}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  episodeNumber: event.target.value,
                }))
              }
              className={inputClass}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-muted-foreground">
              Duration (minutes) *
            </label>
            <input
              type="number"
              min="1"
              value={form.durationMinutes}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  durationMinutes: event.target.value,
                }))
              }
              className={inputClass}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-muted-foreground">
              Episode Title *
            </label>
            <input
              value={form.title}
              onChange={(event) =>
                setForm((current) => ({ ...current, title: event.target.value }))
              }
              placeholder="e.g. The Beginning"
              className={inputClass}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-muted-foreground">
              Description / Overview *
            </label>
            <textarea
              rows={3}
              maxLength={2000}
              value={form.overview}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  overview: event.target.value,
                }))
              }
              placeholder="Episode synopsis..."
              className={`${inputClass} resize-y`}
            />
            <p className="mt-1 text-right text-[11px] text-muted-foreground">
              {form.overview.length}/2000
            </p>
          </div>
        </div>

        {/* 4. Publication & Pricing */}
        <div className="space-y-4 border-t border-border pt-4">
          <div className="grid gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                Publication Status
              </label>
              <div className="flex gap-2">
                {(["PUBLISHED", "HIDDEN"] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() =>
                      setForm((current) => ({
                        ...current,
                        publicationStatus: status,
                      }))
                    }
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition-colors ${
                      form.publicationStatus === status
                        ? "bg-primary text-white"
                        : "bg-muted text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {status === "PUBLISHED" ? (
                      <Eye className="h-3.5 w-3.5" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5" />
                    )}
                    {status}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                Pricing Source
              </label>
              <div className="flex gap-2">
                {(
                  [
                    { value: "SEASON" as const, label: "Inherit Season" },
                    { value: "OVERRIDE" as const, label: "Custom Override" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() =>
                      setForm((current) => ({
                        ...current,
                        settingSource: opt.value,
                      }))
                    }
                    className={`flex-1 rounded-xl py-2 text-xs font-semibold transition-colors ${
                      form.settingSource === opt.value
                        ? "bg-primary text-white"
                        : "bg-muted text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {form.settingSource === "SEASON" ? (
            <div className="rounded-xl border border-border bg-muted/40 px-3.5 py-2.5 text-xs text-muted-foreground">
              Inherits <strong className="text-foreground">{season.title}</strong>{" "}
              defaults:{" "}
              <strong className="text-foreground">
                {season.defaultAccessMode}
              </strong>
              {season.defaultAccessMode === "LOCKED"
                ? ` · ${resolvedSeasonPrice().toLocaleString("vi-VN")} VND · ${season.defaultUnlockDurationHours}h`
                : ""}
            </div>
          ) : (
            <div className="grid gap-3.5 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                  Access Mode
                </label>
                <div className="flex gap-2">
                  {(["FREE", "LOCKED"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() =>
                        setForm((current) => ({ ...current, accessMode: mode }))
                      }
                      className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition-colors ${
                        form.accessMode === mode
                          ? "bg-primary text-white"
                          : "bg-muted text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {mode === "FREE" ? (
                        <Unlock className="h-3.5 w-3.5" />
                      ) : (
                        <Lock className="h-3.5 w-3.5" />
                      )}
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              {form.accessMode === "LOCKED" && (
                <>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                      Unlock Duration (hours)
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={form.unlockDurationHours}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          unlockDurationHours: event.target.value,
                        }))
                      }
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                      Price Source
                    </label>
                    <select
                      value={form.priceSource}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          priceSource: event.target.value as PriceSource,
                        }))
                      }
                      className={inputClass}
                    >
                      {activePresets[0] && (
                        <option value="PRESET_1">
                          {activePresets[0].name} (
                          {activePresets[0].amount.toLocaleString("vi-VN")} VND)
                        </option>
                      )}
                      {activePresets[1] && (
                        <option value="PRESET_2">
                          {activePresets[1].name} (
                          {activePresets[1].amount.toLocaleString("vi-VN")} VND)
                        </option>
                      )}
                      <option value="CUSTOM">Custom Price</option>
                    </select>
                  </div>
                  {form.priceSource === "CUSTOM" && (
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                        Custom Price (VND)
                      </label>
                      <input
                        type="number"
                        min="1"
                        value={form.customPrice}
                        onChange={(event) =>
                          setForm((current) => ({
                            ...current,
                            customPrice: event.target.value,
                          }))
                        }
                        className={inputClass}
                      />
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="flex items-center justify-end gap-3 border-t border-border pt-4">
          <Button
            variant="ghost"
            disabled={isBusy}
            onClick={handleRequestClose}
          >
            Cancel
          </Button>
          <Button loading={isBusy} onClick={handleSave}>
            <Save className="h-4 w-4" /> Save Episode
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function SeasonEditorForm({
  series,
  season,
  presets,
}: {
  series: Series;
  season: Season;
  presets: PricePreset[];
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const activePresets = presets.filter((p) => p.isActive);

  const [applyConfirmMode, setApplyConfirmMode] = useState<
    "future" | "inheriting" | "all" | null
  >(null);
  const [applyDialogOpen, setApplyDialogOpen] = useState(false);
  const [editingEp, setEditingEp] = useState<Episode | null>(null);

  const [seasonForm, setSeasonForm] = useState({
    defaultAccessMode: season.defaultAccessMode as AccessMode,
    defaultPriceSource: season.defaultPriceSource as PriceSource,
    defaultCustomPrice: String(season.defaultCustomPrice ?? ""),
    defaultUnlockDurationHours: String(
      season.defaultUnlockDurationHours || 48,
    ),
    publicationStatus: season.publicationStatus as PublicationStatus,
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin"] });
    void queryClient.invalidateQueries({ queryKey: ["series"] });
  };

  const seasonMutation = useMutation({
    mutationFn: (mode: "future" | "inheriting" | "all") =>
      updateSeasonApi(season.id, {
        publicationStatus: seasonForm.publicationStatus,
        defaultAccessMode: seasonForm.defaultAccessMode,
        defaultPriceSource: seasonForm.defaultPriceSource,
        defaultCustomPrice:
          seasonForm.defaultPriceSource === "CUSTOM"
            ? Number(seasonForm.defaultCustomPrice) || 0
            : undefined,
        defaultUnlockDurationHours:
          Number(seasonForm.defaultUnlockDurationHours) || 48,
        applyMode: mode,
      }),
    onSuccess: () => {
      toast.success("Season defaults applied");
      setApplyDialogOpen(false);
      setApplyConfirmMode(null);
      invalidateAll();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const sortedEpisodes = [...season.episodes].sort(
    (a, b) => a.episodeNumber - b.episodeNumber,
  );

  return (
    <div className="max-w-5xl">
      <button
        type="button"
        onClick={() => navigate("/admin/content")}
        className="mb-6 flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronLeft className="h-4 w-4" /> Back to Content
      </button>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-4">
          <img
            src={resolveMediaUrl(series.posterUrl) ?? series.posterUrl}
            alt={series.title}
            className="aspect-[2/3] w-16 shrink-0 rounded-xl border border-border object-cover"
          />
          <div>
            <h1 className="text-2xl font-bold text-foreground">
              {series.title}
            </h1>
            <p className="text-sm text-muted-foreground">
              {season.title} · {season.episodes.length} episode
              {season.episodes.length !== 1 ? "s" : ""}
            </p>
          </div>
        </div>
        <Link
          to="/admin/upload?tab=episode"
          className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-red-700"
        >
          <Plus className="h-4 w-4" /> Upload Episode
        </Link>
      </div>

      {series.seasons.length > 1 && (
        <div className="mb-6 flex flex-wrap gap-2">
          {series.seasons.map((s) => (
            <Link
              key={s.id}
              to={`/admin/series/${series.id}/seasons/${s.id}`}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                s.id === season.id
                  ? "bg-primary text-white"
                  : "bg-muted text-muted-foreground hover:text-foreground"
              }`}
            >
              {s.title}
            </Link>
          ))}
        </div>
      )}

      {/* Season defaults */}
      <div className="mb-6 rounded-2xl border border-border bg-card p-5">
        <h2 className="mb-4 text-sm font-bold text-foreground">
          Season Default Settings
        </h2>
        <div className="mb-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs text-muted-foreground">
              Default Access
            </label>
            <div className="flex gap-2">
              {(["FREE", "LOCKED"] as const).map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() =>
                    setSeasonForm((f) => ({ ...f, defaultAccessMode: a }))
                  }
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-medium transition-colors ${
                    seasonForm.defaultAccessMode === a
                      ? "bg-primary text-white"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  {a === "FREE" ? (
                    <Unlock className="h-3.5 w-3.5" />
                  ) : (
                    <Lock className="h-3.5 w-3.5" />
                  )}
                  {a}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="mb-1.5 block text-xs text-muted-foreground">
              Default Unlock Duration (hours)
            </label>
            <input
              type="number"
              min="1"
              value={seasonForm.defaultUnlockDurationHours}
              onChange={(e) =>
                setSeasonForm((f) => ({
                  ...f,
                  defaultUnlockDurationHours: e.target.value,
                }))
              }
              className={inputClass}
            />
          </div>
          {seasonForm.defaultAccessMode === "LOCKED" && (
            <>
              <div>
                <label className="mb-1.5 block text-xs text-muted-foreground">
                  Default Price Source
                </label>
                <select
                  value={seasonForm.defaultPriceSource}
                  onChange={(e) =>
                    setSeasonForm((f) => ({
                      ...f,
                      defaultPriceSource: e.target.value as PriceSource,
                    }))
                  }
                  className={inputClass}
                >
                  {activePresets[0] && (
                    <option value="PRESET_1">
                      {activePresets[0].name} (
                      {activePresets[0].amount.toLocaleString("vi-VN")} VND)
                    </option>
                  )}
                  {activePresets[1] && (
                    <option value="PRESET_2">
                      {activePresets[1].name} (
                      {activePresets[1].amount.toLocaleString("vi-VN")} VND)
                    </option>
                  )}
                  <option value="CUSTOM">Custom Price</option>
                </select>
              </div>
              {seasonForm.defaultPriceSource === "CUSTOM" && (
                <div>
                  <label className="mb-1.5 block text-xs text-muted-foreground">
                    Default Custom Price (VND)
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={seasonForm.defaultCustomPrice}
                    onChange={(e) =>
                      setSeasonForm((f) => ({
                        ...f,
                        defaultCustomPrice: e.target.value,
                      }))
                    }
                    className={inputClass}
                  />
                </div>
              )}
            </>
          )}
        </div>
        <Button
          onClick={() => setApplyDialogOpen(true)}
          variant="secondary"
          size="sm"
        >
          Apply to Episodes
        </Button>
      </div>

      {/* Episode table */}
      <div className="mb-6 overflow-hidden rounded-2xl border border-border bg-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[740px] text-sm">
            <thead>
              <tr className="border-b border-border">
                {[
                  "#",
                  "Episode",
                  "Video",
                  "Status",
                  "Access",
                  "Price",
                  "Source",
                  "Actions",
                ].map((h) => (
                  <th
                    key={h}
                    className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sortedEpisodes.map((ep) => {
                const thumbSrc = resolveMediaUrl(ep.thumbnailUrl);
                return (
                  <tr
                    key={ep.id}
                    className="border-b border-border/50 hover:bg-muted/20"
                  >
                    <td className="px-4 py-3 text-xs font-semibold text-muted-foreground">
                      E{ep.episodeNumber}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="aspect-video w-16 shrink-0 overflow-hidden rounded-lg border border-border bg-muted">
                          {thumbSrc ? (
                            <img
                              src={thumbSrc}
                              alt=""
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                              <Film className="h-4 w-4" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 max-w-[220px]">
                          <p className="truncate text-xs font-semibold text-foreground">
                            {ep.title}
                          </p>
                          <p className="truncate text-[11px] text-muted-foreground">
                            {ep.durationMinutes} min · {ep.overview}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {ep.playbackUrl ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-900/35 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                          <Check className="h-2.5 w-2.5" /> Attached
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full bg-amber-900/30 px-2 py-0.5 text-[10px] font-semibold text-amber-400">
                          Missing
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          ep.publicationStatus === "PUBLISHED"
                            ? "bg-emerald-900/40 text-emerald-400"
                            : "bg-amber-900/30 text-amber-400"
                        }`}
                      >
                        {ep.publicationStatus}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] ${
                          ep.accessMode === "FREE"
                            ? "bg-blue-900/30 text-blue-400"
                            : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {ep.accessMode}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-foreground">
                      {ep.accessMode === "LOCKED"
                        ? `${ep.resolvedPrice.toLocaleString("vi-VN")} VND · ${ep.unlockDurationHours}h`
                        : "—"}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] ${
                          ep.settingSource === "SEASON"
                            ? "bg-muted text-muted-foreground"
                            : "bg-primary/15 text-primary"
                        }`}
                      >
                        {ep.settingSource}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => setEditingEp(ep)}
                        title="Edit episode details, thumbnail & video"
                        className="inline-flex items-center gap-1 rounded-lg bg-muted px-2.5 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-primary hover:text-white"
                      >
                        <Edit className="h-3.5 w-3.5" /> Edit
                      </button>
                    </td>
                  </tr>
                );
              })}
              {sortedEpisodes.length === 0 && (
                <tr>
                  <td
                    colSpan={8}
                    className="px-4 py-10 text-center text-xs text-muted-foreground"
                  >
                    No episodes in this season yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Apply dialog */}
      <Modal
        open={applyDialogOpen}
        onClose={() => setApplyDialogOpen(false)}
        title="Apply Season Defaults"
        size="sm"
      >
        <p className="mb-4 text-sm text-muted-foreground">
          Choose how to apply the season default settings:
        </p>
        <div className="mb-6 space-y-2">
          {[
            {
              mode: "future" as const,
              label: "Apply only to future episodes",
              desc: "Save season defaults without changing overridden episodes.",
            },
            {
              mode: "inheriting" as const,
              label: "Update episodes inheriting season settings",
              desc: "Episodes with source = SEASON inherit the updated defaults.",
            },
            {
              mode: "all" as const,
              label: "Override all episodes",
              desc: "All episodes, including manually edited ones, reset to season defaults.",
              warning: true,
            },
          ].map(({ mode, label, desc, warning }) => (
            <button
              key={mode}
              type="button"
              onClick={() => setApplyConfirmMode(mode)}
              className={`w-full rounded-xl border p-3 text-left transition-colors ${
                applyConfirmMode === mode
                  ? "border-primary bg-primary/10"
                  : "border-border bg-muted hover:border-primary/40"
              }`}
            >
              <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                {warning && (
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                )}
                {label}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">{desc}</p>
            </button>
          ))}
        </div>
        <div className="flex gap-3">
          <Button
            fullWidth
            variant="ghost"
            onClick={() => setApplyDialogOpen(false)}
          >
            Cancel
          </Button>
          <Button
            fullWidth
            loading={seasonMutation.isPending}
            disabled={!applyConfirmMode}
            onClick={() =>
              applyConfirmMode && seasonMutation.mutate(applyConfirmMode)
            }
          >
            Apply
          </Button>
        </div>
      </Modal>

      {/* Full Episode Editor Modal */}
      {editingEp && (
        <EpisodeEditorModal
          key={editingEp.id}
          episode={editingEp}
          season={season}
          activePresets={activePresets}
          onClose={() => setEditingEp(null)}
          onSaved={invalidateAll}
        />
      )}
    </div>
  );
}

export default function AdminSeasonEditorPage() {
  const { seriesId, seasonId } = useParams<{
    seriesId: string;
    seasonId: string;
  }>();

  const contentQuery = useQuery({
    queryKey: ["admin", "content"],
    queryFn: getContentOverview,
  });

  const pricingQuery = useQuery({
    queryKey: ["admin", "pricing"],
    queryFn: getPricingSettings,
  });

  if (contentQuery.isLoading || pricingQuery.isLoading) {
    return <AdminEditorSkeleton />;
  }

  const series = contentQuery.data?.series.find((s) => s.id === seriesId);
  const season = series?.seasons.find((s) => s.id === seasonId);

  if (!series || !season) {
    return (
      <div className="py-16 text-center">
        <p className="text-muted-foreground">Season not found.</p>
      </div>
    );
  }

  return (
    <SeasonEditorForm
      key={season.id}
      series={series}
      season={season}
      presets={pricingQuery.data?.presets ?? []}
    />
  );
}
