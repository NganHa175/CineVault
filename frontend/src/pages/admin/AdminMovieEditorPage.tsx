import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from "react";
import { Link, useNavigate, useParams } from "react-router";
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ExternalLink,
  Eye,
  EyeOff,
  FileVideo,
  Image as ImageIcon,
  Info,
  Lock,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
  WifiOff,
  X,
} from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import Button from "@/components/ui/Button";
import { AdminEditorSkeleton } from "@/components/ui/Skeleton";
import ImdbLookupBox from "@/features/admin/ImdbLookupBox";
import { formatGenreLabel } from "@/lib/format";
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
  updateMovieApi,
} from "@/services/adminService";
import type {
  AccessMode,
  Movie,
  PricePreset,
  PriceSource,
  PublicationStatus,
} from "@/types";

const BASE_GENRES = [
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

const inputClass =
  "w-full rounded-xl border border-border bg-muted px-4 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary/60 focus:outline-none focus:ring-2 focus:ring-primary/10";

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

function getReadableVideoLabel(playbackUrl: string): string {
  const trimmed = playbackUrl.trim();
  if (!trimmed) return "";
  const cleanPath = trimmed.split("?")[0] ?? trimmed;
  const parts = cleanPath.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? cleanPath;
}

interface ArtworkCardProps {
  label: string;
  hint: string;
  aspectClass: string;
  currentUrl: string;
  newFile: File | null;
  newPreviewUrl: string;
  isCleared?: boolean;
  canRemove?: boolean;
  disabled?: boolean;
  onSelectFile: (file: File | null) => void;
  onUrlChange: (url: string) => void;
  onRemove?: () => void;
  onRestore?: () => void;
}

function ArtworkCard({
  label,
  hint,
  aspectClass,
  currentUrl,
  newFile,
  newPreviewUrl,
  isCleared = false,
  canRemove = false,
  disabled = false,
  onSelectFile,
  onUrlChange,
  onRemove,
  onRestore,
}: ArtworkCardProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const displayedSrc = newPreviewUrl
    ? newPreviewUrl
    : isCleared
      ? ""
      : (resolveMediaUrl(currentUrl) ?? currentUrl);

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    if (disabled) return;
    const dropped = event.dataTransfer.files[0];
    if (dropped) onSelectFile(dropped);
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-semibold text-foreground">{label}</label>
        <div className="flex items-center gap-2">
          {newFile && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => onSelectFile(null)}
              className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-amber-400 disabled:opacity-50"
            >
              <RotateCcw className="h-3 w-3" /> Revert
            </button>
          )}
          {!newFile && canRemove && displayedSrc && onRemove && (
            <button
              type="button"
              disabled={disabled}
              onClick={onRemove}
              className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-red-400 disabled:opacity-50"
            >
              <Trash2 className="h-3 w-3" /> Remove
            </button>
          )}
          {!newFile && isCleared && onRestore && (
            <button
              type="button"
              disabled={disabled}
              onClick={onRestore}
              className="inline-flex items-center gap-1 text-xs text-primary hover:underline disabled:opacity-50"
            >
              <RotateCcw className="h-3 w-3" /> Restore
            </button>
          )}
        </div>
      </div>

      <div
        onDragEnter={(event) => {
          event.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragOver={(event) => event.preventDefault()}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`relative overflow-hidden rounded-xl border transition-colors ${
          dragging
            ? "border-primary bg-primary/10"
            : "border-border bg-muted/40"
        }`}
      >
        {displayedSrc ? (
          <div className={`relative w-full ${aspectClass} bg-black/40`}>
            <img
              src={displayedSrc}
              alt={`${label} preview`}
              className="h-full w-full object-cover"
            />
            {newFile && (
              <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-emerald-500/90 px-2.5 py-0.5 text-[11px] font-bold text-white shadow">
                <Check className="h-3 w-3" /> New file
              </span>
            )}
            <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/85 via-black/45 to-transparent p-3 pt-8">
              <span className="truncate text-[11px] text-white/80">
                {newFile
                  ? `${newFile.name} (${formatFileSize(newFile.size)})`
                  : hint}
              </span>
              <button
                type="button"
                disabled={disabled}
                onClick={() => inputRef.current?.click()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-white/15 px-2.5 py-1.5 text-xs font-semibold text-white backdrop-blur transition-colors hover:bg-primary disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" /> Replace
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
            className="flex w-full flex-col items-center justify-center px-4 py-9 text-center transition-colors hover:bg-muted/70 disabled:opacity-50"
          >
            <span className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-xl bg-card text-primary shadow-sm">
              <ImageIcon className="h-5 w-5" />
            </span>
            <span className="text-sm font-semibold text-foreground">
              Drop image here or click to upload
            </span>
            <span className="mt-1 text-xs text-muted-foreground">{hint}</span>
          </button>
        )}

        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/avif"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0] ?? null;
            if (file) onSelectFile(file);
            event.target.value = "";
          }}
        />
      </div>

      {!newFile && (
        <input
          value={isCleared ? "" : currentUrl}
          disabled={disabled}
          onChange={(event) => onUrlChange(event.target.value)}
          placeholder="Or paste image URL (https://...)"
          className="w-full rounded-xl border border-border bg-muted/70 px-3.5 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary/60 focus:outline-none"
        />
      )}
    </div>
  );
}

