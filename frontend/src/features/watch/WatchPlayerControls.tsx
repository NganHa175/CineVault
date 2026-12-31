import type { ReactNode } from "react";
import {
  Captions,
  Check,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Settings,
  SkipForward,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { Episode } from "@/types";
import {
  PLAYBACK_SPEEDS,
  QUALITY_OPTIONS,
  SUBTITLE_OPTIONS,
  type PlayerMenu,
  type QualityOption,
  type SubtitleOption,
} from "./watchTypes";
import { formatTime } from "./watchUtils";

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

interface WatchPlayerControlsProps {
  controlsFadeClass: string;
  progress: number;
  totalSeconds: number;
  progressPercent: number;
  isPlaying: boolean;
  isMuted: boolean;
  volume: number;
  isFullscreen: boolean;
  subtitle: SubtitleOption;
  quality: QualityOption;
  playbackSpeed: number;
  activeMenu: PlayerMenu;
  nextEpisode?: Episode;
  onRevealControls: () => void;
  onTogglePlay: () => void;
  onSeekBy: (seconds: number) => void;
  onStartScrub: () => void;
  onPreviewScrub: (seconds: number) => void;
  onCommitScrub: () => void;
  onToggleMute: () => void;
  onChangeVolume: (volume: number) => void;
  onSelectSubtitle: (subtitle: SubtitleOption) => void;
  onSelectQuality: (quality: QualityOption) => void;
  onSelectSpeed: (speed: number) => void;
  onToggleMenu: (menu: Exclude<PlayerMenu, null>) => void;
  onToggleFullscreen: () => void;
  onGoToNextEpisode: (episodeId: string) => void;
}

export default function WatchPlayerControls({
  controlsFadeClass,
  progress,
  totalSeconds,
  progressPercent,
  isPlaying,
  isMuted,
  volume,
  isFullscreen,
  subtitle,
  quality,
  playbackSpeed,
  activeMenu,
  nextEpisode,
  onRevealControls,
  onTogglePlay,
  onSeekBy,
  onStartScrub,
  onPreviewScrub,
  onCommitScrub,
  onToggleMute,
  onChangeVolume,
  onSelectSubtitle,
  onSelectQuality,
  onSelectSpeed,
  onToggleMenu,
  onToggleFullscreen,
  onGoToNextEpisode,
}: WatchPlayerControlsProps) {
  return (
    <div
      className={`absolute inset-x-0 bottom-0 p-3 transition-opacity duration-300 md:p-5 ${controlsFadeClass}`}
      onClick={(event) => event.stopPropagation()}
      onPointerUp={onRevealControls}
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
            onChange={(event) => onPreviewScrub(Number(event.target.value))}
            onPointerDown={onStartScrub}
            onKeyUp={onCommitScrub}
            onBlur={onCommitScrub}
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
            onClick={onTogglePlay}
          >
            {isPlaying ? (
              <Pause className="h-5 w-5 fill-current" />
            ) : (
              <Play className="h-5 w-5 fill-current" />
            )}
          </PlayerIconButton>
          <PlayerIconButton
            label="Back 10 seconds (J)"
            onClick={() => onSeekBy(-10)}
          >
            <RotateCcw className="h-5 w-5" />
          </PlayerIconButton>
          <PlayerIconButton
            label="Forward 10 seconds (L)"
            onClick={() => onSeekBy(10)}
          >
            <RotateCw className="h-5 w-5" />
          </PlayerIconButton>
          {nextEpisode && (
            <PlayerIconButton
              label={`Next episode: ${nextEpisode.title}`}
              onClick={() => onGoToNextEpisode(nextEpisode.id)}
            >
              <SkipForward className="h-5 w-5" />
            </PlayerIconButton>
          )}
          <div className="group/volume hidden items-center sm:flex">
            <PlayerIconButton
              label={isMuted ? "Unmute (M)" : "Mute (M)"}
              onClick={onToggleMute}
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
              onChange={(event) => onChangeVolume(Number(event.target.value))}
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
                  onClick={() => onSelectSubtitle(option.value)}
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
                    onClick={() => onSelectQuality(option)}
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
                    onClick={() => onSelectSpeed(speed)}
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
            onClick={() => onToggleMenu("subtitles")}
          >
            <Captions className="h-5 w-5" />
          </PlayerIconButton>
          <PlayerIconButton
            label="Player settings"
            active={activeMenu === "settings"}
            onClick={() => onToggleMenu("settings")}
          >
            <Settings className="h-5 w-5" />
          </PlayerIconButton>
          <PlayerIconButton
            label={isFullscreen ? "Exit fullscreen (F)" : "Fullscreen (F)"}
            onClick={onToggleFullscreen}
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
  );
}
