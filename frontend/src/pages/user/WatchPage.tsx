import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import {
  AlertTriangle,
  ArrowLeft,
  BadgeCheck,
  Captions,
  Check,
  ChevronRight,
  Clock3,
  Crown,
  Download,
  Expand,
  Heart,
  Languages,
  ListVideo,
  Lock,
  Maximize,
  Minimize,
  Pause,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Settings,
  Share2,
  SkipForward,
  Star,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import Button from "@/components/ui/Button";
import { WatchPageSkeleton } from "@/components/ui/Skeleton";
import UnlockModal from "@/features/movies/UnlockModal";
import { useAuth } from "@/hooks/useAuth";
import { formatVND } from "@/lib/format";
import { resolveMediaUrl } from "@/lib/mediaUrl";
import { getErrorMessage } from "@/services/apiClient";
import {
  getFavorites,
  getWatchHistory,
  saveWatchProgressApi,
  toggleFavoriteApi,
} from "@/services/collectionService";
import {
  getEpisodeWatchDetail,
  getMovieById,
} from "@/services/movieService";
import {
  getSimilarMovies,
  type SimilarMovieItem,
} from "@/services/recommendationService";
import type { Episode, Movie, Season, Series } from "@/types";

interface ResolvedContent {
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

type SubtitleOption = "OFF" | "EN" | "VI";
type QualityOption = "4K UHD" | "1080p HD" | "720p";

const PLAYBACK_SPEEDS = [0.75, 1, 1.25, 1.5, 2] as const;
const QUALITY_OPTIONS: QualityOption[] = ["4K UHD", "1080p HD", "720p"];
const SUBTITLE_OPTIONS: { value: SubtitleOption; label: string }[] = [
  { value: "OFF", label: "Off" },
  { value: "EN", label: "English" },
  { value: "VI", label: "Tiếng Việt" },
];

// --- Playback tuning -------------------------------------------------------
const PROGRESS_SAVE_INTERVAL_SECONDS = 10;
const RESUME_MIN_SECONDS = 5;
const NEXT_EPISODE_PREFETCH_SECONDS = 45;
const MAX_STREAM_RECOVERY_ATTEMPTS = 4;
const STALL_RECOVERY_TIMEOUT_MS = 15_000;
const RECOVERY_RESET_AFTER_MS = 30_000;
const MEDIA_TOKEN_REFRESH_MARGIN_MS = 60_000;
const WATCH_DETAIL_STALE_MS = 5 * 60_000;
const CONTROLS_HIDE_DELAY_MS = 2_500;

interface WatchLocationState {
  autoStart?: boolean;
}

/**
 * Decide where playback should resume:
 * - Ignore tiny offsets (< 5s) -> start from the beginning.
 * - If the viewer already reached the end credits (last 5% / last 10s) -> restart from 0
 *   instead of resuming into the credits.
 */
function resolveResumePoint(savedSeconds: number, durationSeconds: number) {
  if (!Number.isFinite(savedSeconds) || savedSeconds < RESUME_MIN_SECONDS) {
    return 0;
  }
  if (durationSeconds > 0) {
    const creditsTail = Math.max(10, durationSeconds * 0.05);
    if (durationSeconds - savedSeconds <= creditsTail) return 0;
  }
  return Math.floor(savedSeconds);
}

/**
 * Read the expiry timestamp of either:
 * - A signed `?token=` stream JWT (`exp` claim), OR
 * - An S3 SigV4 Pre-signed URL (`X-Amz-Date` + `X-Amz-Expires`).
 */
function getMediaTokenExpiryMs(url?: string): number | null {
  if (!url) return null;
  try {
    const parsedUrl = new URL(url, window.location.origin);

    // 1) S3 SigV4 Pre-signed URL (direct Object Storage / CDN streaming)
    const amzDate = parsedUrl.searchParams.get("X-Amz-Date");
    const amzExpires = parsedUrl.searchParams.get("X-Amz-Expires");
    if (amzDate && amzExpires) {
      const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(amzDate);
      const ttlSec = Number(amzExpires);
      if (m && Number.isFinite(ttlSec) && ttlSec > 0) {
        const signedAtMs = Date.UTC(
          Number(m[1]),
          Number(m[2]) - 1,
          Number(m[3]),
          Number(m[4]),
          Number(m[5]),
          Number(m[6]),
        );
        return signedAtMs + ttlSec * 1000;
      }
    }

    // 2) Signed proxy stream JWT (?token=...)
    const token = parsedUrl.searchParams.get("token");
    const payloadPart = token?.split(".")[1];
    if (!payloadPart) return null;
    const base64 = payloadPart.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const payload = JSON.parse(atob(padded)) as { exp?: unknown };
    return typeof payload.exp === "number" ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

function isMediaTokenStale(url?: string) {
  const expiresAt = getMediaTokenExpiryMs(url);
  return (
    expiresAt !== null && expiresAt - Date.now() < MEDIA_TOKEN_REFRESH_MARGIN_MS
  );
}

function formatTime(seconds: number) {
  const safeSeconds = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const remainingSeconds = safeSeconds % 60;

  return hours > 0
    ? `${hours}:${minutes.toString().padStart(2, "0")}:${remainingSeconds.toString().padStart(2, "0")}`
    : `${minutes}:${remainingSeconds.toString().padStart(2, "0")}`;
}

function formatDurationHours(hours: number) {
  if (hours >= 24) {
    const days = Math.round(hours / 24);
    return `${days} day${days !== 1 ? "s" : ""}`;
  }
  return `${hours} hour${hours !== 1 ? "s" : ""}`;
}

function PlayerIconButton({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors md:h-10 md:w-10 ${
        active
          ? "bg-primary/25 text-primary"
          : "text-white/90 hover:bg-white/15 hover:text-white"
      }`}
    >
      {children}
    </button>
  );
}

function WatchPageContent({
  content,
  initialProgress,
  similarMovies,
  autoStart,
  refreshPlaybackUrl,
}: {
  content: ResolvedContent;
  initialProgress: number;
  similarMovies: SimilarMovieItem[];
  autoStart: boolean;
  refreshPlaybackUrl: () => Promise<string | undefined>;
}) {
  const { canWatch, currentUser, getAccess, hasPremium, isAuthenticated } =
    useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const playerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const fallbackTotalSeconds = Math.max(1, content.durationMinutes * 60);
  const [videoDuration, setVideoDuration] = useState<number | null>(null);
  const totalSeconds = videoDuration ?? fallbackTotalSeconds;

  const incomingVideoUrl = resolveMediaUrl(content.playbackUrl);
  // Keep <video src> stable across background refetches that mint fresh ?token= JWTs
  // (changing src mid-playback forces the browser to reload and pause the video).
  const [stableVideoUrl, setStableVideoUrl] = useState<string | undefined>(
    () => incomingVideoUrl,
  );
  const incomingBasePath = incomingVideoUrl?.split("?")[0];
  const stableBasePath = stableVideoUrl?.split("?")[0];
  if (incomingVideoUrl && incomingBasePath !== stableBasePath) {
    setStableVideoUrl(incomingVideoUrl);
  } else if (!incomingVideoUrl && stableVideoUrl) {
    setStableVideoUrl(undefined);
  }
  const resolvedVideoUrl = stableVideoUrl;
  const resolvedPosterImage = resolveMediaUrl(content.image) ?? content.image;
  const hasAppliedInitialProgressRef = useRef(false);
  const access = getAccess(content.item.id);
  const watchable =
    isAuthenticated &&
    canWatch({
      accessMode: content.accessMode,
      publicationStatus: content.item.publicationStatus,
      contentId: content.item.id,
    });
  const requiresSignIn = !isAuthenticated;
  const hasRealVideo = Boolean(watchable && resolvedVideoUrl);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(75);
  const [progress, setProgress] = useState(() =>
    resolveResumePoint(initialProgress, fallbackTotalSeconds),
  );
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [autoplay, setAutoplay] = useState(true);
  const [unlockOpen, setUnlockOpen] = useState(false);
  const [subtitle, setSubtitle] = useState<SubtitleOption>("VI");
  const [quality, setQuality] = useState<QualityOption>("4K UHD");
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [activeMenu, setActiveMenu] = useState<"subtitles" | "settings" | null>(
    null,
  );
  const [controlsVisible, setControlsVisible] = useState(true);
  const hideControlsTimerRef = useRef<number | null>(null);
  const lastPointerPosRef = useRef<{ x: number; y: number } | null>(null);

  const progressRef = useRef(progress);
  const lastSavedRef = useRef<number>(0);
  // Seek-bar scrubbing: only update the UI while dragging, seek the <video> once on release
  const isScrubbingRef = useRef(false);
  // Viewer's intent to keep playing (survives network errors / reloads)
  const playIntentRef = useRef(false);
  // Stream recovery state (network drop, stalled socket, expired stream token)
  const pendingResumeRef = useRef<{ time: number; play: boolean } | null>(
    null,
  );
  const recoveryAttemptsRef = useRef(0);
  const lastRecoveryAtRef = useRef(0);
  const recoveryTimerRef = useRef<number | null>(null);
  const stallTimerRef = useRef<number | null>(null);
  const hasAutoStartedRef = useRef(false);
  const prefetchedNextEpisodeRef = useRef(false);

  useEffect(() => {
    progressRef.current = progress;
  }, [progress]);

  const { data: favorites = [] } = useQuery({
    queryKey: ["collections", "favorites", currentUser?.id],
    queryFn: getFavorites,
    enabled: isAuthenticated,
  });

  const favorited = favorites.some(
    (f) =>
      f.contentType === content.favoriteTargetType &&
      f.contentId === content.favoriteTargetId,
  );

  const favoriteMutation = useMutation({
    mutationFn: () =>
      toggleFavoriteApi(content.favoriteTargetType, content.favoriteTargetId),
    onSuccess: (res) => {
      toast.success(
        res.favorited ? "Added to favorites" : "Removed from favorites",
      );
      void queryClient.invalidateQueries({
        queryKey: ["collections", "favorites"],
      });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const persistProgress = useCallback(
    (seconds: number) => {
      const safeSec = Math.floor(seconds);
      if (!isAuthenticated || totalSeconds <= 0 || safeSec <= 0) return;
      // Skip duplicate writes (pause + pointerup + unmount often report the same second)
      if (safeSec === lastSavedRef.current) return;
      lastSavedRef.current = safeSec;
      void saveWatchProgressApi({
        contentType: content.contentType,
        contentId: content.item.id,
        progressSeconds: safeSec,
        totalSeconds,
      }).catch(() => undefined);
    },
    [content.contentType, content.item.id, isAuthenticated, totalSeconds],
  );

  const persistProgressRef = useRef(persistProgress);
  useEffect(() => {
    persistProgressRef.current = persistProgress;
  }, [persistProgress]);

  // Keep HTML5 <video> volume, muted, and playbackRate in sync
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = Math.min(1, Math.max(0, volume / 100));
    video.muted = isMuted;
  }, [volume, isMuted, hasRealVideo]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.playbackRate = playbackSpeed;
  }, [playbackSpeed, hasRealVideo]);

  const clearStallTimer = useCallback(() => {
    if (stallTimerRef.current !== null) {
      window.clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
  }, []);

  /**
   * Reload the stream and resume at the last known position.
   * - Refreshes the signed stream URL when its token is (almost) expired, or from the
   *   2nd attempt on (the token may have been rejected with 403).
   * - Keeps the viewer's play/pause intent.
   */
  const recoverStream = useCallback(
    async (options: { forceRefresh?: boolean } = {}) => {
      const video = videoRef.current;
      if (!video || !hasRealVideo) return false;
      if (recoveryAttemptsRef.current >= MAX_STREAM_RECOVERY_ATTEMPTS) {
        return false;
      }
      const attempt = ++recoveryAttemptsRef.current;
      lastRecoveryAtRef.current = Date.now();
      clearStallTimer();

      const resumeAt =
        Number.isFinite(video.currentTime) && video.currentTime > 0
          ? video.currentTime
          : progressRef.current;
      pendingResumeRef.current = {
        time: resumeAt,
        play: playIntentRef.current,
      };
      setVideoError(null);
      setIsBuffering(true);

      let nextUrl = resolvedVideoUrl;
      if (
        options.forceRefresh ||
        attempt >= 2 ||
        isMediaTokenStale(resolvedVideoUrl)
      ) {
        try {
          nextUrl = resolveMediaUrl(await refreshPlaybackUrl()) ?? nextUrl;
        } catch {
          // API unreachable -> retry with the current URL
        }
      }

      if (nextUrl && nextUrl !== resolvedVideoUrl) {
        // Changing src makes the browser reload the media element automatically
        setStableVideoUrl(nextUrl);
      } else {
        videoRef.current?.load();
      }
      return true;
    },
    [clearStallTimer, hasRealVideo, refreshPlaybackUrl, resolvedVideoUrl],
  );

  const recoverStreamRef = useRef(recoverStream);
  useEffect(() => {
    recoverStreamRef.current = recoverStream;
  }, [recoverStream]);

  /** Retry with exponential backoff: 1s, 2s, 4s, 8s. Returns false when out of attempts. */
  const scheduleRecovery = useCallback(
    (options: { forceRefresh?: boolean } = {}) => {
      if (recoveryAttemptsRef.current >= MAX_STREAM_RECOVERY_ATTEMPTS) {
        return false;
      }
      if (recoveryTimerRef.current !== null) return true;
      const delay = Math.min(8000, 1000 * 2 ** recoveryAttemptsRef.current);
      setIsBuffering(true);
      recoveryTimerRef.current = window.setTimeout(() => {
        recoveryTimerRef.current = null;
        if (!navigator.onLine) return; // the "online" listener resumes later
        void recoverStreamRef.current(options);
      }, delay);
      return true;
    },
    [],
  );

  // Clear pending timers on unmount
  useEffect(() => {
    return () => {
      if (recoveryTimerRef.current !== null) {
        window.clearTimeout(recoveryTimerRef.current);
      }
      if (stallTimerRef.current !== null) {
        window.clearTimeout(stallTimerRef.current);
      }
    };
  }, []);

  // Auto-recover the stream at the last watched second once the network comes back
  useEffect(() => {
    if (!hasRealVideo) return;
    function handleOnline() {
      const video = videoRef.current;
      if (!video) return;
      const broken =
        Boolean(video.error) ||
        (playIntentRef.current && video.readyState < 3);
      if (!broken) return;
      recoveryAttemptsRef.current = 0;
      void recoverStreamRef.current();
    }
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, [hasRealVideo]);

  const togglePlay = useCallback(() => {
    if (hasRealVideo && videoRef.current) {
      const video = videoRef.current;
      if (video.paused || video.ended) {
        playIntentRef.current = true;
        void video.play().catch((err: unknown) => {
          if (err instanceof DOMException && err.name === "AbortError") {
            return;
          }
          if (err instanceof DOMException && err.name === "NotAllowedError") {
            toast.error("Playback blocked by browser. Click Play to retry.");
            return;
          }
          toast.error(
            err instanceof Error && err.message
              ? `Could not start playback: ${err.message}`
              : "Could not start playback. Click Play to retry.",
          );
        });
      } else {
        playIntentRef.current = false;
        video.pause();
      }
      return;
    }

    setIsPlaying((playing) => {
      if (playing) persistProgress(progressRef.current);
      return !playing;
    });
  }, [hasRealVideo, persistProgress]);

  const seekTo = useCallback(
    (targetSec: number, shouldPersist = true) => {
      const clamped = Math.min(totalSeconds, Math.max(0, targetSec));
      if (hasRealVideo && videoRef.current) {
        videoRef.current.currentTime = clamped;
      }
      setProgress(clamped);
      if (shouldPersist) {
        persistProgress(clamped);
      }
    },
    [hasRealVideo, persistProgress, totalSeconds],
  );

  /** Seek-bar drag: move the thumb only (no network work until the drag ends). */
  const previewScrub = useCallback(
    (targetSec: number) => {
      isScrubbingRef.current = true;
      const clamped = Math.min(totalSeconds, Math.max(0, targetSec));
      progressRef.current = clamped;
      setProgress(clamped);
    },
    [totalSeconds],
  );

  /** Drag released: perform exactly one real seek (one Range request) and persist. */
  const commitScrub = useCallback(() => {
    if (!isScrubbingRef.current) return;
    isScrubbingRef.current = false;
    const video = videoRef.current;
    if (
      hasRealVideo &&
      video &&
      Math.abs(video.currentTime - progressRef.current) < 1
    ) {
      return; // plain click on the thumb, nothing to seek
    }
    seekTo(progressRef.current);
  }, [hasRealVideo, seekTo]);

  const seekBy = useCallback(
    (amount: number) => {
      const base =
        hasRealVideo && videoRef.current
          ? videoRef.current.currentTime
          : progressRef.current;
      seekTo(base + amount);
    },
    [hasRealVideo, seekTo],
  );

  const toggleFullscreen = useCallback(async () => {
    if (!playerRef.current) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await playerRef.current.requestFullscreen();
      }
    } catch {
      toast.error("Fullscreen mode is unavailable");
    }
  }, []);

  // Fallback simulated timer ONLY when movie/episode has no uploaded video file yet
  useEffect(() => {
    if (hasRealVideo || !isPlaying || !watchable || totalSeconds === 0) return;

    const intervalMs = Math.max(200, Math.round(1000 / playbackSpeed));
    const timer = window.setInterval(() => {
      setProgress((current) => {
        const next = current + 1;
        if (next % 10 === 0) {
          persistProgress(next);
        }
        if (next >= totalSeconds) {
          persistProgress(totalSeconds);
          setIsPlaying(false);
          if (autoplay && content.nextEpisode) {
            toast.info(`Up next: ${content.nextEpisode.title}`);
            navigate(`/watch/episode/${content.nextEpisode.id}`, {
              state: { autoStart: true } satisfies WatchLocationState,
            });
          }
          return totalSeconds;
        }
        return next;
      });
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [
    autoplay,
    content.nextEpisode,
    hasRealVideo,
    isPlaying,
    navigate,
    persistProgress,
    playbackSpeed,
    totalSeconds,
    watchable,
  ]);

  // Flush progress when the tab is hidden / closed (unmount cleanup does not run on tab close)
  useEffect(() => {
    function flushProgress() {
      const video = videoRef.current;
      const current =
        video && hasRealVideo ? video.currentTime : progressRef.current;
      if (current > 0) persistProgressRef.current(current);
    }
    function handleVisibilityChange() {
      if (document.visibilityState === "hidden") flushProgress();
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", flushProgress);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", flushProgress);
    };
  }, [hasRealVideo]);

  // Prefetch the next episode's watch detail shortly before the end so "Up next"
  // opens instantly (no "Loading player..." gap between episodes).
  useEffect(() => {
    const next = content.nextEpisode;
    if (!next || prefetchedNextEpisodeRef.current || !watchable) return;
    if (totalSeconds - progress > NEXT_EPISODE_PREFETCH_SECONDS) return;
    prefetchedNextEpisodeRef.current = true;
    void queryClient.prefetchQuery({
      queryKey: ["series", "episode-watch", next.id],
      queryFn: () => getEpisodeWatchDetail(next.id),
      staleTime: WATCH_DETAIL_STALE_MS,
    });
  }, [content.nextEpisode, progress, queryClient, totalSeconds, watchable]);

  const goToNextEpisode = useCallback(
    (episodeId: string) => {
      navigate(`/watch/episode/${episodeId}`, {
        state: { autoStart: true } satisfies WatchLocationState,
      });
    },
    [navigate],
  );

  // Save latest progress & refresh history cache only once when leaving the watch page
  useEffect(() => {
    return () => {
      if (progressRef.current > 0) {
        persistProgressRef.current(progressRef.current);
      }
      void queryClient.invalidateQueries({
        queryKey: ["collections", "history"],
      });
    };
  }, [queryClient]);

  useEffect(() => {
    function syncFullscreen() {
      setIsFullscreen(document.fullscreenElement === playerRef.current);
    }
    document.addEventListener("fullscreenchange", syncFullscreen);
    return () =>
      document.removeEventListener("fullscreenchange", syncFullscreen);
  }, []);

  useEffect(() => {
    if (!watchable) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (
        event.key === " " &&
        target &&
        (target.tagName === "BUTTON" || target.tagName === "A")
      ) {
        return;
      }

      switch (event.key.toLowerCase()) {
        case " ":
        case "k":
          event.preventDefault();
          togglePlay();
          break;
        case "arrowleft":
        case "j":
          event.preventDefault();
          seekBy(-10);
          break;
        case "arrowright":
        case "l":
          event.preventDefault();
          seekBy(10);
          break;
        case "m":
          event.preventDefault();
          setIsMuted((muted) => !muted);
          break;
        case "f":
          event.preventDefault();
          void toggleFullscreen();
          break;
        case "escape":
          setActiveMenu(null);
          break;
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [seekBy, toggleFullscreen, togglePlay, watchable]);

  const queue = useMemo(() => {
    if (content.contentType === "EPISODE" && content.season) {
      return content.season.episodes.filter(
        (ep) => ep.publicationStatus === "PUBLISHED",
      );
    }
    return similarMovies.map((item) => item.movie);
  }, [content, similarMovies]);

  const similarityByMovieId = useMemo(
    () => new Map(similarMovies.map((item) => [item.movie.id, item])),
    [similarMovies],
  );

  const durationLabel = formatDurationHours(content.unlockDurationHours);
  const progressPercent =
    totalSeconds > 0 ? Math.min(100, (progress / totalSeconds) * 100) : 0;

  async function handleShare() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast.success("Watch link copied");
    } catch {
      toast.error("Could not copy the link");
    }
  }

  function handleUnlock() {
    if (!isAuthenticated) {
      toast.info("Sign in to unlock this title");
      navigate("/login");
      return;
    }
    setUnlockOpen(true);
  }

  const clearHideControlsTimer = useCallback(() => {
    if (hideControlsTimerRef.current !== null) {
      window.clearTimeout(hideControlsTimerRef.current);
      hideControlsTimerRef.current = null;
    }
  }, []);

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    clearHideControlsTimer();
    if (hasRealVideo && isPlaying && !activeMenu && !videoError) {
      hideControlsTimerRef.current = window.setTimeout(() => {
        hideControlsTimerRef.current = null;
        if (!isScrubbingRef.current) {
          setControlsVisible(false);
        }
      }, CONTROLS_HIDE_DELAY_MS);
    }
  }, [activeMenu, clearHideControlsTimer, hasRealVideo, isPlaying, videoError]);

  // Auto-hide controls after inactivity once playback starts (or after closing a menu)
  useEffect(() => {
    clearHideControlsTimer();
    if (!hasRealVideo || !isPlaying || activeMenu || videoError) return;
    hideControlsTimerRef.current = window.setTimeout(() => {
      hideControlsTimerRef.current = null;
      if (!isScrubbingRef.current) {
        setControlsVisible(false);
      }
    }, CONTROLS_HIDE_DELAY_MS);
    return clearHideControlsTimer;
  }, [activeMenu, clearHideControlsTimer, hasRealVideo, isPlaying, videoError]);

  const activeEpisode =
    content.contentType === "EPISODE" ? (content.item as Episode) : undefined;
  const activeSubtitleLabel =
    SUBTITLE_OPTIONS.find((option) => option.value === subtitle)?.label ??
    "Off";
  const shouldShowControls =
    !hasRealVideo ||
    !isPlaying ||
    Boolean(activeMenu) ||
    Boolean(videoError) ||
    controlsVisible;
  const controlsFadeClass = shouldShowControls
    ? "opacity-100"
    : "pointer-events-none opacity-0";

  return (
    <>
      <div className="bg-[#0a0a0a] text-white">
        <div className="mx-auto max-w-[1500px] px-3 py-4 sm:px-5 md:py-6 lg:px-8">
          <div className="mb-4 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => navigate(content.backHref)}
              className="inline-flex min-w-0 items-center gap-2 rounded-full px-3 py-2 text-sm font-medium text-white/60 transition-colors hover:bg-white/5 hover:text-white"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" />
              <span className="truncate">
                View{" "}
                <span className="font-semibold text-primary">
                  {content.series?.title ?? content.title}
                </span>
                &apos; details
              </span>
            </button>

            {content.nextEpisode && (
              <Link
                to={`/watch/episode/${content.nextEpisode.id}`}
                state={{ autoStart: true } satisfies WatchLocationState}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-white/75 transition-colors hover:bg-white/10 hover:text-white"
              >
                Next: E{content.nextEpisode.episodeNumber} ·{" "}
                <span className="max-w-[160px] truncate">
                  {content.nextEpisode.title}
                </span>
                <SkipForward className="h-3.5 w-3.5" />
              </Link>
            )}
          </div>

          <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
            <div
              ref={playerRef}
              onMouseMove={(event) => {
                const prev = lastPointerPosRef.current;
                if (
                  prev &&
                  Math.abs(event.clientX - prev.x) < 2 &&
                  Math.abs(event.clientY - prev.y) < 2
                ) {
                  return;
                }
                lastPointerPosRef.current = {
                  x: event.clientX,
                  y: event.clientY,
                };
                revealControls();
              }}
              onMouseLeave={() => {
                lastPointerPosRef.current = null;
                if (
                  hasRealVideo &&
                  isPlaying &&
                  !activeMenu &&
                  !isScrubbingRef.current
                ) {
                  clearHideControlsTimer();
                  setControlsVisible(false);
                }
              }}
              onTouchStart={() => revealControls()}
              onClick={() => {
                revealControls();
                if (activeMenu) {
                  setActiveMenu(null);
                } else if (hasRealVideo) {
                  togglePlay();
                }
              }}
              className={`group/player relative aspect-video overflow-hidden rounded-2xl border border-white/10 bg-black shadow-[0_24px_80px_rgba(0,0,0,0.45)] ${
                watchable && hasRealVideo && isPlaying && !shouldShowControls
                  ? "cursor-none"
                  : ""
              }`}
            >
              {hasRealVideo ? (
                <video
                  ref={videoRef}
                  src={resolvedVideoUrl}
                  poster={resolvedPosterImage}
                  playsInline
                  preload="metadata"
                  crossOrigin="anonymous"
                  onLoadedMetadata={(event) => {
                    setVideoError(null);
                    const el = event.currentTarget;
                    if (Number.isFinite(el.duration) && el.duration > 0) {
                      const realDur = Math.floor(el.duration);
                      setVideoDuration(realDur);
                      const pendingResume = pendingResumeRef.current;
                      if (pendingResume) {
                        // Stream was reloaded after a network error / token refresh
                        pendingResumeRef.current = null;
                        hasAppliedInitialProgressRef.current = true;
                        el.currentTime = Math.min(pendingResume.time, realDur);
                        if (pendingResume.play) {
                          void el.play().catch(() => undefined);
                        }
                      } else if (!hasAppliedInitialProgressRef.current) {
                        hasAppliedInitialProgressRef.current = true;
                        const resumeAt = resolveResumePoint(
                          initialProgress,
                          realDur,
                        );
                        el.currentTime = resumeAt;
                        setProgress(resumeAt);
                      }
                    }
                    if (autoStart && !hasAutoStartedRef.current) {
                      hasAutoStartedRef.current = true;
                      playIntentRef.current = true;
                      void el.play().catch((err: unknown) => {
                        if (
                          err instanceof DOMException &&
                          err.name === "NotAllowedError"
                        ) {
                          // Browser autoplay policy: start muted rather than not at all
                          el.muted = true;
                          setIsMuted(true);
                          void el
                            .play()
                            .then(() =>
                              toast.info("Autoplay started muted. Press M to unmute."),
                            )
                            .catch(() => {
                              playIntentRef.current = false;
                            });
                        }
                      });
                    }
                  }}
                  onTimeUpdate={(event) => {
                    clearStallTimer();
                    if (
                      recoveryAttemptsRef.current > 0 &&
                      Date.now() - lastRecoveryAtRef.current >
                        RECOVERY_RESET_AFTER_MS
                    ) {
                      recoveryAttemptsRef.current = 0;
                    }
                    // While the viewer drags the seek bar (or the stream is being reloaded),
                    // keep the thumb where it is instead of jumping to 0 / the old position
                    if (isScrubbingRef.current || pendingResumeRef.current) return;
                    const sec = Math.floor(event.currentTarget.currentTime);
                    setProgress(sec);
                    if (
                      Math.abs(sec - lastSavedRef.current) >=
                      PROGRESS_SAVE_INTERVAL_SECONDS
                    ) {
                      persistProgress(sec);
                    }
                  }}
                  onPlay={() => {
                    playIntentRef.current = true;
                    setVideoError(null);
                    setIsPlaying(true);
                    setIsBuffering(false);
                  }}
                  onPlaying={() => {
                    clearStallTimer();
                    setVideoError(null);
                    setIsBuffering(false);
                  }}
                  onWaiting={() => {
                    setIsBuffering(true);
                    // Watchdog: a socket that stays stuck for too long is reopened
                    clearStallTimer();
                    stallTimerRef.current = window.setTimeout(() => {
                      stallTimerRef.current = null;
                      const video = videoRef.current;
                      if (
                        video &&
                        playIntentRef.current &&
                        video.readyState < 3 &&
                        navigator.onLine
                      ) {
                        void recoverStreamRef.current();
                      }
                    }, STALL_RECOVERY_TIMEOUT_MS);
                  }}
                  onStalled={(event) => {
                    const el = event.currentTarget;
                    // "stalled" also fires while paused with preload; only show a spinner
                    // when playback is actually starved of data.
                    if (!el.paused && el.readyState < 3) setIsBuffering(true);
                  }}
                  onPause={() => {
                    clearStallTimer();
                    setIsPlaying(false);
                    setIsBuffering(false);
                    if (videoRef.current) {
                      persistProgress(videoRef.current.currentTime);
                    }
                  }}
                  onEnded={() => {
                    playIntentRef.current = false;
                    setIsPlaying(false);
                    persistProgress(totalSeconds);
                    if (autoplay && content.nextEpisode) {
                      toast.info(`Up next: ${content.nextEpisode.title}`);
                      goToNextEpisode(content.nextEpisode.id);
                    }
                  }}
                  onError={(event) => {
                    setIsPlaying(false);
                    const code = event.currentTarget.error?.code;
                    // Transient failures -> retry silently with backoff before showing an error:
                    // 2 = MEDIA_ERR_NETWORK; 4 can also be an HTTP 403 from an expired stream token.
                    const tokenStale = isMediaTokenStale(resolvedVideoUrl);
                    if (
                      (code === 2 || (code === 4 && tokenStale)) &&
                      scheduleRecovery({ forceRefresh: tokenStale })
                    ) {
                      return;
                    }
                    setIsBuffering(false);
                    let detail =
                      "Could not play this video in your browser. If the file uses MKV, HEVC/H.265, or AC3/DTS audio, open or download the direct lossless file below.";
                    if (code === 2) {
                      detail =
                        "Network error while streaming the video. Check your connection or retry playback.";
                    } else if (code === 3) {
                      detail =
                        "Browser failed to decode the video stream (unsupported video/audio codec or corrupted frames).";
                    } else if (code === 4) {
                      detail =
                        "Unsupported video format or codec for HTML5 playback (e.g., MKV, HEVC/H.265, or AC3/DTS audio). Use MP4 (H.264 + AAC) for universal browser playback, or open the lossless file directly.";
                    }
                    setVideoError(detail);
                  }}
                  className="absolute inset-0 h-full w-full bg-black object-contain"
                />
              ) : (
                <img
                  src={resolvedPosterImage}
                  alt=""
                  className={`absolute inset-0 h-full w-full object-cover transition duration-700 ${
                    watchable ? "opacity-80" : "scale-105 opacity-35 blur-sm"
                  }`}
                />
              )}

              <div
                className={`pointer-events-none absolute inset-0 bg-gradient-to-t from-black via-black/10 to-black/55 transition-opacity duration-300 ${
                  watchable ? controlsFadeClass : "opacity-100"
                }`}
              />

              {watchable ? (
                <>
                  {/* Top overlay */}
                  <div
                    className={`pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between p-4 transition-opacity duration-300 md:p-6 ${controlsFadeClass}`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold uppercase tracking-[0.18em] text-white/55">
                        {isPlaying ? "Now playing" : "Paused"}
                        {hasRealVideo ? " · Direct Stream" : " · Preview"}
                      </p>
                      <p className="mt-1 truncate text-sm font-semibold text-white md:text-base">
                        {content.title}
                      </p>
                    </div>
                    <div className="ml-4 flex flex-shrink-0 items-center gap-2">
                      {playbackSpeed !== 1 && (
                        <span className="rounded-md border border-white/15 bg-black/40 px-2 py-1 text-[10px] font-bold tracking-wider text-white/80 backdrop-blur">
                          {playbackSpeed}x
                        </span>
                      )}
                      <span className="rounded-md border border-white/15 bg-black/30 px-2 py-1 text-[10px] font-bold tracking-wider text-white/75 backdrop-blur">
                        {quality}
                      </span>
                    </div>
                  </div>

                  {/* Center play/pause or playback diagnostic */}
                  {hasRealVideo && videoError ? (
                    <div
                      onClick={(event) => event.stopPropagation()}
                      className="absolute inset-0 z-20 flex items-center justify-center bg-black/80 p-6 backdrop-blur-sm"
                    >
                      <div className="max-w-md text-center">
                        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full border border-amber-500/30 bg-amber-500/15 text-amber-400">
                          <AlertTriangle className="h-6 w-6" />
                        </div>
                        <p className="text-base font-bold text-white">
                          Browser could not decode this video
                        </p>
                        <p className="mt-2 text-xs leading-relaxed text-white/70">
                          {videoError}
                        </p>
                        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => {
                              recoveryAttemptsRef.current = 0;
                              void recoverStream({ forceRefresh: true });
                            }}
                            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white transition hover:bg-primary/90"
                          >
                            Retry Playback
                          </button>
                          {resolvedVideoUrl && (
                            <a
                              href={resolvedVideoUrl}
                              target="_blank"
                              rel="noreferrer"
                              download
                              className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
                            >
                              <Download className="h-3.5 w-3.5" />
                              Open / Download Direct File
                            </a>
                          )}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <>
                      {hasRealVideo && isBuffering && (
                        <div className="pointer-events-none absolute left-1/2 top-1/2 z-20 flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-full border border-white/15 bg-black/75 px-4 py-2 text-xs font-medium text-white backdrop-blur-md">
                          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                          Buffering / reconnecting stream...
                        </div>
                      )}
                      <button
                        type="button"
                        aria-label={isPlaying ? "Pause" : "Play"}
                        onClick={(event) => {
                          event.stopPropagation();
                          togglePlay();
                        }}
                        className={`absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/25 bg-black/35 text-white shadow-2xl backdrop-blur-md transition-all hover:scale-105 hover:bg-primary ${
                          isPlaying
                            ? shouldShowControls
                              ? "h-14 w-14 opacity-100"
                              : "pointer-events-none h-14 w-14 opacity-0"
                            : "h-16 w-16 opacity-100 md:h-20 md:w-20"
                        }`}
                      >
                        {isPlaying ? (
                          <Pause className="h-6 w-6 fill-current md:h-7 md:w-7" />
                        ) : (
                          <Play className="ml-1 h-7 w-7 fill-current md:h-9 md:w-9" />
                        )}
                      </button>
                    </>
                  )}

                  {/* Subtitle preview (preview mode only so real video stays clean) */}
                  {!hasRealVideo && isPlaying && subtitle !== "OFF" && (
                    <div className="pointer-events-none absolute inset-x-6 bottom-20 flex justify-center md:bottom-24">
                      <span className="rounded-md bg-black/70 px-3 py-1 text-center text-xs font-medium text-white/95 backdrop-blur-sm md:text-sm">
                        {subtitle === "VI"
                          ? `[Phụ đề Tiếng Việt] Đang phát "${content.title}"...`
                          : `[English CC] Now streaming "${content.title}"...`}
                      </span>
                    </div>
                  )}

                  {/* Bottom controls */}
                  <div
                    className={`absolute inset-x-0 bottom-0 p-3 transition-opacity duration-300 md:p-5 ${controlsFadeClass}`}
                    onClick={(event) => event.stopPropagation()}
                    onPointerUp={() => revealControls()}
                  >
                    <div className="mb-2 flex items-center gap-3">
                      <span className="hidden min-w-10 text-xs tabular-nums text-white/70 sm:block">
                        {formatTime(progress)}
                      </span>
                      <div className="relative flex flex-1 items-center">
                        <div className="pointer-events-none absolute inset-x-0 h-1 overflow-hidden rounded-full bg-white/20">
                          <div
                            className="h-full bg-primary transition-[width] duration-150"
                            style={{ width: `${progressPercent}%` }}
                          />
                        </div>
                        <input
                          aria-label="Playback progress"
                          type="range"
                          min={0}
                          max={totalSeconds}
                          value={Math.min(progress, totalSeconds)}
                          onChange={(event) =>
                            previewScrub(Number(event.target.value))
                          }
                          onPointerDown={() => {
                            isScrubbingRef.current = true;
                            // Commit even if the pointer is released outside the slider
                            window.addEventListener("pointerup", commitScrub, {
                              once: true,
                            });
                          }}
                          onKeyUp={commitScrub}
                          onBlur={commitScrub}
                          className="relative z-10 h-2 w-full cursor-pointer appearance-none bg-transparent accent-primary"
                        />
                      </div>
                      <span className="hidden min-w-10 text-right text-xs tabular-nums text-white/70 sm:block">
                        {formatTime(totalSeconds)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-0.5 md:gap-1">
                        <PlayerIconButton
                          label={isPlaying ? "Pause (Space)" : "Play (Space)"}
                          onClick={togglePlay}
                        >
                          {isPlaying ? (
                            <Pause className="h-5 w-5 fill-current" />
                          ) : (
                            <Play className="h-5 w-5 fill-current" />
                          )}
                        </PlayerIconButton>
                        <PlayerIconButton
                          label="Back 10 seconds (J)"
                          onClick={() => seekBy(-10)}
                        >
                          <RotateCcw className="h-5 w-5" />
                        </PlayerIconButton>
                        <PlayerIconButton
                          label="Forward 10 seconds (L)"
                          onClick={() => seekBy(10)}
                        >
                          <RotateCw className="h-5 w-5" />
                        </PlayerIconButton>
                        {content.nextEpisode && (
                          <PlayerIconButton
                            label={`Next episode: ${content.nextEpisode.title}`}
                            onClick={() =>
                              goToNextEpisode(content.nextEpisode!.id)
                            }
                          >
                            <SkipForward className="h-5 w-5" />
                          </PlayerIconButton>
                        )}
                        <div className="group/volume hidden items-center sm:flex">
                          <PlayerIconButton
                            label={isMuted ? "Unmute (M)" : "Mute (M)"}
                            onClick={() => setIsMuted((muted) => !muted)}
                          >
                            {isMuted || volume === 0 ? (
                              <VolumeX className="h-5 w-5" />
                            ) : (
                              <Volume2 className="h-5 w-5" />
                            )}
                          </PlayerIconButton>
                          <input
                            aria-label="Volume"
                            type="range"
                            min={0}
                            max={100}
                            value={isMuted ? 0 : volume}
                            onChange={(event) => {
                              setVolume(Number(event.target.value));
                              setIsMuted(false);
                            }}
                            className="h-1 w-0 cursor-pointer accent-white opacity-0 transition-all group-hover/volume:w-20 group-hover/volume:opacity-100"
                          />
                        </div>
                        <span className="ml-1 text-xs tabular-nums text-white/70 sm:hidden">
                          {formatTime(progress)}
                        </span>
                      </div>

                      <div className="relative flex items-center gap-0.5 md:gap-1">
                        {activeMenu === "subtitles" && (
                          <div className="absolute bottom-12 right-12 z-20 w-44 rounded-xl border border-white/15 bg-black/90 p-2 shadow-2xl backdrop-blur-md">
                            <p className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-white/45">
                              Subtitles
                            </p>
                            {SUBTITLE_OPTIONS.map((option) => (
                              <button
                                key={option.value}
                                type="button"
                                onClick={() => {
                                  setSubtitle(option.value);
                                  setActiveMenu(null);
                                }}
                                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-white/85 transition-colors hover:bg-white/10"
                              >
                                {option.label}
                                {subtitle === option.value && (
                                  <Check className="h-3.5 w-3.5 text-primary" />
                                )}
                              </button>
                            ))}
                          </div>
                        )}

                        {activeMenu === "settings" && (
                          <div className="absolute bottom-12 right-4 z-20 w-56 rounded-xl border border-white/15 bg-black/90 p-3 shadow-2xl backdrop-blur-md">
                            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-white/45">
                              Quality
                            </p>
                            <div className="mb-3 flex flex-wrap gap-1.5">
                              {QUALITY_OPTIONS.map((option) => (
                                <button
                                  key={option}
                                  type="button"
                                  onClick={() => setQuality(option)}
                                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                                    quality === option
                                      ? "bg-primary text-white"
                                      : "bg-white/10 text-white/75 hover:bg-white/15"
                                  }`}
                                >
                                  {option}
                                </button>
                              ))}
                            </div>

                            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-white/45">
                              Playback speed
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {PLAYBACK_SPEEDS.map((speed) => (
                                <button
                                  key={speed}
                                  type="button"
                                  onClick={() => setPlaybackSpeed(speed)}
                                  className={`rounded-lg px-2 py-1 text-xs font-medium transition-colors ${
                                    playbackSpeed === speed
                                      ? "bg-primary text-white"
                                      : "bg-white/10 text-white/75 hover:bg-white/15"
                                  }`}
                                >
                                  {speed}x
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        <PlayerIconButton
                          label="Subtitles"
                          active={subtitle !== "OFF"}
                          onClick={() =>
                            setActiveMenu((menu) =>
                              menu === "subtitles" ? null : "subtitles",
                            )
                          }
                        >
                          <Captions className="h-5 w-5" />
                        </PlayerIconButton>
                        <PlayerIconButton
                          label="Player settings"
                          active={activeMenu === "settings"}
                          onClick={() =>
                            setActiveMenu((menu) =>
                              menu === "settings" ? null : "settings",
                            )
                          }
                        >
                          <Settings className="h-5 w-5" />
                        </PlayerIconButton>
                        <PlayerIconButton
                          label={
                            isFullscreen
                              ? "Exit fullscreen (F)"
                              : "Fullscreen (F)"
                          }
                          onClick={toggleFullscreen}
                        >
                          {isFullscreen ? (
                            <Minimize className="h-5 w-5" />
                          ) : (
                            <Maximize className="h-5 w-5" />
                          )}
                        </PlayerIconButton>
                      </div>
                    </div>
                  </div>
                </>
              ) : requiresSignIn ? (
                <div className="absolute inset-0 flex items-center justify-center p-6">
                  <div className="max-w-md text-center">
                    <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full border border-white/15 bg-black/40 backdrop-blur-md">
                      <Play className="ml-0.5 h-7 w-7 text-primary" />
                    </div>
                    <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-primary">
                      {content.accessMode === "FREE"
                        ? "Free to watch · Account required"
                        : "Members only"}
                    </p>
                    <h1 className="mb-2 text-2xl font-bold md:text-3xl">
                      {content.title}
                    </h1>
                    <p className="mx-auto mb-6 max-w-sm text-sm leading-relaxed text-white/65">
                      {content.accessMode === "FREE"
                        ? "Sign in or create a free CineVault account to watch this title and save your watch progress."
                        : `Sign in to unlock this title for ${formatVND(content.resolvedPrice)} or watch with Premium.`}
                    </p>
                    <div className="flex flex-col justify-center gap-3 sm:flex-row">
                      <Button
                        onClick={() =>
                          navigate("/login", {
                            state: { from: location.pathname },
                          })
                        }
                        size="lg"
                      >
                        Sign In to Watch
                      </Button>
                      <Button
                        onClick={() =>
                          navigate("/register", {
                            state: { from: location.pathname },
                          })
                        }
                        variant="secondary"
                        size="lg"
                      >
                        Create Free Account
                      </Button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="absolute inset-0 flex items-center justify-center p-6">
                  <div className="max-w-md text-center">
                    <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full border border-white/15 bg-black/40 backdrop-blur-md">
                      <Lock className="h-7 w-7 text-primary" />
                    </div>
                    <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-primary">
                      Premium title
                    </p>
                    <h1 className="mb-2 text-2xl font-bold md:text-3xl">
                      {content.title}
                    </h1>
                    <p className="mx-auto mb-6 max-w-sm text-sm leading-relaxed text-white/60">
                      Unlock this title for {formatVND(content.resolvedPrice)}{" "}
                      and enjoy uninterrupted access for {durationLabel}.
                    </p>
                    <div className="flex flex-col justify-center gap-3 sm:flex-row">
                      <Button onClick={handleUnlock} size="lg">
                        <Lock className="h-4 w-4" />
                        Unlock now
                      </Button>
                      <Button
                        onClick={() => navigate("/subscription")}
                        variant="secondary"
                        size="lg"
                      >
                        <Crown className="h-4 w-4 text-amber-400" />
                        Get Premium
                      </Button>
                    </div>
                    {isAuthenticated && (
                      <button
                        type="button"
                        onClick={() => navigate("/wallet")}
                        className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-white/60 transition-colors hover:text-white"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add wallet funds
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Up next / episode queue sidebar */}
            <aside className="flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/[0.035]">
              <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
                <div>
                  <p className="text-sm font-bold">
                    {content.contentType === "EPISODE"
                      ? content.season?.title
                      : "More like this"}
                  </p>
                  <p className="mt-0.5 text-xs text-white/40">
                    {content.contentType === "EPISODE"
                      ? `${queue.length} episode${queue.length !== 1 ? "s" : ""}`
                      : "Curated for you"}
                  </p>
                </div>
                <ListVideo className="h-5 w-5 text-white/40" />
              </div>

              <div className="max-h-[420px] flex-1 space-y-1 overflow-y-auto p-2 xl:max-h-[calc(56.25vw-122px)]">
                {queue.map((item, index) => {
                  const isEpisode = "episodeNumber" in item;
                  const active = isEpisode && item.id === activeEpisode?.id;
                  const href = isEpisode
                    ? `/watch/episode/${item.id}`
                    : `/watch/movie/${item.id}`;
                  const thumbnail = isEpisode
                    ? (item.thumbnailUrl ?? content.image)
                    : (item.backdropUrl ?? item.posterUrl);
                  const itemDuration = isEpisode
                    ? item.durationMinutes
                    : item.runtimeMinutes;
                  const itemLocked =
                    item.accessMode === "LOCKED" &&
                    !canWatch({
                      accessMode: item.accessMode,
                      publicationStatus: item.publicationStatus,
                      contentId: item.id,
                    });

                  return (
                    <Link
                      key={item.id}
                      to={href}
                      className={`group flex gap-3 rounded-xl p-2.5 transition-colors ${
                        active ? "bg-white/10" : "hover:bg-white/[0.06]"
                      }`}
                    >
                      <div className="relative w-28 flex-shrink-0 overflow-hidden rounded-lg bg-white/5">
                        <img
                          src={resolveMediaUrl(thumbnail) ?? thumbnail}
                          alt=""
                          className="aspect-video h-full w-full object-cover opacity-80 transition group-hover:opacity-100"
                        />
                        {itemLocked && (
                          <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/75 text-amber-400">
                            <Lock className="h-3 w-3" />
                          </span>
                        )}
                        <div className="absolute inset-0 flex items-center justify-center bg-black/15">
                          {active ? (
                            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary">
                              {isPlaying ? (
                                <Pause className="h-3 w-3 fill-current" />
                              ) : (
                                <Play className="ml-0.5 h-3 w-3 fill-current" />
                              )}
                            </span>
                          ) : (
                            <Play className="h-5 w-5 fill-white opacity-0 transition-opacity group-hover:opacity-100" />
                          )}
                        </div>
                      </div>
                      <div className="min-w-0 flex-1 self-center">
                        <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-white/35">
                          {isEpisode
                            ? `Episode ${item.episodeNumber}`
                            : `${index + 1} · Movie`}
                        </p>
                        <p
                          className={`line-clamp-2 text-sm font-semibold leading-snug ${
                            active ? "text-primary" : "text-white/85"
                          }`}
                        >
                          {item.title}
                        </p>
                        <p className="mt-1 text-[11px] text-white/35">
                          {itemDuration} min
                          {!isEpisode && similarityByMovieId.has(item.id)
                            ? ` · ${similarityByMovieId.get(item.id)!.similarityScore}% match`
                            : ""}
                          {itemLocked
                            ? ` · ${formatVND(item.resolvedPrice)}`
                            : ""}
                        </p>
                      </div>
                    </Link>
                  );
                })}
              </div>

              <div className="flex items-center justify-between border-t border-white/10 px-5 py-3.5">
                <span className="text-xs font-medium text-white/55">
                  Autoplay next
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoplay}
                  onClick={() => setAutoplay((enabled) => !enabled)}
                  className={`relative h-6 w-11 rounded-full transition-colors ${
                    autoplay ? "bg-primary" : "bg-white/15"
                  }`}
                >
                  <span
                    className={`absolute left-1 top-1 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                      autoplay ? "translate-x-5" : "translate-x-0"
                    }`}
                  />
                </button>
              </div>
            </aside>
          </div>
        </div>
      </div>

      {/* Content details & playback info */}
      <div className="mx-auto max-w-[1500px] px-4 py-8 md:px-8 md:py-10">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
          <section>
            <div className="mb-4 flex flex-wrap items-center gap-2 text-xs font-medium text-muted-foreground">
              <span className="rounded-full border border-border bg-card px-3 py-1.5">
                {content.eyebrow}
              </span>
              <span className="rounded-full border border-border bg-card px-3 py-1.5">
                {quality}
              </span>
              <span className="rounded-full border border-border bg-card px-3 py-1.5">
                16+
              </span>
              {hasRealVideo && (
                <span className="rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-1.5 text-emerald-400">
                  HD Stream Ready
                </span>
              )}
              {hasPremium && content.accessMode === "LOCKED" && (
                <span className="flex items-center gap-1 rounded-full border border-amber-500/20 bg-amber-500/10 px-3 py-1.5 text-amber-400">
                  <Crown className="h-3 w-3" /> Premium access
                </span>
              )}
              {access && (
                <span className="flex items-center gap-1 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-1.5 text-emerald-400">
                  <Check className="h-3 w-3" /> Unlocked until{" "}
                  {new Date(access.expiresAt).toLocaleDateString()}
                </span>
              )}
            </div>

            <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-start">
              <div>
                <p className="mb-1 text-sm font-semibold text-primary">
                  {content.contentType === "EPISODE"
                    ? content.eyebrow
                    : "Featured movie"}
                </p>
                <h1 className="text-2xl font-black tracking-tight text-foreground md:text-4xl">
                  {content.title}
                </h1>
              </div>
              <div className="flex flex-shrink-0 items-center gap-2">
                <button
                  type="button"
                  disabled={favoriteMutation.isPending}
                  onClick={() => favoriteMutation.mutate()}
                  className={`flex h-10 items-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors ${
                    favorited
                      ? "border-primary/30 bg-primary/10 text-primary"
                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Heart
                    className={`h-4 w-4 ${favorited ? "fill-current" : ""}`}
                  />
                  <span className="hidden sm:inline">
                    {favorited ? "Saved" : "My list"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleShare}
                  className="flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-muted-foreground transition-colors hover:text-foreground"
                  aria-label="Share"
                >
                  <Share2 className="h-4 w-4" />
                </button>
              </div>
            </div>

            <p className="mt-5 max-w-4xl text-sm leading-7 text-muted-foreground md:text-base">
              {content.overview}
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-border pt-6 text-sm text-muted-foreground">
              <span className="flex items-center gap-2">
                <Clock3 className="h-4 w-4" />
                {content.durationMinutes} min
              </span>
              <span className="flex items-center gap-2">
                <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
                <strong className="text-foreground">
                  {content.voteAverage.toFixed(1)}
                </strong>{" "}
                / 10
              </span>
              <span className="flex items-center gap-2">
                <BadgeCheck className="h-4 w-4" />
                Directed by{" "}
                <strong className="text-foreground">{content.director}</strong>
              </span>
            </div>
          </section>

          <aside className="rounded-2xl border border-border bg-card p-5">
            <p className="mb-4 text-sm font-bold text-foreground">
              Playback details
            </p>
            <dl className="space-y-4 text-sm">
              <div className="flex items-center justify-between gap-4">
                <dt className="flex items-center gap-2 text-muted-foreground">
                  <Expand className="h-4 w-4" /> Quality
                </dt>
                <dd className="font-semibold text-foreground">{quality}</dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="flex items-center gap-2 text-muted-foreground">
                  <Languages className="h-4 w-4" /> Audio
                </dt>
                <dd className="font-semibold text-foreground">English</dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="flex items-center gap-2 text-muted-foreground">
                  <Captions className="h-4 w-4" /> Subtitles
                </dt>
                <dd className="font-semibold text-foreground">
                  {activeSubtitleLabel}
                </dd>
              </div>
            </dl>

            {currentUser && (
              <Link
                to="/history"
                className="mt-5 flex items-center justify-between border-t border-border pt-4 text-sm font-semibold text-foreground transition-colors hover:text-primary"
              >
                View watch history
                <ChevronRight className="h-4 w-4" />
              </Link>
            )}
          </aside>
        </div>
      </div>

      {unlockOpen && (
        <UnlockModal
          open
          onClose={() => setUnlockOpen(false)}
          contentId={content.item.id}
          contentType={content.contentType}
          title={content.title}
          price={content.resolvedPrice}
          durationHours={content.unlockDurationHours}
        />
      )}
    </>
  );
}

export default function WatchPage() {
  const { movieId, episodeId } = useParams();
  const location = useLocation();
  const autoStart = Boolean(
    (location.state as WatchLocationState | null)?.autoStart,
  );
  const { currentUser, isAuthenticated } = useAuth();
  const navigate = useNavigate();

  const movieQuery = useQuery({
    queryKey: ["movies", "detail", movieId],
    queryFn: () => getMovieById(movieId!),
    enabled: Boolean(movieId),
    staleTime: WATCH_DETAIL_STALE_MS,
    retry: false,
  });

  const episodeQuery = useQuery({
    queryKey: ["series", "episode-watch", episodeId],
    queryFn: () => getEpisodeWatchDetail(episodeId!),
    enabled: Boolean(episodeId),
    staleTime: WATCH_DETAIL_STALE_MS,
    retry: false,
  });

  const { refetch: refetchMovie } = movieQuery;
  const { refetch: refetchEpisode } = episodeQuery;
  // Re-fetch the detail to mint a fresh signed stream URL (used by stream recovery)
  const refreshPlaybackUrl = useCallback(async () => {
    if (movieId) {
      const { data } = await refetchMovie();
      return data?.playbackUrl;
    }
    if (episodeId) {
      const { data } = await refetchEpisode();
      return data?.episode.playbackUrl;
    }
    return undefined;
  }, [episodeId, movieId, refetchEpisode, refetchMovie]);

  const similarMoviesQuery = useQuery({
    queryKey: ["movies", "similar", movieId],
    queryFn: () => getSimilarMovies(movieId!, 6),
    enabled: Boolean(movieId),
  });

  const historyQuery = useQuery({
    queryKey: ["collections", "history", currentUser?.id],
    queryFn: getWatchHistory,
    enabled: isAuthenticated,
  });

  const isLoading =
    (Boolean(movieId) && movieQuery.isLoading) ||
    (Boolean(episodeId) && episodeQuery.isLoading) ||
    (isAuthenticated && historyQuery.isLoading);

  const content = useMemo<ResolvedContent | null>(() => {
    if (movieId && movieQuery.data) {
      const movie = movieQuery.data;
      return {
        item: movie,
        contentType: "MOVIE",
        title: movie.title,
        eyebrow: `${movie.releaseYear} · ${movie.genres.join(" · ")}`,
        overview: movie.overview,
        image: movie.backdropUrl ?? movie.posterUrl,
        playbackUrl: movie.playbackUrl,
        durationMinutes: movie.runtimeMinutes,
        accessMode: movie.accessMode,
        resolvedPrice: movie.resolvedPrice,
        unlockDurationHours: movie.unlockDurationHours,
        backHref: `/movie/${movie.id}`,
        favoriteTargetId: movie.id,
        favoriteTargetType: "MOVIE",
        voteAverage: movie.voteAverage,
        director: movie.director,
        movie,
      };
    }

    if (episodeId && episodeQuery.data) {
      const { episode, season, series, nextEpisode } = episodeQuery.data;
      return {
        item: episode,
        contentType: "EPISODE",
        title: episode.title,
        eyebrow: `${series.title} · S${season.seasonNumber} E${episode.episodeNumber}`,
        overview: episode.overview,
        image: episode.thumbnailUrl ?? series.backdropUrl ?? series.posterUrl,
        playbackUrl: episode.playbackUrl,
        durationMinutes: episode.durationMinutes,
        accessMode: episode.accessMode,
        resolvedPrice: episode.resolvedPrice,
        unlockDurationHours: episode.unlockDurationHours,
        backHref: `/series/${series.id}`,
        favoriteTargetId: series.id,
        favoriteTargetType: "SERIES",
        voteAverage: series.voteAverage,
        director: series.director,
        series,
        season,
        nextEpisode,
      };
    }

    return null;
  }, [episodeId, episodeQuery.data, movieId, movieQuery.data]);

  if (isLoading) {
    return <WatchPageSkeleton />;
  }

  if (!content || content.item.publicationStatus !== "PUBLISHED") {
    return (
      <div className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center px-4 text-center">
        <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-full border border-border bg-card">
          <ListVideo className="h-7 w-7 text-muted-foreground" />
        </div>
        <h1 className="mb-2 text-2xl font-bold text-foreground">
          Content not found
        </h1>
        <p className="mb-6 text-sm text-muted-foreground">
          This title may have been removed or is currently unavailable.
        </p>
        <Button onClick={() => navigate("/movies")}>Browse movies</Button>
      </div>
    );
  }

  const savedEntry = historyQuery.data?.find(
    (h) => h.contentId === content.item.id,
  );
  const initialProgress = savedEntry?.progressSeconds ?? 0;

  return (
    <WatchPageContent
      key={content.item.id}
      content={content}
      initialProgress={initialProgress}
      similarMovies={similarMoviesQuery.data ?? []}
      autoStart={autoStart}
      refreshPlaybackUrl={refreshPlaybackUrl}
    />
  );
}
