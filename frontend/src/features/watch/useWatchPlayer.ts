import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type SyntheticEvent,
} from "react";
import { useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { resolveMediaUrl } from "@/lib/mediaUrl";
import { saveWatchProgressApi } from "@/services/collectionService";
import { getEpisodeWatchDetail } from "@/services/movieService";
import {
  CONTROLS_HIDE_DELAY_MS,
  MAX_STREAM_RECOVERY_ATTEMPTS,
  NEXT_EPISODE_PREFETCH_SECONDS,
  PROGRESS_SAVE_INTERVAL_SECONDS,
  RECOVERY_RESET_AFTER_MS,
  STALL_RECOVERY_TIMEOUT_MS,
  WATCH_DETAIL_STALE_MS,
  type PlayerMenu,
  type QualityOption,
  type ResolvedContent,
  type SubtitleOption,
  type WatchLocationState,
} from "./watchTypes";
import { isMediaTokenStale, resolveResumePoint } from "./watchUtils";

interface UseWatchPlayerParams {
  content: ResolvedContent;
  initialProgress: number;
  autoStart: boolean;
  isAuthenticated: boolean;
  watchable: boolean;
  refreshPlaybackUrl: () => Promise<string | undefined>;
}

export function useWatchPlayer({
  content,
  initialProgress,
  autoStart,
  isAuthenticated,
  watchable,
  refreshPlaybackUrl,
}: UseWatchPlayerParams) {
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
  const [subtitle, setSubtitle] = useState<SubtitleOption>("VI");
  const [quality, setQuality] = useState<QualityOption>("4K UHD");
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [activeMenu, setActiveMenu] = useState<PlayerMenu>(null);
  const [controlsVisible, setControlsVisible] = useState(true);

  const hasAppliedInitialProgressRef = useRef(false);
  const hideControlsTimerRef = useRef<number | null>(null);
  const lastPointerPosRef = useRef<{ x: number; y: number } | null>(null);
  const progressRef = useRef(progress);
  const lastSavedRef = useRef<number>(0);
  const isScrubbingRef = useRef(false);
  const playIntentRef = useRef(false);
  const pendingResumeRef = useRef<{ time: number; play: boolean } | null>(null);
  const recoveryAttemptsRef = useRef(0);
  const lastRecoveryAtRef = useRef(0);
  const recoveryTimerRef = useRef<number | null>(null);
  const stallTimerRef = useRef<number | null>(null);
  const hasAutoStartedRef = useRef(false);
  const prefetchedNextEpisodeRef = useRef(false);

  useEffect(() => {
    progressRef.current = progress;
  }, [progress]);

  const persistProgress = useCallback(
    (seconds: number) => {
      const safeSec = Math.floor(seconds);
      if (!isAuthenticated || totalSeconds <= 0 || safeSec <= 0) return;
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
   * Refreshes the signed stream URL when its token is (almost) expired or from attempt 2+.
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

  const retryPlayback = useCallback(() => {
    recoveryAttemptsRef.current = 0;
    void recoverStream({ forceRefresh: true });
  }, [recoverStream]);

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
        if (!navigator.onLine) return;
        void recoverStreamRef.current(options);
      }, delay);
      return true;
    },
    [],
  );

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
        Boolean(video.error) || (playIntentRef.current && video.readyState < 3);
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

  const previewScrub = useCallback(
    (targetSec: number) => {
      isScrubbingRef.current = true;
      const clamped = Math.min(totalSeconds, Math.max(0, targetSec));
      progressRef.current = clamped;
      setProgress(clamped);
    },
    [totalSeconds],
  );

  const commitScrub = useCallback(() => {
    if (!isScrubbingRef.current) return;
    isScrubbingRef.current = false;
    const video = videoRef.current;
    if (
      hasRealVideo &&
      video &&
      Math.abs(video.currentTime - progressRef.current) < 1
    ) {
      return;
    }
    seekTo(progressRef.current);
  }, [hasRealVideo, seekTo]);

  const startScrub = useCallback(() => {
    isScrubbingRef.current = true;
    window.addEventListener("pointerup", commitScrub, { once: true });
  }, [commitScrub]);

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

  const goToNextEpisode = useCallback(
    (episodeId: string) => {
      navigate(`/watch/episode/${episodeId}`, {
        state: { autoStart: true } satisfies WatchLocationState,
      });
    },
    [navigate],
  );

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
            goToNextEpisode(content.nextEpisode.id);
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
    goToNextEpisode,
    hasRealVideo,
    isPlaying,
    persistProgress,
    playbackSpeed,
    totalSeconds,
    watchable,
  ]);

  // Flush progress when the tab is hidden / closed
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

  // Prefetch next episode details shortly before ending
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

  // Save latest progress & refresh history cache when leaving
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

  // Keyboard shortcuts
  useEffect(() => {
    if (!watchable) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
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

  const handlePlayerMouseMove = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      const prev = lastPointerPosRef.current;
      if (
        prev &&
        Math.abs(event.clientX - prev.x) < 2 &&
        Math.abs(event.clientY - prev.y) < 2
      ) {
        return;
      }
      lastPointerPosRef.current = { x: event.clientX, y: event.clientY };
      revealControls();
    },
    [revealControls],
  );

  const handlePlayerMouseLeave = useCallback(() => {
    lastPointerPosRef.current = null;
    if (hasRealVideo && isPlaying && !activeMenu && !isScrubbingRef.current) {
      clearHideControlsTimer();
      setControlsVisible(false);
    }
  }, [activeMenu, clearHideControlsTimer, hasRealVideo, isPlaying]);

  const handlePlayerClick = useCallback(() => {
    revealControls();
    if (activeMenu) {
      setActiveMenu(null);
    } else if (hasRealVideo) {
      togglePlay();
    }
  }, [activeMenu, hasRealVideo, revealControls, togglePlay]);

  // --- HTML5 <video> event handlers ----------------------------------------
  const onVideoLoadedMetadata = useCallback(
    (event: SyntheticEvent<HTMLVideoElement>) => {
      setVideoError(null);
      const el = event.currentTarget;
      if (Number.isFinite(el.duration) && el.duration > 0) {
        const realDur = Math.floor(el.duration);
        setVideoDuration(realDur);
        const pendingResume = pendingResumeRef.current;
        if (pendingResume) {
          pendingResumeRef.current = null;
          hasAppliedInitialProgressRef.current = true;
          el.currentTime = Math.min(pendingResume.time, realDur);
          if (pendingResume.play) {
            void el.play().catch(() => undefined);
          }
        } else if (!hasAppliedInitialProgressRef.current) {
          hasAppliedInitialProgressRef.current = true;
          const resumeAt = resolveResumePoint(initialProgress, realDur);
          el.currentTime = resumeAt;
          setProgress(resumeAt);
        }
      }
      if (autoStart && !hasAutoStartedRef.current) {
        hasAutoStartedRef.current = true;
        playIntentRef.current = true;
        void el.play().catch((err: unknown) => {
          if (err instanceof DOMException && err.name === "NotAllowedError") {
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
    },
    [autoStart, initialProgress],
  );

  const onVideoTimeUpdate = useCallback(
    (event: SyntheticEvent<HTMLVideoElement>) => {
      clearStallTimer();
      if (
        recoveryAttemptsRef.current > 0 &&
        Date.now() - lastRecoveryAtRef.current > RECOVERY_RESET_AFTER_MS
      ) {
        recoveryAttemptsRef.current = 0;
      }
      if (isScrubbingRef.current || pendingResumeRef.current) return;
      const sec = Math.floor(event.currentTarget.currentTime);
      setProgress(sec);
      if (
        Math.abs(sec - lastSavedRef.current) >= PROGRESS_SAVE_INTERVAL_SECONDS
      ) {
        persistProgress(sec);
      }
    },
    [clearStallTimer, persistProgress],
  );

  const onVideoPlay = useCallback(() => {
    playIntentRef.current = true;
    setVideoError(null);
    setIsPlaying(true);
    setIsBuffering(false);
  }, []);

  const onVideoPlaying = useCallback(() => {
    clearStallTimer();
    setVideoError(null);
    setIsBuffering(false);
  }, [clearStallTimer]);

  const onVideoWaiting = useCallback(() => {
    setIsBuffering(true);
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
  }, [clearStallTimer]);

  const onVideoStalled = useCallback(
    (event: SyntheticEvent<HTMLVideoElement>) => {
      const el = event.currentTarget;
      if (!el.paused && el.readyState < 3) setIsBuffering(true);
    },
    [],
  );

  const onVideoPause = useCallback(() => {
    clearStallTimer();
    setIsPlaying(false);
    setIsBuffering(false);
    if (videoRef.current) {
      persistProgress(videoRef.current.currentTime);
    }
  }, [clearStallTimer, persistProgress]);

  const onVideoEnded = useCallback(() => {
    playIntentRef.current = false;
    setIsPlaying(false);
    persistProgress(totalSeconds);
    if (autoplay && content.nextEpisode) {
      toast.info(`Up next: ${content.nextEpisode.title}`);
      goToNextEpisode(content.nextEpisode.id);
    }
  }, [autoplay, content.nextEpisode, goToNextEpisode, persistProgress, totalSeconds]);

  const onVideoError = useCallback(
    (event: SyntheticEvent<HTMLVideoElement>) => {
      setIsPlaying(false);
      const code = event.currentTarget.error?.code;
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
    },
    [resolvedVideoUrl, scheduleRecovery],
  );

  const shouldShowControls =
    !hasRealVideo ||
    !isPlaying ||
    Boolean(activeMenu) ||
    Boolean(videoError) ||
    controlsVisible;

  const progressPercent =
    totalSeconds > 0 ? Math.min(100, (progress / totalSeconds) * 100) : 0;

  return {
    playerRef,
    videoRef,
    resolvedVideoUrl,
    resolvedPosterImage,
    hasRealVideo,
    isPlaying,
    isBuffering,
    videoError,
    isMuted,
    setIsMuted,
    volume,
    setVolume,
    progress,
    totalSeconds,
    progressPercent,
    isFullscreen,
    autoplay,
    setAutoplay,
    subtitle,
    setSubtitle,
    quality,
    setQuality,
    playbackSpeed,
    setPlaybackSpeed,
    activeMenu,
    setActiveMenu,
    shouldShowControls,
    revealControls,
    togglePlay,
    seekBy,
    startScrub,
    previewScrub,
    commitScrub,
    toggleFullscreen,
    retryPlayback,
    goToNextEpisode,
    handlePlayerMouseMove,
    handlePlayerMouseLeave,
    handlePlayerClick,
    videoHandlers: {
      onLoadedMetadata: onVideoLoadedMetadata,
      onTimeUpdate: onVideoTimeUpdate,
      onPlay: onVideoPlay,
      onPlaying: onVideoPlaying,
      onWaiting: onVideoWaiting,
      onStalled: onVideoStalled,
      onPause: onVideoPause,
      onEnded: onVideoEnded,
      onError: onVideoError,
    },
  };
}
