import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import {
  AlertTriangle,
  Check,
  Clock,
  Eye,
  EyeOff,
  Film,
  Image as ImageIcon,
  Layers,
  Lock,
  Pause,
  Play,
  Plus,
  Tv,
  Unlock,
  Upload,
  WifiOff,
  X,
} from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import Button from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { Modal } from "@/components/ui/Modal";
import {
  buildFileFingerprint,
  cancelChunkUploadSession,
  formatEta,
  UploadAbortedError,
  uploadVideoInChunks,
  type ChunkUploadProgress,
} from "@/lib/chunkedUpload";
import { resolveMediaUrl } from "@/lib/mediaUrl";
import { getErrorMessage } from "@/services/apiClient";
import {
  createSeasonApi,
  getContentOverview,
  uploadEpisodeApi,
  uploadSeriesApi,
} from "@/services/adminService";
import type {
  AccessMode,
  EpisodeSettingSource,
  PricePreset,
  PriceSource,
  PublicationStatus,
  Season,
} from "@/types";

const GENRE_OPTIONS = [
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
  "Sci-Fi",
  "Thriller",
];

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

function resolveSeasonPrice(season: Season | undefined, presets: PricePreset[]) {
  if (!season || season.defaultAccessMode === "FREE") return 0;
  if (season.defaultPriceSource === "PRESET_1") return presets[0]?.amount ?? 0;
  if (season.defaultPriceSource === "PRESET_2") return presets[1]?.amount ?? 0;
  return season.defaultCustomPrice ?? 0;
}

function nextEpisodeNumberFor(season: Season | undefined): string {
  if (!season || season.episodes.length === 0) return "1";
  const maxEp = season.episodes.reduce(
    (max, ep) => Math.max(max, ep.episodeNumber),
    0,
  );
  return String(maxEp + 1);
}

interface AdminSeriesEpisodeUploadTabProps {
  presets: PricePreset[];
}

