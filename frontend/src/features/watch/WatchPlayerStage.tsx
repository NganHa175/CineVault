import type { RefObject } from "react";
import { AlertTriangle, Download, Pause, Play } from "lucide-react";
import type { useWatchPlayer } from "./useWatchPlayer";
import WatchAccessOverlay from "./WatchAccessOverlay";
import WatchPlayerControls from "./WatchPlayerControls";
import type { ResolvedContent } from "./watchTypes";

type WatchPlayerState = Omit<
  ReturnType<typeof useWatchPlayer>,
  "playerRef" | "videoRef"
>;

interface WatchPlayerStageProps {
  content: ResolvedContent;
  playerRef: RefObject<HTMLDivElement | null>;
  videoRef: RefObject<HTMLVideoElement | null>;
  player: WatchPlayerState;
  watchable: boolean;
  requiresSignIn: boolean;
  isAuthenticated: boolean;
  onUnlock: () => void;
}

export default function WatchPlayerStage({
  content,
  playerRef,
  videoRef,
  player,
  watchable,
  requiresSignIn,
  isAuthenticated,
  onUnlock,
}: WatchPlayerStageProps) {
  const controlsFadeClass = player.shouldShowControls
    ? "opacity-100"
    : "pointer-events-none opacity-0";

  return (
    <div
      ref={playerRef}
      onMouseMove={player.handlePlayerMouseMove}
      onMouseLeave={player.handlePlayerMouseLeave}
      onTouchStart={() => player.revealControls()}
      onClick={player.handlePlayerClick}
      className={`group/player relative aspect-video overflow-hidden rounded-2xl border border-white/10 bg-black shadow-[0_24px_80px_rgba(0,0,0,0.45)] ${
        watchable &&
        player.hasRealVideo &&
        player.isPlaying &&
        !player.shouldShowControls
          ? "cursor-none"
          : ""
      }`}
    >
      {player.hasRealVideo ? (
        <video
          ref={videoRef}
          src={player.resolvedVideoUrl}
          poster={player.resolvedPosterImage}
          playsInline
          preload="metadata"
          {...player.videoHandlers}
          className="absolute inset-0 h-full w-full bg-black object-contain"
        />
      ) : (
        <img
          src={player.resolvedPosterImage}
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
                {player.isPlaying ? "Now playing" : "Paused"}
                {player.hasRealVideo ? " · Direct Stream" : " · Preview"}
              </p>
              <p className="mt-1 truncate text-sm font-semibold text-white md:text-base">
                {content.title}
              </p>
            </div>
            <div className="ml-4 flex flex-shrink-0 items-center gap-2">
              {player.playbackSpeed !== 1 && (
                <span className="rounded-md border border-white/15 bg-black/40 px-2 py-1 text-[10px] font-bold tracking-wider text-white/80 backdrop-blur">
                  {player.playbackSpeed}x
                </span>
              )}
              <span className="rounded-md border border-white/15 bg-black/30 px-2 py-1 text-[10px] font-bold tracking-wider text-white/75 backdrop-blur">
                {player.quality}
              </span>
            </div>
          </div>

          {/* Center play/pause or playback diagnostic */}
          {player.hasRealVideo && player.videoError ? (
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
                  {player.videoError}
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={player.retryPlayback}
                    className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white transition hover:bg-primary/90"
                  >
                    Retry Playback
                  </button>
                  {player.resolvedVideoUrl && (
                    <a
                      href={player.resolvedVideoUrl}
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
              {player.hasRealVideo && player.isBuffering && (
                <div className="pointer-events-none absolute left-1/2 top-1/2 z-20 flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-full border border-white/15 bg-black/75 px-4 py-2 text-xs font-medium text-white backdrop-blur-md">
                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                  Buffering / reconnecting stream...
                </div>
              )}
              <button
                type="button"
                aria-label={player.isPlaying ? "Pause" : "Play"}
                onClick={(event) => {
                  event.stopPropagation();
                  player.togglePlay();
                }}
                className={`absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/25 bg-black/35 text-white shadow-2xl backdrop-blur-md transition-all hover:scale-105 hover:bg-primary ${
                  player.isPlaying
                    ? player.shouldShowControls
                      ? "h-14 w-14 opacity-100"
                      : "pointer-events-none h-14 w-14 opacity-0"
                    : "h-16 w-16 opacity-100 md:h-20 md:w-20"
                }`}
              >
                {player.isPlaying ? (
                  <Pause className="h-6 w-6 fill-current md:h-7 md:w-7" />
                ) : (
                  <Play className="ml-1 h-7 w-7 fill-current md:h-9 md:w-9" />
                )}
              </button>
            </>
          )}

          {/* Subtitle preview (preview mode only so real video stays clean) */}
          {!player.hasRealVideo &&
            player.isPlaying &&
            player.subtitle !== "OFF" && (
              <div className="pointer-events-none absolute inset-x-6 bottom-20 flex justify-center md:bottom-24">
                <span className="rounded-md bg-black/70 px-3 py-1 text-center text-xs font-medium text-white/95 backdrop-blur-sm md:text-sm">
                  {player.subtitle === "VI"
                    ? `[Phụ đề Tiếng Việt] Đang phát "${content.title}"...`
                    : `[English CC] Now streaming "${content.title}"...`}
                </span>
              </div>
            )}

          <WatchPlayerControls
            controlsFadeClass={controlsFadeClass}
            progress={player.progress}
            totalSeconds={player.totalSeconds}
            progressPercent={player.progressPercent}
            isPlaying={player.isPlaying}
            isMuted={player.isMuted}
            volume={player.volume}
            isFullscreen={player.isFullscreen}
            subtitle={player.subtitle}
            quality={player.quality}
            playbackSpeed={player.playbackSpeed}
            activeMenu={player.activeMenu}
            nextEpisode={content.nextEpisode}
            onRevealControls={player.revealControls}
            onTogglePlay={player.togglePlay}
            onSeekBy={player.seekBy}
            onStartScrub={player.startScrub}
            onPreviewScrub={player.previewScrub}
            onCommitScrub={player.commitScrub}
            onToggleMute={() => player.setIsMuted((muted) => !muted)}
            onChangeVolume={(nextVolume) => {
              player.setVolume(nextVolume);
              player.setIsMuted(false);
            }}
            onSelectSubtitle={(option) => {
              player.setSubtitle(option);
              player.setActiveMenu(null);
            }}
            onSelectQuality={player.setQuality}
            onSelectSpeed={player.setPlaybackSpeed}
            onToggleMenu={(menu) =>
              player.setActiveMenu((current) =>
                current === menu ? null : menu,
              )
            }
            onToggleFullscreen={() => void player.toggleFullscreen()}
            onGoToNextEpisode={player.goToNextEpisode}
          />
        </>
      ) : (
        <WatchAccessOverlay
          content={content}
          requiresSignIn={requiresSignIn}
          isAuthenticated={isAuthenticated}
          onUnlock={onUnlock}
        />
      )}
    </div>
  );
}