function MovieEditorForm({
  movie,
  presets,
}: {
  movie: Movie;
  presets: PricePreset[];
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const videoInputRef = useRef<HTMLInputElement>(null);
  const [videoDragging, setVideoDragging] = useState(false);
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

  // Poster & Backdrop replacement state
  const [posterFile, setPosterFile] = useState<File | null>(null);
  const [backdropFile, setBackdropFile] = useState<File | null>(null);
  const [clearBackdrop, setClearBackdrop] = useState(false);
  const [previewUrls, setPreviewUrls] = useState({ poster: "", backdrop: "" });
  const previewUrlsRef = useRef(previewUrls);

  const [form, setForm] = useState({
    title: movie.title,
    originalTitle: movie.originalTitle ?? "",
    overview: movie.overview,
    posterUrl: movie.posterUrl,
    backdropUrl: movie.backdropUrl ?? "",
    releaseYear: String(movie.releaseYear),
    runtimeMinutes: String(movie.runtimeMinutes),
    director: movie.director,
    cast: movie.cast.map((c) => c.name).join(", "),
    voteAverage: String(movie.voteAverage),
    trailerUrl: movie.trailerYoutubeId
      ? `https://youtube.com/watch?v=${movie.trailerYoutubeId}`
      : "",
    playbackUrl: movie.playbackUrl ?? "",
    publicationStatus: movie.publicationStatus as PublicationStatus,
    accessMode: movie.accessMode as AccessMode,
    priceSource: movie.priceSource as PriceSource,
    customPrice: String(movie.customPrice ?? ""),
    unlockDurationHours: String(movie.unlockDurationHours || 48),
    isFeatured: Boolean(movie.isFeatured),
  });

  const [selectedGenres, setSelectedGenres] = useState<string[]>(
    () => movie.genres,
  );
  const [customGenreInput, setCustomGenreInput] = useState("");

  const availableGenres = useMemo(
    () => Array.from(new Set([...BASE_GENRES, ...movie.genres, ...selectedGenres])),
    [movie.genres, selectedGenres],
  );

  useEffect(() => {
    previewUrlsRef.current = previewUrls;
  }, [previewUrls]);

  useEffect(() => {
    return () => {
      abortReasonRef.current = "paused";
      abortControllerRef.current?.abort();
      if (previewUrlsRef.current.poster) {
        URL.revokeObjectURL(previewUrlsRef.current.poster);
      }
      if (previewUrlsRef.current.backdrop) {
        URL.revokeObjectURL(previewUrlsRef.current.backdrop);
      }
    };
  }, []);

  const activePresets = presets.filter((p) => p.isActive);

  function resolvedPrice() {
    if (form.priceSource === "PRESET_1") return activePresets[0]?.amount ?? 0;
    if (form.priceSource === "PRESET_2") return activePresets[1]?.amount ?? 0;
    return Number(form.customPrice) || 0;
  }

  function handleSelectArtwork(field: "poster" | "backdrop", file: File | null) {
    if (field === "poster") {
      setPosterFile(file);
    } else {
      setBackdropFile(file);
      if (file) setClearBackdrop(false);
    }
    setPreviewUrls((current) => {
      if (current[field]) URL.revokeObjectURL(current[field]);
      return {
        ...current,
        [field]: file ? URL.createObjectURL(file) : "",
      };
    });
  }

  function toggleGenre(genre: string) {
    setSelectedGenres((current) =>
      current.includes(genre)
        ? current.filter((item) => item !== genre)
        : [...current, genre],
    );
  }

  function handleAddCustomGenre() {
    const trimmed = customGenreInput.trim();
    if (!trimmed) return;
    if (!selectedGenres.includes(trimmed)) {
      setSelectedGenres((current) => [...current, trimmed]);
    }
    setCustomGenreInput("");
  }

  function handleStageVideoFile(file: File | null) {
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
        setForm((current) => ({ ...current, runtimeMinutes: String(mins) }));
        toast.info(`Detected replacement video duration: ${mins} min`);
      }
    });
  }

  function handlePauseVideoUpload() {
    abortReasonRef.current = "paused";
    abortControllerRef.current?.abort();
  }

  async function handleCancelVideoUpload() {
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
    toast.info("Video upload cancelled and temporary chunks cleared");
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
      const parsedRuntime = Number(form.runtimeMinutes);
      const updated = await updateMovieApi(movie.id, {
        playbackUrl,
        ...(Number.isFinite(parsedRuntime) && parsedRuntime >= 1
          ? { runtimeMinutes: Math.round(parsedRuntime) }
          : {}),
      });
      setForm((current) => ({
        ...current,
        playbackUrl: updated.playbackUrl ?? playbackUrl,
        runtimeMinutes: String(updated.runtimeMinutes),
      }));
      setStagedVideoFile(null);
      completedVideoRef.current = null;
      setVideoUploadPct(0);
      setVideoChunkInfo(null);
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
      void queryClient.invalidateQueries({ queryKey: ["movies"] });
      toast.success(
        "Replacement video uploaded (100% lossless) and attached to movie!",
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

  function validateForm(): string | null {
    if (!form.title.trim()) return "Movie title is required";
    if (!form.overview.trim()) return "Movie description / overview is required";
    if (!posterFile && !form.posterUrl.trim()) {
      return "A poster image or URL is required";
    }
    if (selectedGenres.length === 0) return "Select at least one genre";
    const year = Number(form.releaseYear);
    if (!Number.isInteger(year) || year < 1888 || year > 2100) {
      return "Enter a valid release year (1888–2100)";
    }
    const runtime = Number(form.runtimeMinutes);
    if (!Number.isFinite(runtime) || runtime < 1) {
      return "Enter a valid runtime in minutes";
    }
    const rating = Number(form.voteAverage);
    if (
      form.voteAverage.trim() !== "" &&
      (!Number.isFinite(rating) || rating < 0 || rating > 10)
    ) {
      return "Rating must be between 0 and 10";
    }
    if (form.accessMode === "LOCKED" && resolvedPrice() <= 0) {
      return "Set a valid price for locked content";
    }
    return null;
  }

  const saveMutation = useMutation({
    mutationFn: async () => {
      let nextPlaybackUrl = form.playbackUrl;
      if (stagedVideoFile) {
        nextPlaybackUrl = await uploadStagedVideo(stagedVideoFile);
      }

      const ratingNum =
        form.voteAverage.trim() !== "" ? Number(form.voteAverage) : undefined;
      const customPriceNum =
        form.priceSource === "CUSTOM"
          ? Number(form.customPrice) || 0
          : undefined;
      const unlockHoursNum = Math.max(1, Number(form.unlockDurationHours) || 48);

      if (posterFile || backdropFile) {
        const formData = new FormData();
        if (posterFile) formData.append("poster", posterFile);
        else formData.append("posterUrl", form.posterUrl.trim());

        if (backdropFile) {
          formData.append("backdrop", backdropFile);
        } else if (clearBackdrop) {
          formData.append("clearBackdrop", "true");
        } else {
          formData.append("backdropUrl", form.backdropUrl.trim());
        }

        formData.append("title", form.title.trim());
        formData.append("originalTitle", form.originalTitle.trim());
        formData.append("overview", form.overview.trim());
        formData.append("genres", JSON.stringify(selectedGenres));
        formData.append("releaseYear", String(Math.round(Number(form.releaseYear))));
        formData.append(
          "runtimeMinutes",
          String(Math.round(Number(form.runtimeMinutes))),
        );
        formData.append("director", form.director.trim());
        formData.append("cast", form.cast);
        if (ratingNum !== undefined) {
          formData.append("voteAverage", String(ratingNum));
        }
        formData.append("publicationStatus", form.publicationStatus);
        formData.append("playbackUrl", nextPlaybackUrl.trim());
        formData.append("trailerUrl", form.trailerUrl.trim());
        formData.append("accessMode", form.accessMode);
        formData.append("priceSource", form.priceSource);
        if (customPriceNum !== undefined) {
          formData.append("customPrice", String(customPriceNum));
        }
        formData.append("unlockDurationHours", String(unlockHoursNum));
        formData.append("isFeatured", String(form.isFeatured));

        return updateMovieApi(movie.id, formData);
      }

      return updateMovieApi(movie.id, {
        title: form.title.trim(),
        originalTitle: form.originalTitle.trim(),
        overview: form.overview.trim(),
        posterUrl: form.posterUrl.trim(),
        backdropUrl: clearBackdrop ? "" : form.backdropUrl.trim(),
        clearBackdrop,
        genres: selectedGenres,
        releaseYear: Math.round(Number(form.releaseYear)),
        runtimeMinutes: Math.round(Number(form.runtimeMinutes)),
        director: form.director.trim(),
        cast: form.cast,
        voteAverage: ratingNum,
        publicationStatus: form.publicationStatus,
        playbackUrl: nextPlaybackUrl.trim(),
        trailerUrl: form.trailerUrl.trim(),
        accessMode: form.accessMode,
        priceSource: form.priceSource,
        customPrice: customPriceNum,
        unlockDurationHours: unlockHoursNum,
        isFeatured: form.isFeatured,
      });
    },
    onSuccess: (updated) => {
      setStagedVideoFile(null);
      completedVideoRef.current = null;
      toast.success(`Saved changes to "${updated.title}"`);
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
      void queryClient.invalidateQueries({ queryKey: ["movies"] });
      navigate("/admin/content");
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
    const error = validateForm();
    if (error) {
      toast.error(error);
      return;
    }
    saveMutation.mutate();
  }

  const effectivePosterSrc =
    previewUrls.poster ||
    resolveMediaUrl(form.posterUrl) ||
    resolveMediaUrl(movie.posterUrl) ||
    movie.posterUrl;
  const isBusy = saveMutation.isPending || videoUploading;
  const currentVideoLabel = getReadableVideoLabel(form.playbackUrl);

  return (
    <div className="mx-auto max-w-6xl">
      <button
        type="button"
        onClick={() => navigate("/admin/content")}
        className="mb-5 flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronLeft className="h-4 w-4" /> Back to Content
      </button>

      {/* Header with live preview & primary actions */}
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-4 min-w-0">
          <img
            src={effectivePosterSrc}
            alt={form.title || movie.title}
            className="aspect-[2/3] w-20 shrink-0 rounded-xl border border-border object-cover"
          />
          <div className="min-w-0">
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-[0.16em] text-primary">
                Edit Movie
              </span>
              {form.publicationStatus === "PUBLISHED" ? (
                <Link
                  to={`/movie/${movie.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
                >
                  View page <ExternalLink className="h-3 w-3" />
                </Link>
              ) : null}
            </div>
            <h1 className="truncate text-2xl font-bold text-foreground">
              {form.title || movie.title}
            </h1>
            <p className="text-sm text-muted-foreground">
              {form.releaseYear || movie.releaseYear} ·{" "}
              {form.director || "Unknown Director"} ·{" "}
              {form.runtimeMinutes || movie.runtimeMinutes} min
            </p>
            <p className="mt-1 line-clamp-2 max-w-2xl text-xs text-muted-foreground">
              {form.overview || "No description yet."}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button
            variant="ghost"
            disabled={isBusy}
            onClick={() => navigate("/admin/content")}
          >
            Cancel
          </Button>
          <Button loading={isBusy} onClick={handleSave}>
            <Save className="h-4 w-4" /> Save Changes
          </Button>
        </div>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        {/* Left main column: Media & Movie Details */}
        <div className="space-y-6">
          {/* Media Files: Video Replacement + Cover Artwork */}
          <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
            <div className="mb-5 flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <FileVideo className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-base font-bold text-foreground">
                  Media Files & Artwork
                </h2>
                <p className="text-xs text-muted-foreground">
                  Replace the movie video file or update poster and backdrop
                  covers
                </p>
              </div>
            </div>

            {/* Movie video replacement block */}
            <div className="space-y-3 border-b border-border pb-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-foreground">
                  Movie Video
                </label>
                {form.playbackUrl.trim() ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-400">
                    <Check className="h-3 w-3" /> Current video:{" "}
                    <span className="max-w-[220px] truncate font-mono">
                      {currentVideoLabel}
                    </span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/25 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-amber-400">
                    No video attached
                  </span>
                )}
              </div>

              {stagedVideoFile ? (
                <div className="overflow-hidden rounded-xl border border-primary/40 bg-primary/5">
                  <div className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
                      <FileVideo className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-foreground">
                        Replacement selected: {stagedVideoFile.name}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {formatFileSize(stagedVideoFile.size)} · Ready to
                        replace current movie file (100% lossless chunks)
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {!videoUploading && !videoPaused && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleReplaceVideoNow()}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-red-700"
                          >
                            <RefreshCw className="h-3.5 w-3.5" /> Upload &
                            Replace Now
                          </button>
                          <button
                            type="button"
                            onClick={() => handleStageVideoFile(null)}
                            className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:text-red-400"
                          >
                            <X className="h-3.5 w-3.5" /> Clear
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/\.(mkv|mov)$/i.test(stagedVideoFile.name) && (
                    <div className="mx-4 mb-3 flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                      <p className="leading-relaxed">
                        <strong>Note:</strong>{" "}
                        <code>
                          {stagedVideoFile.name.split(".").pop()?.toUpperCase()}
                        </code>{" "}
                        files will be auto-remuxed when FFmpeg is available, or
                        use <strong>MP4 (H.264 + AAC)</strong> for universal
                        browser streaming.
                      </p>
                    </div>
                  )}

                  {(videoUploading || videoPaused) && (
                    <div className="border-t border-primary/20 px-4 py-3">
                      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                          {videoChunkInfo?.phase === "retrying" ? (
                            <WifiOff className="h-3.5 w-3.5 animate-pulse text-amber-400" />
                          ) : null}
                          {videoPaused
                            ? "Upload paused — progress saved"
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
                                onClick={handlePauseVideoUpload}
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
                              onClick={() => void handleCancelVideoUpload()}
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
                    if (dropped) handleStageVideoFile(dropped);
                  }}
                  className={`flex w-full flex-col items-center justify-center rounded-xl border border-dashed px-4 py-6 text-center transition-colors disabled:opacity-50 ${
                    videoDragging
                      ? "border-primary bg-primary/10"
                      : "border-border bg-muted/40 hover:border-primary/50 hover:bg-muted/70"
                  }`}
                >
                  <span className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-xl bg-card text-primary shadow-sm">
                    <Upload className="h-5 w-5" />
                  </span>
                  <span className="text-sm font-semibold text-foreground">
                    {form.playbackUrl.trim()
                      ? "Drop a new video here or click to replace the current movie"
                      : "Drop movie video here or click to upload"}
                  </span>
                  <span className="mt-1 text-xs text-muted-foreground">
                    MP4 (H.264/AAC recommended), WebM, MKV or MOV · up to 25 GB
                    via resumable 10 MB chunks. Old uploaded video is cleaned up
                    automatically.
                  </span>
                </button>
              )}

              <input
                ref={videoInputRef}
                type="file"
                accept="video/mp4,video/webm,video/x-matroska,video/quicktime"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0] ?? null;
                  if (file) handleStageVideoFile(file);
                  event.target.value = "";
                }}
              />

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-[11px] font-medium text-muted-foreground">
                    Playback URL (direct path or external URL)
                  </label>
                  {form.playbackUrl.trim() && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        setForm((current) => ({ ...current, playbackUrl: "" }))
                      }
                      className="text-[11px] text-muted-foreground hover:text-red-400 disabled:opacity-50"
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

            {/* Cover Images: Poster & Backdrop */}
            <div className="mt-6 grid gap-5 sm:grid-cols-2">
              <ArtworkCard
                label="Poster Cover *"
                hint="JPG, PNG, WebP · 2:3 ratio"
                aspectClass="aspect-[2/3] max-h-72"
                currentUrl={form.posterUrl}
                newFile={posterFile}
                newPreviewUrl={previewUrls.poster}
                disabled={isBusy}
                onSelectFile={(file) => handleSelectArtwork("poster", file)}
                onUrlChange={(url) =>
                  setForm((current) => ({ ...current, posterUrl: url }))
                }
              />
              <ArtworkCard
                label="Backdrop Cover"
                hint="JPG, PNG, WebP · 16:9 ratio"
                aspectClass="aspect-video max-h-72"
                currentUrl={form.backdropUrl}
                newFile={backdropFile}
                newPreviewUrl={previewUrls.backdrop}
                isCleared={clearBackdrop}
                canRemove
                disabled={isBusy}
                onSelectFile={(file) => handleSelectArtwork("backdrop", file)}
                onUrlChange={(url) => {
                  setClearBackdrop(false);
                  setForm((current) => ({ ...current, backdropUrl: url }));
                }}
                onRemove={() => {
                  handleSelectArtwork("backdrop", null);
                  setClearBackdrop(true);
                }}
                onRestore={() => setClearBackdrop(false)}
              />
            </div>
          </section>

          {/* Movie Details */}
          <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
            <div className="mb-5 flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-500/10 text-blue-400">
                <Info className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-base font-bold text-foreground">
                  Movie Details
                </h2>
                <p className="text-xs text-muted-foreground">
                  Edit title, description, cast, runtime, genres, and trailer
                </p>
              </div>
            </div>

            <div className="mb-5">
              <ImdbLookupBox
                title={form.title}
                releaseYear={form.releaseYear}
                type="movie"
                disabled={isBusy}
                onRatingFetched={(imdb) => {
                  if (imdb.imdbRating !== undefined) {
                    setForm((current) => ({
                      ...current,
                      voteAverage: String(imdb.imdbRating),
                    }));
                  }
                }}
                onApplyMetadata={(imdb) => {
                  setForm((current) => ({
                    ...current,
                    title: imdb.title || current.title,
                    overview: imdb.overview || current.overview,
                    releaseYear: imdb.releaseYear
                      ? String(imdb.releaseYear)
                      : current.releaseYear,
                    runtimeMinutes: imdb.runtimeMinutes
                      ? String(imdb.runtimeMinutes)
                      : current.runtimeMinutes,
                    director: imdb.director || current.director,
                    cast: imdb.cast || current.cast,
                    voteAverage:
                      imdb.imdbRating !== undefined
                        ? String(imdb.imdbRating)
                        : current.voteAverage,
                  }));
                  if (imdb.genres.length > 0) {
                    setSelectedGenres(imdb.genres);
                  }
                  toast.success("Applied IMDb metadata to form");
                }}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                  Movie title *
                </label>
                <input
                  value={form.title}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      title: event.target.value,
                    }))
                  }
                  placeholder="e.g. The Last Horizon"
                  className={inputClass}
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                  Original title
                </label>
                <input
                  value={form.originalTitle}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      originalTitle: event.target.value,
                    }))
                  }
                  placeholder="Original language title"
                  className={inputClass}
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                  Description / Overview *
                </label>
                <textarea
                  value={form.overview}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      overview: event.target.value,
                    }))
                  }
                  rows={5}
                  maxLength={2000}
                  placeholder="Write a compelling summary of the movie..."
                  className={`${inputClass} resize-y`}
                />
                <p className="mt-1 text-right text-[11px] text-muted-foreground">
                  {form.overview.length}/2000
                </p>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                  Release year *
                </label>
                <input
                  type="number"
                  min="1888"
                  max="2100"
                  value={form.releaseYear}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      releaseYear: event.target.value,
                    }))
                  }
                  className={inputClass}
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                  Runtime (minutes) *
                </label>
                <input
                  type="number"
                  min="1"
                  value={form.runtimeMinutes}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      runtimeMinutes: event.target.value,
                    }))
                  }
                  placeholder="e.g. 126"
                  className={inputClass}
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                  Director
                </label>
                <input
                  value={form.director}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      director: event.target.value,
                    }))
                  }
                  placeholder="Director name"
                  className={inputClass}
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                  Rating (0 – 10)
                </label>
                <input
                  type="number"
                  min="0"
                  max="10"
                  step="0.1"
                  value={form.voteAverage}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      voteAverage: event.target.value,
                    }))
                  }
                  placeholder="e.g. 8.5"
                  className={inputClass}
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                  Cast
                </label>
                <input
                  value={form.cast}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      cast: event.target.value,
                    }))
                  }
                  placeholder="Separate actor names with commas"
                  className={inputClass}
                />
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Existing cast roles and photos are preserved for matching
                  names.
                </p>
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                  Trailer YouTube URL
                </label>
                <input
                  type="url"
                  value={form.trailerUrl}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      trailerUrl: event.target.value,
                    }))
                  }
                  placeholder="https://youtube.com/watch?v=..."
                  className={inputClass}
                />
              </div>
            </div>

            {/* Genres */}
            <div className="mt-5 border-t border-border pt-5">
              <label className="mb-3 block text-xs font-semibold text-muted-foreground">
                Genres *{" "}
                <span className="font-normal">· select all that apply</span>
              </label>
              <div className="flex flex-wrap gap-2">
                {availableGenres.map((genre) => {
                  const selected = selectedGenres.includes(genre);
                  return (
                    <button
                      key={genre}
                      type="button"
                      onClick={() => toggleGenre(genre)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                        selected
                          ? "border-primary bg-primary text-white"
                          : "border-border bg-muted text-muted-foreground hover:border-primary/40 hover:text-foreground"
                      }`}
                    >
                      {selected && <Check className="mr-1 inline h-3 w-3" />}
                      {formatGenreLabel(genre)}
                    </button>
                  );
                })}
              </div>

              <div className="mt-3 flex gap-2">
                <input
                  value={customGenreInput}
                  onChange={(event) => setCustomGenreInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      handleAddCustomGenre();
                    }
                  }}
                  placeholder="Add custom genre (e.g. Western, History)..."
                  className="max-w-xs flex-1 rounded-xl border border-border bg-muted px-3.5 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary/60 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddCustomGenre}
                  className="inline-flex items-center gap-1 rounded-xl border border-border bg-muted px-3 py-2 text-xs font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary"
                >
                  <Plus className="h-3.5 w-3.5" /> Add
                </button>
              </div>
            </div>
          </section>

          <div className="flex items-center justify-end gap-3">
            <Button
              variant="ghost"
              disabled={isBusy}
              onClick={() => navigate("/admin/content")}
            >
              Cancel
            </Button>
            <Button loading={isBusy} onClick={handleSave}>
              <Save className="h-4 w-4" /> Save Changes
            </Button>
          </div>
        </div>

        {/* Right sticky sidebar: Access, Pricing, Publishing, Featured */}
        <aside className="space-y-6 lg:sticky lg:top-6">
          {/* Publishing */}
          <section className="rounded-2xl border border-border bg-card p-5">
            <h2 className="mb-3 text-sm font-bold text-foreground">
              Publication
            </h2>
            <div className="grid grid-cols-2 gap-2">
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
                  className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-bold transition-colors ${
                    form.publicationStatus === status
                      ? "bg-primary text-white"
                      : "bg-muted text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {status === "PUBLISHED" ? (
                    <Eye className="h-4 w-4" />
                  ) : (
                    <EyeOff className="h-4 w-4" />
                  )}
                  {status}
                </button>
              ))}
            </div>

            <label className="mt-4 flex cursor-pointer items-center justify-between rounded-xl border border-border bg-muted/50 p-3">
              <span className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-amber-400" />
                <span>
                  <span className="block text-xs font-bold text-foreground">
                    Featured title
                  </span>
                  <span className="block text-[11px] text-muted-foreground">
                    Promote on the home page
                  </span>
                </span>
              </span>
              <input
                type="checkbox"
                checked={form.isFeatured}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    isFeatured: event.target.checked,
                  }))
                }
                className="h-4 w-4 accent-primary"
              />
            </label>
          </section>

          {/* Access & Pricing */}
          <section className="rounded-2xl border border-border bg-card p-5">
            <h2 className="mb-3 text-sm font-bold text-foreground">
              Access & Pricing
            </h2>
            <div className="mb-4 grid grid-cols-2 gap-2">
              {(["FREE", "LOCKED"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() =>
                    setForm((current) => ({ ...current, accessMode: mode }))
                  }
                  className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs font-bold transition-colors ${
                    form.accessMode === mode
                      ? "bg-primary text-white"
                      : "bg-muted text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {mode === "FREE" ? (
                    <Unlock className="h-4 w-4" />
                  ) : (
                    <Lock className="h-4 w-4" />
                  )}
                  {mode}
                </button>
              ))}
            </div>

            {form.accessMode === "LOCKED" && (
              <div className="space-y-3 border-t border-border pt-4">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                    Price Source
                  </label>
                  <div className="flex flex-col gap-1.5">
                    {(
                      [
                        {
                          label: activePresets[0]
                            ? `${activePresets[0].name} (${activePresets[0].amount.toLocaleString("vi-VN")} VND)`
                            : "Default Price 1",
                          value: "PRESET_1" as PriceSource,
                        },
                        {
                          label: activePresets[1]
                            ? `${activePresets[1].name} (${activePresets[1].amount.toLocaleString("vi-VN")} VND)`
                            : "Default Price 2",
                          value: "PRESET_2" as PriceSource,
                        },
                        {
                          label: "Custom Price",
                          value: "CUSTOM" as PriceSource,
                        },
                      ] as const
                    ).map(({ label, value }) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() =>
                          setForm((current) => ({
                            ...current,
                            priceSource: value,
                          }))
                        }
                        disabled={value === "PRESET_2" && !activePresets[1]}
                        className={`rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                          form.priceSource === value
                            ? "bg-primary text-white"
                            : "bg-muted text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {form.priceSource === "CUSTOM" && (
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                      Custom Price (VND)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={form.customPrice}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          customPrice: event.target.value,
                        }))
                      }
                      placeholder="e.g. 5000"
                      className={inputClass}
                    />
                  </div>
                )}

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
                    placeholder="Hours"
                    className={inputClass}
                  />
                  <p className="mt-1 text-xs text-muted-foreground">
                    {Number(form.unlockDurationHours) >= 24
                      ? `${Math.round(Number(form.unlockDurationHours) / 24)} day${
                          Math.round(Number(form.unlockDurationHours) / 24) !== 1
                            ? "s"
                            : ""
                        }`
                      : `${form.unlockDurationHours} hours`}
                  </p>
                </div>

                {/* Live card preview */}
                <div className="border-t border-border pt-3">
                  <p className="mb-2 text-xs font-semibold text-muted-foreground">
                    Preview: User-facing locked card
                  </p>
                  <div className="relative w-28 overflow-hidden rounded-xl border border-border">
                    <img
                      src={effectivePosterSrc}
                      alt=""
                      className="aspect-[2/3] w-full object-cover opacity-60"
                    />
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-black/30">
                      <Lock className="h-5 w-5 text-white" />
                      <span className="rounded-full bg-black/60 px-2 py-0.5 text-xs font-semibold text-white">
                        {resolvedPrice().toLocaleString("vi-VN")} VND
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}

export default function AdminMovieEditorPage() {
  const { movieId } = useParams<{ movieId: string }>();
  const navigate = useNavigate();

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

  const movie = contentQuery.data?.movies.find((m) => m.id === movieId);

  if (!movie) {
    return (
      <div className="py-16 text-center">
        <p className="text-muted-foreground">Movie not found.</p>
        <button
          type="button"
          onClick={() => navigate("/admin/content")}
          className="mt-2 text-sm text-primary hover:underline"
        >
          Back to Content
        </button>
      </div>
    );
  }

  return (
    <MovieEditorForm
      key={movie.id}
      movie={movie}
      presets={pricingQuery.data?.presets ?? []}
    />
  );
}