export default function AdminSeriesEpisodeUploadTab({
  presets,
}: AdminSeriesEpisodeUploadTabProps) {
  const queryClient = useQueryClient();
  const { data: contentOverview, isLoading: loadingSeries } = useQuery({
    queryKey: ["admin", "content"],
    queryFn: getContentOverview,
  });

  const seriesList = contentOverview?.series ?? [];

  // Target Series & Season selection (fall back to first available automatically)
  const [selectedSeriesId, setSelectedSeriesId] = useState<string>("");
  const [selectedSeasonId, setSelectedSeasonId] = useState<string>("");

  const activeSeries =
    seriesList.find((s) => s.id === selectedSeriesId) ?? seriesList[0];
  const seasons = activeSeries?.seasons ?? [];
  const activeSeason =
    seasons.find((sn) => sn.id === selectedSeasonId) ?? seasons[0];

  // Episode files + previews
  const videoInputRef = useRef<HTMLInputElement>(null);
  const thumbInputRef = useRef<HTMLInputElement>(null);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [thumbFile, setThumbFile] = useState<File | null>(null);
  const [thumbPreviewUrl, setThumbPreviewUrl] = useState<string>("");
  const thumbPreviewRef = useRef<string>("");

  // Episode form
  const [epNumberOverride, setEpNumberOverride] = useState<string | null>(null);
  const [epForm, setEpForm] = useState({
    title: "",
    overview: "",
    durationMinutes: "",
    publicationStatus: "PUBLISHED" as PublicationStatus,
    settingSource: "SEASON" as EpisodeSettingSource,
    accessMode: "FREE" as AccessMode,
    priceSource: "PRESET_1" as PriceSource,
    customPrice: "",
    unlockDurationHours: "24",
  });

  const effectiveEpisodeNumber =
    epNumberOverride ?? nextEpisodeNumberFor(activeSeason);

  // Chunked video upload state
  const [isUploading, setIsUploading] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const latestProgressRef = useRef(0);
  const [chunkStatus, setChunkStatus] = useState<ChunkUploadProgress | null>(
    null,
  );
  const activeUploadIdRef = useRef<string | null>(null);
  const completedVideoRef = useRef<{
    fingerprint: string;
    playbackUrl: string;
  } | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const abortReasonRef = useRef<"paused" | "cancelled">("paused");

  // Inline "+ New Season" drawer state
  const [newSeasonOpen, setNewSeasonOpen] = useState(false);
  const [creatingSeason, setCreatingSeason] = useState(false);
  const [seasonForm, setSeasonForm] = useState({
    seasonNumber: "",
    title: "",
    overview: "",
    publicationStatus: "PUBLISHED" as PublicationStatus,
    defaultAccessMode: "FREE" as AccessMode,
    defaultPriceSource: "PRESET_1" as PriceSource,
    defaultCustomPrice: "",
    defaultUnlockDurationHours: "48",
  });

  // "+ New Series" modal state
  const [newSeriesOpen, setNewSeriesOpen] = useState(false);
  const [creatingSeries, setCreatingSeries] = useState(false);
  const [seriesPoster, setSeriesPoster] = useState<File | null>(null);
  const [seriesBackdrop, setSeriesBackdrop] = useState<File | null>(null);
  const [seriesGenres, setSeriesGenres] = useState<string[]>([]);
  const [seriesForm, setSeriesForm] = useState({
    title: "",
    originalTitle: "",
    overview: "",
    releaseYear: String(new Date().getFullYear()),
    director: "",
    cast: "",
    trailerUrl: "",
    defaultAccessMode: "FREE" as AccessMode,
    defaultPriceSource: "PRESET_1" as PriceSource,
    defaultCustomPrice: "",
    defaultUnlockDurationHours: "48",
    publicationStatus: "PUBLISHED" as PublicationStatus,
    initialSeasonTitle: "Season 1",
  });

  useEffect(() => {
    thumbPreviewRef.current = thumbPreviewUrl;
  }, [thumbPreviewUrl]);

  useEffect(() => {
    return () => {
      abortReasonRef.current = "paused";
      abortControllerRef.current?.abort();
      if (thumbPreviewRef.current) {
        URL.revokeObjectURL(thumbPreviewRef.current);
      }
    };
  }, []);

  function handleSelectVideo(file: File | null) {
    setVideoFile(file);
    completedVideoRef.current = null;
    if (file) {
      void readVideoDurationMinutes(file).then((mins) => {
        if (mins) {
          setEpForm((cur) =>
            cur.durationMinutes ? cur : { ...cur, durationMinutes: String(mins) },
          );
        }
      });
    }
  }

  function handleSelectThumbnail(file: File | null) {
    setThumbFile(file);
    setThumbPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return file ? URL.createObjectURL(file) : "";
    });
  }

  function openNewSeasonPanel() {
    if (!activeSeries) {
      toast.info("Create a series first before adding a season");
      setNewSeriesOpen(true);
      return;
    }
    const maxSeasonNum = seasons.reduce(
      (max, sn) => Math.max(max, sn.seasonNumber),
      0,
    );
    const nextNum = maxSeasonNum + 1;
    setSeasonForm({
      seasonNumber: String(nextNum),
      title: `Season ${nextNum}`,
      overview: "",
      publicationStatus: activeSeries.publicationStatus,
      defaultAccessMode: activeSeries.defaultAccessMode,
      defaultPriceSource: activeSeries.defaultPriceSource,
      defaultCustomPrice: String(activeSeries.defaultCustomPrice ?? ""),
      defaultUnlockDurationHours: String(
        activeSeries.defaultUnlockDurationHours || 48,
      ),
    });
    setNewSeasonOpen(true);
  }

  async function handleCreateSeason() {
    if (!activeSeries) return;
    const seasonNum = Number(seasonForm.seasonNumber);
    if (!Number.isInteger(seasonNum) || seasonNum < 1) {
      toast.error("Season number must be at least 1");
      return;
    }
    if (!seasonForm.title.trim()) {
      toast.error("Enter a season title");
      return;
    }
    if (
      seasonForm.defaultAccessMode === "LOCKED" &&
      seasonForm.defaultPriceSource === "CUSTOM" &&
      Number(seasonForm.defaultCustomPrice) <= 0
    ) {
      toast.error("Set a valid custom price for locked season");
      return;
    }

    setCreatingSeason(true);
    try {
      const created = await createSeasonApi(activeSeries.id, {
        seasonNumber: seasonNum,
        title: seasonForm.title.trim(),
        overview: seasonForm.overview.trim() || undefined,
        publicationStatus: seasonForm.publicationStatus,
        defaultAccessMode: seasonForm.defaultAccessMode,
        defaultPriceSource: seasonForm.defaultPriceSource,
        defaultCustomPrice:
          seasonForm.defaultPriceSource === "CUSTOM"
            ? Number(seasonForm.defaultCustomPrice) || 0
            : undefined,
        defaultUnlockDurationHours:
          Number(seasonForm.defaultUnlockDurationHours) || 48,
      });
      await queryClient.invalidateQueries({ queryKey: ["admin", "content"] });
      void queryClient.invalidateQueries({ queryKey: ["series"] });
      setSelectedSeriesId(activeSeries.id);
      setSelectedSeasonId(created.id);
      setEpNumberOverride(null);
      setNewSeasonOpen(false);
      toast.success(`Created "${created.title}" under "${activeSeries.title}"`);
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to create season"));
    } finally {
      setCreatingSeason(false);
    }
  }

  async function handleCreateSeries() {
    if (!seriesForm.title.trim()) {
      toast.error("Enter a series title");
      return;
    }
    if (!seriesForm.overview.trim()) {
      toast.error("Enter a series overview");
      return;
    }
    if (!seriesPoster) {
      toast.error("Select a poster image for the series");
      return;
    }
    if (seriesGenres.length === 0) {
      toast.error("Select at least one genre");
      return;
    }
    if (
      seriesForm.defaultAccessMode === "LOCKED" &&
      seriesForm.defaultPriceSource === "CUSTOM" &&
      Number(seriesForm.defaultCustomPrice) <= 0
    ) {
      toast.error("Set a valid default custom price");
      return;
    }

    setCreatingSeries(true);
    try {
      const formData = new FormData();
      formData.append("poster", seriesPoster);
      if (seriesBackdrop) formData.append("backdrop", seriesBackdrop);
      formData.append("title", seriesForm.title.trim());
      if (seriesForm.originalTitle.trim()) {
        formData.append("originalTitle", seriesForm.originalTitle.trim());
      }
      formData.append("overview", seriesForm.overview.trim());
      if (seriesForm.trailerUrl.trim()) {
        formData.append("trailerUrl", seriesForm.trailerUrl.trim());
      }
      formData.append("genres", JSON.stringify(seriesGenres));
      formData.append("releaseYear", String(Number(seriesForm.releaseYear)));
      if (seriesForm.director.trim()) {
        formData.append("director", seriesForm.director.trim());
      }
      if (seriesForm.cast.trim()) {
        formData.append("cast", seriesForm.cast.trim());
      }
      formData.append("defaultAccessMode", seriesForm.defaultAccessMode);
      formData.append("defaultPriceSource", seriesForm.defaultPriceSource);
      if (seriesForm.defaultPriceSource === "CUSTOM") {
        formData.append(
          "defaultCustomPrice",
          String(Number(seriesForm.defaultCustomPrice) || 0),
        );
      }
      formData.append(
        "defaultUnlockDurationHours",
        String(Number(seriesForm.defaultUnlockDurationHours) || 48),
      );
      formData.append("publicationStatus", seriesForm.publicationStatus);
      formData.append("createInitialSeason", "true");
      if (seriesForm.initialSeasonTitle.trim()) {
        formData.append(
          "initialSeasonTitle",
          seriesForm.initialSeasonTitle.trim(),
        );
      }

      const created = await uploadSeriesApi(formData);
      await queryClient.invalidateQueries({ queryKey: ["admin", "content"] });
      void queryClient.invalidateQueries({ queryKey: ["series"] });

      setSelectedSeriesId(created.id);
      if (created.seasons[0]) {
        setSelectedSeasonId(created.seasons[0].id);
      }
      setEpNumberOverride(null);
      setNewSeriesOpen(false);
      setSeriesPoster(null);
      setSeriesBackdrop(null);
      setSeriesGenres([]);
      setSeriesForm({
        title: "",
        originalTitle: "",
        overview: "",
        releaseYear: String(new Date().getFullYear()),
        director: "",
        cast: "",
        trailerUrl: "",
        defaultAccessMode: "FREE",
        defaultPriceSource: "PRESET_1",
        defaultCustomPrice: "",
        defaultUnlockDurationHours: "48",
        publicationStatus: "PUBLISHED",
        initialSeasonTitle: "Season 1",
      });
      toast.success(
        `Series "${created.title}" created with Season 1! Ready to upload Episode 1.`,
      );
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to create series"));
    } finally {
      setCreatingSeries(false);
    }
  }

  function resolvedEpisodePrice(): number {
    if (epForm.settingSource === "SEASON") {
      return resolveSeasonPrice(activeSeason, presets);
    }
    if (epForm.accessMode === "FREE") return 0;
    if (epForm.priceSource === "PRESET_1") return presets[0]?.amount ?? 0;
    if (epForm.priceSource === "PRESET_2") return presets[1]?.amount ?? 0;
    return Number(epForm.customPrice) || 0;
  }

  const effectiveAccessMode: AccessMode =
    epForm.settingSource === "SEASON"
      ? (activeSeason?.defaultAccessMode ?? "FREE")
      : epForm.accessMode;

  const effectiveUnlockHours =
    epForm.settingSource === "SEASON"
      ? (activeSeason?.defaultUnlockDurationHours ?? 48)
      : Number(epForm.unlockDurationHours) || 24;

  function validateEpisode(): string | null {
    if (!activeSeries) return "Select or create a series first";
    if (!activeSeason) return "Select or create a season first";
    if (!videoFile) return "Select an episode video file";
    const epNum = Number(effectiveEpisodeNumber);
    if (!Number.isInteger(epNum) || epNum < 1) {
      return "Enter a valid episode number";
    }
    if (!epForm.title.trim()) return "Enter an episode title";
    if (!epForm.overview.trim()) return "Enter an episode overview";
    if (!epForm.durationMinutes || Number(epForm.durationMinutes) <= 0) {
      return "Enter a valid duration in minutes";
    }
    if (
      epForm.settingSource === "OVERRIDE" &&
      epForm.accessMode === "LOCKED" &&
      resolvedEpisodePrice() <= 0
    ) {
      return "Set a valid price for this locked episode";
    }
    return null;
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
    setIsUploading(false);
    setIsPaused(false);
    latestProgressRef.current = 0;
    setUploadProgress(0);
    setChunkStatus(null);
    if (id) {
      await cancelChunkUploadSession(id).catch(() => undefined);
    }
    toast.info("Episode upload cancelled and temporary chunks cleared");
  }

  async function handleUploadEpisode() {
    const errMsg = validateEpisode();
    if (errMsg) {
      toast.error(errMsg);
      return;
    }

    const targetSeason = activeSeason!;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    abortReasonRef.current = "paused";
    setIsUploading(true);
    setIsPaused(false);
    setUploadProgress((prev) => Math.max(prev, 1));

    try {
      const file = videoFile!;
      const fingerprint = buildFileFingerprint(file);
      let playbackUrl: string;

      if (completedVideoRef.current?.fingerprint === fingerprint) {
        playbackUrl = completedVideoRef.current.playbackUrl;
        setUploadProgress(99);
      } else {
        const res = await uploadVideoInChunks(file, {
          signal: controller.signal,
          abortReasonRef,
          onSessionReady: (id) => {
            activeUploadIdRef.current = id;
          },
          onProgress: (info) => {
            latestProgressRef.current = info.percent;
            setChunkStatus(info);
            setUploadProgress(info.percent);
          },
        });
        playbackUrl = res.playbackUrl;
        completedVideoRef.current = { fingerprint, playbackUrl };
        activeUploadIdRef.current = null;
      }

      const formData = new FormData();
      formData.append("playbackUrl", playbackUrl);
      if (thumbFile) formData.append("thumbnail", thumbFile);
      formData.append("episodeNumber", String(Number(effectiveEpisodeNumber)));
      formData.append("title", epForm.title.trim());
      formData.append("overview", epForm.overview.trim());
      formData.append(
        "durationMinutes",
        String(Number(epForm.durationMinutes)),
      );
      formData.append("publicationStatus", epForm.publicationStatus);
      formData.append("settingSource", epForm.settingSource);
      if (epForm.settingSource === "OVERRIDE") {
        formData.append("accessMode", epForm.accessMode);
        formData.append("priceSource", epForm.priceSource);
        if (epForm.priceSource === "CUSTOM") {
          formData.append(
            "customPrice",
            String(Number(epForm.customPrice) || 0),
          );
        }
        formData.append(
          "unlockDurationHours",
          String(Number(epForm.unlockDurationHours) || 24),
        );
      }

      const uploadedEp = await uploadEpisodeApi(targetSeason.id, formData);

      await queryClient.invalidateQueries({ queryKey: ["admin"] });
      void queryClient.invalidateQueries({ queryKey: ["series"] });

      toast.success(
        `S${targetSeason.seasonNumber} E${uploadedEp.episodeNumber} "${uploadedEp.title}" uploaded!`,
      );

      // Reset form cleanly so admin can immediately upload the next episode in the same season
      setIsUploading(false);
      setIsPaused(false);
      latestProgressRef.current = 0;
      setUploadProgress(0);
      setChunkStatus(null);
      completedVideoRef.current = null;
      setVideoFile(null);
      handleSelectThumbnail(null);
      setEpNumberOverride(null);
      setEpForm((cur) => ({
        ...cur,
        title: "",
        overview: "",
        durationMinutes: "",
      }));
      if (videoInputRef.current) videoInputRef.current.value = "";
      if (thumbInputRef.current) thumbInputRef.current.value = "";
    } catch (err) {
      if (err instanceof UploadAbortedError && err.reason === "paused") {
        setIsUploading(false);
        setIsPaused(true);
        toast.info("Upload paused — click Resume to continue");
        return;
      }
      if (err instanceof UploadAbortedError && err.reason === "cancelled") {
        return;
      }
      setIsUploading(false);
      setIsPaused(true);
      toast.error(
        `${getErrorMessage(err, "Upload interrupted")} — click Resume Upload to continue from ${latestProgressRef.current}%`,
      );
    }
  }

  const previewImage =
    thumbPreviewUrl ||
    resolveMediaUrl(activeSeries?.backdropUrl ?? activeSeries?.posterUrl) ||
    "";

  const isMkvOrMov = Boolean(
    videoFile && /\.(mkv|mov)$/i.test(videoFile.name),
  );

  return (
    <>
      {(isUploading || isPaused) && (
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
                  onClick={handlePauseUpload}
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-semibold text-foreground hover:bg-muted"
                >
                  <Pause className="h-3 w-3" /> Pause
                </button>
              )}
              {isPaused && (
                <button
                  type="button"
                  onClick={handleUploadEpisode}
                  className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700"
                >
                  <Play className="h-3 w-3" /> Resume
                </button>
              )}
              {chunkStatus?.phase !== "assembling" && (
                <button
                  type="button"
                  onClick={() => void handleCancelUpload()}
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
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          {/* 1. Target Series & Season */}
          <section className="rounded-2xl border border-border bg-card p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Tv className="h-4 w-4 text-primary" />
                <h2 className="font-bold text-foreground">
                  1. Series & Season
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setNewSeriesOpen(true)}
                  disabled={isUploading}
                >
                  <Plus className="h-3.5 w-3.5" /> New Series
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={openNewSeasonPanel}
                  disabled={isUploading || !activeSeries}
                >
                  <Plus className="h-3.5 w-3.5" /> New Season
                </Button>
              </div>
            </div>

            {loadingSeries ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Skeleton className="h-3.5 w-24 rounded-md" />
                  <Skeleton className="h-10 w-full rounded-xl" />
                </div>
                <div className="space-y-2">
                  <Skeleton className="h-3.5 w-24 rounded-md" />
                  <Skeleton className="h-10 w-full rounded-xl" />
                </div>
              </div>
            ) : seriesList.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border bg-muted/20 p-6 text-center">
                <p className="text-sm font-medium text-foreground">
                  No TV series yet
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Create your first series to start adding seasons and episodes.
                </p>
                <Button
                  size="sm"
                  className="mt-3"
                  onClick={() => setNewSeriesOpen(true)}
                >
                  <Plus className="h-4 w-4" /> Create Series
                </Button>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                    Select Series *
                  </label>
                  <select
                    value={activeSeries?.id ?? ""}
                    disabled={isUploading}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedSeriesId(nextId);
                      const nextSeries = seriesList.find(
                        (s) => s.id === nextId,
                      );
                      setSelectedSeasonId(nextSeries?.seasons[0]?.id ?? "");
                      setEpNumberOverride(null);
                    }}
                    className="w-full rounded-xl border border-border bg-input px-3.5 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
                  >
                    {seriesList.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title} ({s.seasons.length} season
                        {s.seasons.length !== 1 ? "s" : ""})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                    Select Season *
                  </label>
                  {seasons.length === 0 ? (
                    <button
                      type="button"
                      onClick={openNewSeasonPanel}
                      className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-primary/50 bg-primary/5 px-3.5 py-2.5 text-sm font-semibold text-primary hover:bg-primary/10"
                    >
                      <Plus className="h-4 w-4" /> Add Season 1
                    </button>
                  ) : (
                    <select
                      value={activeSeason?.id ?? ""}
                      disabled={isUploading}
                      onChange={(e) => {
                        setSelectedSeasonId(e.target.value);
                        setEpNumberOverride(null);
                      }}
                      className="w-full rounded-xl border border-border bg-input px-3.5 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
                    >
                      {seasons.map((sn) => (
                        <option key={sn.id} value={sn.id}>
                          S{sn.seasonNumber} — {sn.title} ({sn.episodes.length}{" "}
                          ep)
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
            )}

            {/* Inline New Season form */}
            {newSeasonOpen && activeSeries && (
              <div className="mt-4 rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-bold text-foreground">
                    <Layers className="h-4 w-4 text-primary" />
                    New Season for "{activeSeries.title}"
                  </div>
                  <button
                    type="button"
                    onClick={() => setNewSeasonOpen(false)}
                    className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="grid gap-3 sm:grid-cols-[110px_minmax(0,1fr)]">
                  <div>
                    <label className="mb-1 block text-xs text-muted-foreground">
                      Season # *
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={seasonForm.seasonNumber}
                      onChange={(e) =>
                        setSeasonForm((f) => ({
                          ...f,
                          seasonNumber: e.target.value,
                        }))
                      }
                      className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-muted-foreground">
                      Season Title *
                    </label>
                    <input
                      type="text"
                      value={seasonForm.title}
                      onChange={(e) =>
                        setSeasonForm((f) => ({ ...f, title: e.target.value }))
                      }
                      placeholder="Season 2"
                      className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs text-muted-foreground">
                      Default Access
                    </label>
                    <select
                      value={seasonForm.defaultAccessMode}
                      onChange={(e) =>
                        setSeasonForm((f) => ({
                          ...f,
                          defaultAccessMode: e.target.value as AccessMode,
                        }))
                      }
                      className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                    >
                      <option value="FREE">FREE</option>
                      <option value="LOCKED">LOCKED</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-muted-foreground">
                      Publication
                    </label>
                    <select
                      value={seasonForm.publicationStatus}
                      onChange={(e) =>
                        setSeasonForm((f) => ({
                          ...f,
                          publicationStatus: e.target
                            .value as PublicationStatus,
                        }))
                      }
                      className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                    >
                      <option value="PUBLISHED">Published</option>
                      <option value="HIDDEN">Hidden</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-muted-foreground">
                      Unlock Duration (h)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={seasonForm.defaultUnlockDurationHours}
                      onChange={(e) =>
                        setSeasonForm((f) => ({
                          ...f,
                          defaultUnlockDurationHours: e.target.value,
                        }))
                      }
                      className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>
                </div>

                {seasonForm.defaultAccessMode === "LOCKED" && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs text-muted-foreground">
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
                        className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                      >
                        {presets[0] && (
                          <option value="PRESET_1">
                            {presets[0].name} (
                            {presets[0].amount.toLocaleString("vi-VN")} VND)
                          </option>
                        )}
                        {presets[1] && (
                          <option value="PRESET_2">
                            {presets[1].name} (
                            {presets[1].amount.toLocaleString("vi-VN")} VND)
                          </option>
                        )}
                        <option value="CUSTOM">Custom Price</option>
                      </select>
                    </div>
                    {seasonForm.defaultPriceSource === "CUSTOM" && (
                      <div>
                        <label className="mb-1 block text-xs text-muted-foreground">
                          Custom Price (VND)
                        </label>
                        <input
                          type="number"
                          min={1000}
                          step={1000}
                          value={seasonForm.defaultCustomPrice}
                          onChange={(e) =>
                            setSeasonForm((f) => ({
                              ...f,
                              defaultCustomPrice: e.target.value,
                            }))
                          }
                          placeholder="5000"
                          className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                        />
                      </div>
                    )}
                  </div>
                )}

                <div className="flex justify-end gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setNewSeasonOpen(false)}
                    disabled={creatingSeason}
                  >
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => void handleCreateSeason()}
                    disabled={creatingSeason}
                  >
                    {creatingSeason ? "Creating..." : "Create Season"}
                  </Button>
                </div>
              </div>
            )}
          </section>

          {/* 2. Episode Video & Thumbnail */}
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
                  if (dropped) handleSelectVideo(dropped);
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
                          handleSelectVideo(null);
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
                  onChange={(e) =>
                    handleSelectVideo(e.target.files?.[0] ?? null)
                  }
                />
              </div>

              {/* Thumbnail dropzone */}
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const dropped = e.dataTransfer.files?.[0];
                  if (dropped) handleSelectThumbnail(dropped);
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
                        handleSelectThumbnail(null);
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
                  onChange={(e) =>
                    handleSelectThumbnail(e.target.files?.[0] ?? null)
                  }
                />
              </div>
            </div>

            {isMkvOrMov && (
              <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-400" />
                <span>
                  MKV/MOV detected: CineVault will preserve 100% lossless video
                  and automatically remux Dolby/DTS audio to browser-compatible
                  MP4 (AAC) if FFmpeg is available.
                </span>
              </div>
            )}
          </section>

          {/* 3. Episode Details */}
          <section className="rounded-2xl border border-border bg-card p-6">
            <h2 className="mb-4 font-bold text-foreground">
              3. Episode Details
            </h2>
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-[120px_minmax(0,1fr)_140px]">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                    Episode # *
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={effectiveEpisodeNumber}
                    onChange={(e) => setEpNumberOverride(e.target.value)}
                    className="w-full rounded-xl border border-border bg-input px-3.5 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                    Episode Title *
                  </label>
                  <input
                    type="text"
                    value={epForm.title}
                    onChange={(e) =>
                      setEpForm((f) => ({ ...f, title: e.target.value }))
                    }
                    placeholder="e.g., Pilot / The Beginning"
                    className="w-full rounded-xl border border-border bg-input px-3.5 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                    Duration (min) *
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={epForm.durationMinutes}
                    onChange={(e) =>
                      setEpForm((f) => ({
                        ...f,
                        durationMinutes: e.target.value,
                      }))
                    }
                    placeholder="45"
                    className="w-full rounded-xl border border-border bg-input px-3.5 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                  Overview *
                </label>
                <textarea
                  rows={3}
                  value={epForm.overview}
                  onChange={(e) =>
                    setEpForm((f) => ({ ...f, overview: e.target.value }))
                  }
                  placeholder="Write a concise synopsis for this episode..."
                  className="w-full rounded-xl border border-border bg-input px-3.5 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
                />
              </div>
            </div>
          </section>

          {/* 4. Access & Pricing */}
          <section className="rounded-2xl border border-border bg-card p-6">
            <h2 className="mb-4 font-bold text-foreground">
              4. Access, Pricing & Visibility
            </h2>

            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() =>
                    setEpForm((f) => ({ ...f, settingSource: "SEASON" }))
                  }
                  className={`rounded-xl border p-3.5 text-left transition-colors ${
                    epForm.settingSource === "SEASON"
                      ? "border-primary bg-primary/10"
                      : "border-border bg-muted/20 hover:bg-muted/40"
                  }`}
                >
                  <p className="text-sm font-semibold text-foreground">
                    Inherit from Season
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {activeSeason
                      ? activeSeason.defaultAccessMode === "FREE"
                        ? `${activeSeason.title}: FREE`
                        : `${activeSeason.title}: LOCKED · ${resolveSeasonPrice(activeSeason, presets).toLocaleString("vi-VN")} VND / ${activeSeason.defaultUnlockDurationHours}h`
                      : "Uses the selected season's default pricing"}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setEpForm((f) => ({ ...f, settingSource: "OVERRIDE" }))
                  }
                  className={`rounded-xl border p-3.5 text-left transition-colors ${
                    epForm.settingSource === "OVERRIDE"
                      ? "border-primary bg-primary/10"
                      : "border-border bg-muted/20 hover:bg-muted/40"
                  }`}
                >
                  <p className="text-sm font-semibold text-foreground">
                    Override for this Episode
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Set custom Free/Locked access and price for this episode
                  </p>
                </button>
              </div>

              {epForm.settingSource === "OVERRIDE" && (
                <div className="grid gap-4 rounded-xl border border-border bg-muted/20 p-4 sm:grid-cols-3">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                      Access Mode
                    </label>
                    <select
                      value={epForm.accessMode}
                      onChange={(e) =>
                        setEpForm((f) => ({
                          ...f,
                          accessMode: e.target.value as AccessMode,
                        }))
                      }
                      className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                    >
                      <option value="FREE">FREE</option>
                      <option value="LOCKED">LOCKED</option>
                    </select>
                  </div>

                  {epForm.accessMode === "LOCKED" && (
                    <>
                      <div>
                        <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                          Price Source
                        </label>
                        <select
                          value={epForm.priceSource}
                          onChange={(e) =>
                            setEpForm((f) => ({
                              ...f,
                              priceSource: e.target.value as PriceSource,
                            }))
                          }
                          className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                        >
                          {presets[0] && (
                            <option value="PRESET_1">
                              {presets[0].name} (
                              {presets[0].amount.toLocaleString("vi-VN")} VND)
                            </option>
                          )}
                          {presets[1] && (
                            <option value="PRESET_2">
                              {presets[1].name} (
                              {presets[1].amount.toLocaleString("vi-VN")} VND)
                            </option>
                          )}
                          <option value="CUSTOM">Custom Price</option>
                        </select>
                      </div>

                      <div>
                        <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                          Unlock Duration (h)
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={epForm.unlockDurationHours}
                          onChange={(e) =>
                            setEpForm((f) => ({
                              ...f,
                              unlockDurationHours: e.target.value,
                            }))
                          }
                          className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                        />
                      </div>

                      {epForm.priceSource === "CUSTOM" && (
                        <div className="sm:col-span-3">
                          <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                            Custom Price (VND)
                          </label>
                          <input
                            type="number"
                            min={1000}
                            step={1000}
                            value={epForm.customPrice}
                            onChange={(e) =>
                              setEpForm((f) => ({
                                ...f,
                                customPrice: e.target.value,
                              }))
                            }
                            placeholder="5000"
                            className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                          />
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    setEpForm((f) => ({ ...f, publicationStatus: "PUBLISHED" }))
                  }
                  className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition-colors ${
                    epForm.publicationStatus === "PUBLISHED"
                      ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-400"
                      : "border-border bg-muted/20 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Eye className="h-3.5 w-3.5" /> Published (Visible)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setEpForm((f) => ({ ...f, publicationStatus: "HIDDEN" }))
                  }
                  className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition-colors ${
                    epForm.publicationStatus === "HIDDEN"
                      ? "border-amber-500/40 bg-amber-500/15 text-amber-400"
                      : "border-border bg-muted/20 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <EyeOff className="h-3.5 w-3.5" /> Hidden (Draft)
                </button>
              </div>
            </div>
          </section>
        </div>

        {/* Sticky Preview Sidebar */}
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
                  S{activeSeason?.seasonNumber ?? 1} · E{effectiveEpisodeNumber}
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
                  {epForm.title.trim() || `Episode ${effectiveEpisodeNumber}`}
                </p>
              </div>
            </div>

            <div className="space-y-3 p-4 text-xs">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5" /> Duration
                </span>
                <span className="font-semibold text-foreground">
                  {epForm.durationMinutes
                    ? `${epForm.durationMinutes} min`
                    : "—"}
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
                    : `${resolvedEpisodePrice().toLocaleString("vi-VN")} VND / ${effectiveUnlockHours}h`}
                </span>
              </div>
              <div className="flex items-center justify-between text-muted-foreground">
                <span>Pricing Rule</span>
                <span className="font-semibold text-foreground">
                  {epForm.settingSource === "SEASON"
                    ? "Inherited from Season"
                    : "Episode Override"}
                </span>
              </div>

              <div className="border-t border-border pt-3 space-y-2">
                <Button
                  className="w-full"
                  onClick={() => void handleUploadEpisode()}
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
      </div>

      {/* Create New Series Modal */}
      <Modal
        open={newSeriesOpen}
        onClose={() => !creatingSeries && setNewSeriesOpen(false)}
        title="Create New TV Series"
        size="lg"
      >
        <div className="max-h-[75vh] space-y-4 overflow-y-auto pr-1">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                Series Title *
              </label>
              <input
                type="text"
                value={seriesForm.title}
                onChange={(e) =>
                  setSeriesForm((f) => ({ ...f, title: e.target.value }))
                }
                placeholder="e.g., Dark Horizon"
                className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                Original Title
              </label>
              <input
                type="text"
                value={seriesForm.originalTitle}
                onChange={(e) =>
                  setSeriesForm((f) => ({
                    ...f,
                    originalTitle: e.target.value,
                  }))
                }
                placeholder="Optional"
                className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              Overview *
            </label>
            <textarea
              rows={3}
              value={seriesForm.overview}
              onChange={(e) =>
                setSeriesForm((f) => ({ ...f, overview: e.target.value }))
              }
              placeholder="Brief summary of the TV series..."
              className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                Poster Image * (2:3)
              </label>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => setSeriesPoster(e.target.files?.[0] ?? null)}
                className="w-full rounded-xl border border-border bg-input px-3 py-1.5 text-xs text-foreground"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                Backdrop Image (Optional, 16:9)
              </label>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => setSeriesBackdrop(e.target.files?.[0] ?? null)}
                className="w-full rounded-xl border border-border bg-input px-3 py-1.5 text-xs text-foreground"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
              Genres *
            </label>
            <div className="flex flex-wrap gap-1.5">
              {GENRE_OPTIONS.map((g) => {
                const active = seriesGenres.includes(g);
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() =>
                      setSeriesGenres((cur) =>
                        cur.includes(g)
                          ? cur.filter((item) => item !== g)
                          : [...cur, g],
                      )
                    }
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                      active
                        ? "border-primary bg-primary/15 text-primary"
                        : "border-border bg-muted/30 text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {active && <Check className="h-3 w-3" />}
                    {g}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                Release Year *
              </label>
              <input
                type="number"
                min={1888}
                max={2100}
                value={seriesForm.releaseYear}
                onChange={(e) =>
                  setSeriesForm((f) => ({ ...f, releaseYear: e.target.value }))
                }
                className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                Director
              </label>
              <input
                type="text"
                value={seriesForm.director}
                onChange={(e) =>
                  setSeriesForm((f) => ({ ...f, director: e.target.value }))
                }
                placeholder="Showrunner / Director"
                className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                Initial Season 1 Title
              </label>
              <input
                type="text"
                value={seriesForm.initialSeasonTitle}
                onChange={(e) =>
                  setSeriesForm((f) => ({
                    ...f,
                    initialSeasonTitle: e.target.value,
                  }))
                }
                className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                Default Access
              </label>
              <select
                value={seriesForm.defaultAccessMode}
                onChange={(e) =>
                  setSeriesForm((f) => ({
                    ...f,
                    defaultAccessMode: e.target.value as AccessMode,
                  }))
                }
                className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
              >
                <option value="FREE">FREE</option>
                <option value="LOCKED">LOCKED</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                Publication Status
              </label>
              <select
                value={seriesForm.publicationStatus}
                onChange={(e) =>
                  setSeriesForm((f) => ({
                    ...f,
                    publicationStatus: e.target.value as PublicationStatus,
                  }))
                }
                className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
              >
                <option value="PUBLISHED">Published</option>
                <option value="HIDDEN">Hidden</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                Unlock Duration (h)
              </label>
              <input
                type="number"
                min={1}
                value={seriesForm.defaultUnlockDurationHours}
                onChange={(e) =>
                  setSeriesForm((f) => ({
                    ...f,
                    defaultUnlockDurationHours: e.target.value,
                  }))
                }
                className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          {seriesForm.defaultAccessMode === "LOCKED" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted-foreground">
                  Default Price Source
                </label>
                <select
                  value={seriesForm.defaultPriceSource}
                  onChange={(e) =>
                    setSeriesForm((f) => ({
                      ...f,
                      defaultPriceSource: e.target.value as PriceSource,
                    }))
                  }
                  className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                >
                  {presets[0] && (
                    <option value="PRESET_1">
                      {presets[0].name} (
                      {presets[0].amount.toLocaleString("vi-VN")} VND)
                    </option>
                  )}
                  {presets[1] && (
                    <option value="PRESET_2">
                      {presets[1].name} (
                      {presets[1].amount.toLocaleString("vi-VN")} VND)
                    </option>
                  )}
                  <option value="CUSTOM">Custom Price</option>
                </select>
              </div>
              {seriesForm.defaultPriceSource === "CUSTOM" && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted-foreground">
                    Custom Price (VND)
                  </label>
                  <input
                    type="number"
                    min={1000}
                    step={1000}
                    value={seriesForm.defaultCustomPrice}
                    onChange={(e) =>
                      setSeriesForm((f) => ({
                        ...f,
                        defaultCustomPrice: e.target.value,
                      }))
                    }
                    placeholder="5000"
                    className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                  />
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button
              variant="secondary"
              onClick={() => setNewSeriesOpen(false)}
              disabled={creatingSeries}
            >
              Cancel
            </Button>
            <Button
              onClick={() => void handleCreateSeries()}
              disabled={creatingSeries}
            >
              {creatingSeries ? "Creating..." : "Create Series & Season 1"}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
