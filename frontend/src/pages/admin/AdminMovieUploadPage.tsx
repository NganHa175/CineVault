import {
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type DragEvent,
} from "react";
import { useNavigate, useSearchParams } from "react-router";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  FileVideo,
  Film,
  Image,
  Info,
  Lock,
  Pause,
  Play,
  Save,
  Sparkles,
  TrendingUp,
  Tv,
  Upload,
  WifiOff,
  X,
} from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import Button from "@/components/ui/Button";
import AdminSeriesEpisodeUploadTab from "@/features/admin/AdminSeriesEpisodeUploadTab";
import ImdbLookupBox from "@/features/admin/ImdbLookupBox";
import {
  buildFileFingerprint,
  cancelChunkUploadSession,
  formatEta,
  uploadVideoInChunks,
  UploadAbortedError,
  type ChunkUploadProgress,
} from "@/lib/chunkedUpload";
import { formatGenreLabel, formatVND } from "@/lib/format";
import { getErrorMessage } from "@/services/apiClient";
import { getPricingSettings, uploadMovieApi } from "@/services/adminService";
import {
  predictUpcomingMovieApi,
  type PopularityPrediction,
} from "@/services/recommendationService";
import type { AccessMode, PriceSource, PublicationStatus } from "@/types";

type UploadField = "video" | "poster" | "backdrop";

interface FileDropzoneProps {
  accept: string;
  description: string;
  file: File | null;
  icon: ComponentType<{ className?: string }>;
  label: string;
  onChange: (file: File | null) => void;
  previewUrl?: string;
}

const GENRES = [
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
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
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

function FileDropzone({
  accept,
  description,
  file,
  icon: Icon,
  label,
  onChange,
  previewUrl,
}: FileDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  function handleDrop(event: DragEvent<HTMLButtonElement>) {
    event.preventDefault();
    setDragging(false);
    const droppedFile = event.dataTransfer.files[0];
    if (droppedFile) onChange(droppedFile);
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <label className="text-xs font-semibold text-foreground">{label}</label>
        {file && (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-red-400"
          >
            <X className="h-3 w-3" /> Remove
          </button>
        )}
      </div>

      {file ? (
        <div className="relative overflow-hidden rounded-xl border border-border bg-muted">
          {previewUrl ? (
            <img
              src={previewUrl}
              alt={`${label} preview`}
              className="h-40 w-full object-cover"
            />
          ) : (
            <div className="flex h-32 items-center justify-center bg-black/20">
              <FileVideo className="h-10 w-10 text-primary" />
            </div>
          )}
          <div className="flex items-center gap-3 border-t border-border px-4 py-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10">
              <Check className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-foreground">
                {file.name}
              </p>
              <p className="text-[11px] text-muted-foreground">
                {formatFileSize(file.size)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="text-xs font-semibold text-primary hover:text-red-400"
            >
              Replace
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragEnter={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragOver={(event) => event.preventDefault()}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`flex w-full flex-col items-center justify-center rounded-xl border border-dashed px-4 py-8 text-center transition-colors ${
            dragging
              ? "border-primary bg-primary/10"
              : "border-border bg-muted/40 hover:border-primary/50 hover:bg-muted/70"
          }`}
        >
          <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-card text-primary shadow-sm">
            <Icon className="h-5 w-5" />
          </span>
          <span className="text-sm font-semibold text-foreground">
            Drop file here or click to browse
          </span>
          <span className="mt-1 text-xs text-muted-foreground">
            {description}
          </span>
        </button>
      )}

      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(event) => onChange(event.target.files?.[0] ?? null)}
      />
    </div>
  );
}

const MOVIE_UPLOAD_DRAFT_KEY = "cinevault_movie_upload_draft";

interface SavedUploadDraft {
  form: {
    title: string;
    originalTitle: string;
    overview: string;
    releaseYear: string;
    runtimeMinutes: string;
    director: string;
    cast: string;
    voteAverage?: string;
    trailerUrl: string;
    accessMode: AccessMode;
    priceSource: PriceSource;
    customPrice: string;
    unlockDurationHours: string;
    publicationStatus: PublicationStatus;
    featured: boolean;
  };
  selectedGenres: string[];
}

function loadSavedUploadDraft(): SavedUploadDraft | null {
  try {
    const raw = localStorage.getItem(MOVIE_UPLOAD_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedUploadDraft>;
    if (
      parsed &&
      typeof parsed === "object" &&
      parsed.form &&
      Array.isArray(parsed.selectedGenres)
    ) {
      return parsed as SavedUploadDraft;
    }
  } catch {
    // Ignore corrupted draft
  }
  return null;
}

export default function AdminMovieUploadPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab: "movie" | "episode" =
    searchParams.get("tab") === "episode" ? "episode" : "movie";
  const queryClient = useQueryClient();

  function switchTab(next: "movie" | "episode") {
    if (isUploading) {
      toast.info("Pause or cancel the active movie upload before switching tabs");
      return;
    }
    if (next === "movie") {
      setSearchParams({}, { replace: true });
    } else {
      setSearchParams({ tab: "episode" }, { replace: true });
    }
  }

  const { data: pricingData } = useQuery({
    queryKey: ["admin", "pricing"],
    queryFn: getPricingSettings,
  });

  const presets = (pricingData?.presets ?? []).filter(
    (preset) => preset.isActive,
  );
  const [files, setFiles] = useState<Record<UploadField, File | null>>({
    video: null,
    poster: null,
    backdrop: null,
  });
  const [previewUrls, setPreviewUrls] = useState({ poster: "", backdrop: "" });
  const previewUrlsRef = useRef(previewUrls);

  const [initialDraft] = useState<SavedUploadDraft | null>(() =>
    loadSavedUploadDraft(),
  );
  const [selectedGenres, setSelectedGenres] = useState<string[]>(
    () => initialDraft?.selectedGenres ?? [],
  );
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
  const [predicting, setPredicting] = useState(false);
  const [prediction, setPrediction] = useState<PopularityPrediction | null>(
    null,
  );
  const [form, setForm] = useState(
    () =>
      initialDraft?.form ?? {
        title: "",
        originalTitle: "",
        overview: "",
        releaseYear: String(new Date().getFullYear()),
        runtimeMinutes: "",
        director: "",
        cast: "",
        voteAverage: "",
        trailerUrl: "",
        accessMode: "FREE" as AccessMode,
        priceSource: "PRESET_1" as PriceSource,
        customPrice: "",
        unlockDurationHours: "24",
        publicationStatus: "PUBLISHED" as PublicationStatus,
        featured: false,
      },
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

  function updateFile(field: UploadField, file: File | null) {
    setFiles((current) => ({ ...current, [field]: file }));
    if (field === "video") {
      completedVideoRef.current = null;
      if (file) {
        void readVideoDurationMinutes(file).then((mins) => {
          if (mins) {
            setForm((current) =>
              current.runtimeMinutes
                ? current
                : { ...current, runtimeMinutes: String(mins) },
            );
          }
        });
      }
    }
    if (field === "poster" || field === "backdrop") {
      setPreviewUrls((current) => {
        if (current[field]) URL.revokeObjectURL(current[field]);
        return {
          ...current,
          [field]: file ? URL.createObjectURL(file) : "",
        };
      });
    }
  }

  function toggleGenre(genre: string) {
    setSelectedGenres((current) =>
      current.includes(genre)
        ? current.filter((item) => item !== genre)
        : [...current, genre],
    );
  }

  function resolvedPrice() {
    if (form.priceSource === "PRESET_1") return presets[0]?.amount ?? 0;
    if (form.priceSource === "PRESET_2") return presets[1]?.amount ?? 0;
    return Number(form.customPrice) || 0;
  }

  function validate() {
    if (!form.title.trim()) return "Enter a movie title";
    if (!form.overview.trim()) return "Enter a movie overview";
    if (!files.video) return "Select a movie video file";
    if (!files.poster) return "Select a poster image";
    if (selectedGenres.length === 0) return "Select at least one genre";
    if (!form.releaseYear || Number(form.releaseYear) < 1888) {
      return "Enter a valid release year";
    }
    if (!form.runtimeMinutes || Number(form.runtimeMinutes) <= 0) {
      return "Enter a valid runtime";
    }
    if (form.accessMode === "LOCKED" && resolvedPrice() <= 0) {
      return "Set a valid price";
    }
    return null;
  }

  function handleSaveDraft() {
    if (!form.title.trim()) {
      toast.error("Enter a movie title before saving");
      return;
    }
    try {
      const payload: SavedUploadDraft = { form, selectedGenres };
      localStorage.setItem(MOVIE_UPLOAD_DRAFT_KEY, JSON.stringify(payload));
      toast.success("Movie draft saved locally");
    } catch {
      toast.error("Could not save draft to browser storage");
    }
  }

  async function handlePredictPopularity() {
    if (
      !form.title.trim() ||
      !form.overview.trim() ||
      selectedGenres.length === 0
    ) {
      toast.error("Enter title, overview, and at least one genre to predict");
      return;
    }
    setPredicting(true);
    try {
      const result = await predictUpcomingMovieApi({
        title: form.title.trim(),
        overview: form.overview.trim(),
        genres: selectedGenres,
        director: form.director.trim() || undefined,
        cast: form.cast.trim() || undefined,
      });
      setPrediction(result);
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not run popularity prediction"));
    } finally {
      setPredicting(false);
    }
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
    toast.info("Upload cancelled and temporary chunks cleared");
  }

  async function handleUpload() {
    const error = validate();
    if (error) {
      toast.error(error);
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    abortReasonRef.current = "paused";
    setIsUploading(true);
    setIsPaused(false);
    setUploadProgress((prev) => Math.max(prev, 1));

    try {
      const videoFile = files.video!;
      const fingerprint = buildFileFingerprint(videoFile);
      let playbackUrl: string;

      if (completedVideoRef.current?.fingerprint === fingerprint) {
        playbackUrl = completedVideoRef.current.playbackUrl;
        setUploadProgress(99);
      } else {
        const res = await uploadVideoInChunks(videoFile, {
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
      formData.append("poster", files.poster!);
      if (files.backdrop) formData.append("backdrop", files.backdrop);

      formData.append("title", form.title.trim());
      if (form.originalTitle.trim()) {
        formData.append("originalTitle", form.originalTitle.trim());
      }
      formData.append("overview", form.overview.trim());
      if (form.trailerUrl.trim()) {
        formData.append("trailerUrl", form.trailerUrl.trim());
      }
      formData.append("genres", JSON.stringify(selectedGenres));
      formData.append("releaseYear", String(Number(form.releaseYear)));
      formData.append("runtimeMinutes", String(Number(form.runtimeMinutes)));
      if (form.director.trim()) {
        formData.append("director", form.director.trim());
      }
      if (form.cast.trim()) {
        formData.append("cast", form.cast.trim());
      }
      if (form.voteAverage && form.voteAverage.trim() !== "") {
        formData.append("voteAverage", String(Number(form.voteAverage)));
      }
      formData.append("accessMode", form.accessMode);
      formData.append("priceSource", form.priceSource);
      if (form.priceSource === "CUSTOM") {
        formData.append("customPrice", String(Number(form.customPrice) || 0));
      }
      formData.append(
        "unlockDurationHours",
        String(Number(form.unlockDurationHours) || 24),
      );
      formData.append("publicationStatus", form.publicationStatus);
      formData.append("isFeatured", String(form.featured));

      const uploadedMovie = await uploadMovieApi(formData);
      setUploadProgress(100);
      latestProgressRef.current = 100;
      localStorage.removeItem(MOVIE_UPLOAD_DRAFT_KEY);

      void queryClient.invalidateQueries({ queryKey: ["admin"] });
      void queryClient.invalidateQueries({ queryKey: ["movies"] });

      toast.success(
        form.publicationStatus === "PUBLISHED"
          ? `"${uploadedMovie.title}" uploaded & ready to watch!`
          : `"${uploadedMovie.title}" uploaded as hidden`,
      );
      navigate("/admin/content");
    } catch (err) {
      if (err instanceof UploadAbortedError && err.reason === "paused") {
        setIsUploading(false);
        setIsPaused(true);
        toast.info("Upload paused — progress saved, click Resume to continue");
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

  return (
    <div className="mx-auto max-w-6xl">
      <button
        type="button"
        onClick={() => navigate("/admin/content")}
        className="mb-5 flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back to Content
      </button>

      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/15 text-primary">
              <Upload className="h-4 w-4" />
            </span>
            <span className="text-xs font-bold uppercase tracking-[0.18em] text-primary">
              Upload Studio
            </span>
          </div>
          <h1 className="text-2xl font-bold text-foreground">
            {activeTab === "movie"
              ? "Upload Movie"
              : "Upload Episode & Season"}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {activeTab === "movie"
              ? "Add the video, artwork, metadata, and access settings in one place."
              : "Create TV series or seasons and upload lossless episode videos up to 25 GB."}
          </p>
        </div>

        {activeTab === "movie" && (
          <div className="flex gap-2">
            <Button
              variant="secondary"
              onClick={handleSaveDraft}
              disabled={isUploading}
            >
              <Save className="h-4 w-4" /> Save Draft
            </Button>
            <Button onClick={handleUpload} disabled={isUploading}>
              {isPaused ? (
                <>
                  <Play className="h-4 w-4" /> Resume Upload
                </>
              ) : (
                <>
                  <Upload className="h-4 w-4" /> Upload Movie
                </>
              )}
            </Button>
          </div>
        )}
      </div>

      {/* Mode Switcher Tabs: Movie vs Episode / Season */}
      <div
        role="tablist"
        aria-label="Upload content type"
        className="mb-6 inline-flex rounded-2xl border border-border bg-card p-1.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "movie"}
          onClick={() => switchTab("movie")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
            activeTab === "movie"
              ? "bg-primary text-white shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Film className="h-4 w-4" />
          Movie
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "episode"}
          onClick={() => switchTab("episode")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors ${
            activeTab === "episode"
              ? "bg-primary text-white shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Tv className="h-4 w-4" />
          Episode / Season
        </button>
      </div>

      {activeTab === "episode" ? (
        <AdminSeriesEpisodeUploadTab presets={presets} />
      ) : (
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
                  ? "Upload paused — progress saved on server"
                  : chunkStatus?.statusMessage
                    ? chunkStatus.statusMessage
                    : chunkStatus?.resumed
                      ? "Resumed upload from previous checkpoint"
                      : "Uploading video in 10 MB lossless chunks"}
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
                  onClick={() => void handleUpload()}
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
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              {chunkStatus
                ? `${formatFileSize(chunkStatus.uploadedBytes)} / ${formatFileSize(chunkStatus.totalBytes)} · Chunk ${chunkStatus.completedChunks}/${chunkStatus.totalChunks}`
                : "Initializing resumable upload session..."}
            </span>
            {chunkStatus && isUploading && chunkStatus.speedMBps > 0 && (
              <span>
                {chunkStatus.speedMBps} MB/s
                {chunkStatus.etaSeconds
                  ? ` · ${formatEta(chunkStatus.etaSeconds)}`
                  : ""}
                {" · 100% original quality"}
              </span>
            )}
          </div>
        </div>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
            <div className="mb-5 flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <FileVideo className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-base font-bold text-foreground">
                  Media Files
                </h2>
                <p className="text-xs text-muted-foreground">
                  Upload source video and artwork
                </p>
              </div>
            </div>

            <div className="space-y-5">
              <FileDropzone
                label="Movie video *"
                accept="video/mp4,video/webm,video/x-matroska,video/quicktime"
                description="MP4 (H.264/AAC recommended), WebM or MKV · up to 25 GB via parallel 10 MB resumable chunks (100% original quality)"
                file={files.video}
                onChange={(file) => updateFile("video", file)}
                icon={FileVideo}
              />
              {files.video &&
                /\.(mkv|mov)$/i.test(files.video.name) && (
                  <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                    <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-400" />
                    <p className="leading-relaxed">
                      <strong>Compatibility notice:</strong> This{" "}
                      <code>{files.video.name.split(".").pop()?.toUpperCase()}</code>{" "}
                      file will upload 100% losslessly, but Chrome/Edge cannot natively
                      decode some MKV/MOV codecs (e.g. AC3/DTS/HEVC). For universal
                      in-browser streaming on 10 GB+ movies,{" "}
                      <strong>MP4 (H.264 + AAC)</strong> is recommended.
                    </p>
                  </div>
                )}
              <div className="grid gap-5 sm:grid-cols-2">
                <FileDropzone
                  label="Poster *"
                  accept="image/png,image/jpeg,image/webp"
                  description="JPG, PNG or WebP · 2:3 ratio"
                  file={files.poster}
                  onChange={(file) => updateFile("poster", file)}
                  icon={Image}
                  previewUrl={previewUrls.poster}
                />
                <FileDropzone
                  label="Backdrop"
                  accept="image/png,image/jpeg,image/webp"
                  description="JPG, PNG or WebP · 16:9 ratio"
                  file={files.backdrop}
                  onChange={(file) => updateFile("backdrop", file)}
                  icon={Image}
                  previewUrl={previewUrls.backdrop}
                />
              </div>
            </div>
          </section>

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
                  Information shown throughout CineVault
                </p>
              </div>
            </div>

            <div className="mb-5">
              <ImdbLookupBox
                title={form.title}
                releaseYear={form.releaseYear}
                type="movie"
                disabled={isUploading}
                onRatingFetched={(imdb) => {
                  setForm((current) => ({
                    ...current,
                    voteAverage:
                      imdb.imdbRating !== undefined
                        ? String(imdb.imdbRating)
                        : current.voteAverage,
                    overview: current.overview.trim()
                      ? current.overview
                      : (imdb.overview ?? ""),
                    director: current.director.trim()
                      ? current.director
                      : (imdb.director ?? ""),
                    cast: current.cast.trim()
                      ? current.cast
                      : (imdb.cast ?? ""),
                    runtimeMinutes: current.runtimeMinutes
                      ? current.runtimeMinutes
                      : imdb.runtimeMinutes
                        ? String(imdb.runtimeMinutes)
                        : "",
                  }));
                  if (selectedGenres.length === 0 && imdb.genres.length > 0) {
                    setSelectedGenres(imdb.genres);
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
                  Overview *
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
                  maxLength={1000}
                  placeholder="Write a compelling summary of the movie..."
                  className={`${inputClass} resize-none`}
                />
                <p className="mt-1 text-right text-[11px] text-muted-foreground">
                  {form.overview.length}/1000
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
                  placeholder="Separate names with commas"
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                  IMDb Rating (0 – 10)
                </label>
                <input
                  type="number"
                  min="0"
                  max="10"
                  step="0.1"
                  value={form.voteAverage ?? ""}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      voteAverage: event.target.value,
                    }))
                  }
                  placeholder="Auto-filled from IMDb or enter 0–10"
                  className={inputClass}
                />
              </div>
              <div>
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

            <div className="mt-5 border-t border-border pt-5">
              <label className="mb-3 block text-xs font-semibold text-muted-foreground">
                Genres *{" "}
                <span className="font-normal">· select all that apply</span>
              </label>
              <div className="flex flex-wrap gap-2">
                {Array.from(new Set([...GENRES, ...selectedGenres])).map(
                  (genre) => {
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
            </div>
          </section>
        </div>

        <aside className="space-y-6 lg:sticky lg:top-6">
          <section className="rounded-2xl border border-border bg-card p-5">
            <div className="mb-4 flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/10 text-amber-400">
                <Lock className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-sm font-bold text-foreground">
                  Access & Pricing
                </h2>
                <p className="text-[11px] text-muted-foreground">
                  Choose how viewers can watch
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(["FREE", "LOCKED"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() =>
                    setForm((current) => ({ ...current, accessMode: mode }))
                  }
                  className={`rounded-xl border px-3 py-2.5 text-xs font-bold transition-colors ${
                    form.accessMode === mode
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-muted text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>

            {form.accessMode === "LOCKED" && (
              <div className="mt-4 space-y-4 border-t border-border pt-4">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                    Price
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
                    {presets[0] && (
                      <option value="PRESET_1">
                        {presets[0].name} · {formatVND(presets[0].amount)}
                      </option>
                    )}
                    {presets[1] && (
                      <option value="PRESET_2">
                        {presets[1].name} · {formatVND(presets[1].amount)}
                      </option>
                    )}
                    <option value="CUSTOM">Custom price</option>
                  </select>
                </div>
                {form.priceSource === "CUSTOM" && (
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                      Custom price (VND)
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
                    Unlock duration (hours)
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
                <div className="rounded-xl border border-border bg-muted/60 p-3">
                  <p className="text-[11px] text-muted-foreground">
                    Viewer price
                  </p>
                  <p className="mt-0.5 text-lg font-black text-foreground">
                    {formatVND(resolvedPrice())}
                  </p>
                </div>
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-border bg-card p-5">
            <h2 className="mb-4 text-sm font-bold text-foreground">
              Publishing
            </h2>
            <div className="space-y-2">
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
                  className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition-colors ${
                    form.publicationStatus === status
                      ? "border-primary bg-primary/10"
                      : "border-border bg-muted/50 hover:border-primary/30"
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-full border ${
                      form.publicationStatus === status
                        ? "border-primary bg-primary"
                        : "border-border"
                    }`}
                  >
                    {form.publicationStatus === status && (
                      <Check className="h-3 w-3 text-white" />
                    )}
                  </span>
                  <span>
                    <span className="block text-xs font-bold text-foreground">
                      {status === "PUBLISHED" ? "Publish now" : "Keep hidden"}
                    </span>
                    <span className="block text-[11px] text-muted-foreground">
                      {status === "PUBLISHED"
                        ? "Visible immediately in catalog"
                        : "Only admins can view it"}
                    </span>
                  </span>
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
                checked={form.featured}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    featured: event.target.checked,
                  }))
                }
                className="h-4 w-4 accent-primary"
              />
            </label>
          </section>

          <section className="rounded-2xl border border-border bg-card p-5">
            <div className="mb-3 flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400">
                <TrendingUp className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-sm font-bold text-foreground">
                  Popularity Forecast
                </h2>
                <p className="text-[11px] text-muted-foreground">
                  Content-based KNN prediction
                </p>
              </div>
            </div>

            <Button
              fullWidth
              size="sm"
              variant="secondary"
              loading={predicting}
              onClick={handlePredictPopularity}
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-400" />
              Predict Popularity
            </Button>

            {prediction && (
              <div className="mt-4 space-y-3 border-t border-border pt-4">
                <div className="flex items-center justify-between rounded-xl border border-border bg-muted/60 p-3">
                  <div>
                    <p className="text-[11px] text-muted-foreground">
                      Predicted Class
                    </p>
                    <p className="text-sm font-bold text-foreground">
                      {prediction.popularityClass} · {prediction.popularityLabel}
                    </p>
                  </div>
                  <span className="rounded-lg bg-primary/15 px-2.5 py-1 text-sm font-black text-primary">
                    {prediction.predictedRating.toFixed(1)}/10
                  </span>
                </div>

                <div>
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Top Similar Movies (KNN)
                  </p>
                  <div className="space-y-1.5">
                    {prediction.similarMovies.map((item) => (
                      <div
                        key={item.movie.id}
                        className="flex items-center justify-between gap-2 rounded-lg bg-muted/50 px-2.5 py-1.5 text-xs"
                      >
                        <span className="truncate font-medium text-foreground">
                          {item.movie.title}
                        </span>
                        <span className="flex-shrink-0 font-mono text-[11px] text-emerald-400">
                          {item.similarityScore}% (d={item.distance.toFixed(2)})
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </section>

          <div className="rounded-2xl border border-border bg-muted/30 p-4">
            <div className="mb-2 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              <p className="text-xs font-bold text-foreground">
                Before uploading
              </p>
            </div>
            <ul className="space-y-1.5 text-[11px] leading-relaxed text-muted-foreground">
              <li>• Use video files you have permission to distribute.</li>
              <li>• Poster should be 2:3 and backdrop should be 16:9.</li>
              <li>• Verify pricing and publishing status before upload.</li>
            </ul>
          </div>

          <div className="flex gap-2 lg:hidden">
            <Button
              fullWidth
              variant="secondary"
              onClick={handleSaveDraft}
              disabled={isUploading}
            >
              <Save className="h-4 w-4" /> Draft
            </Button>
            <Button fullWidth onClick={handleUpload} disabled={isUploading}>
              <Film className="h-4 w-4" /> Upload
            </Button>
          </div>
        </aside>
      </div>
        </>
      )}
    </div>
  );
}
