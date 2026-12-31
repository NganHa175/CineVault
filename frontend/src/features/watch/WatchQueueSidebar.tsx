import { Link } from "react-router";
import { ListVideo, Lock, Pause, Play } from "lucide-react";
import { formatVND } from "@/lib/format";
import { resolveMediaUrl } from "@/lib/mediaUrl";
import type { SimilarMovieItem } from "@/services/recommendationService";
import type { Episode, Movie } from "@/types";
import type { ResolvedContent } from "./watchTypes";

interface WatchQueueSidebarProps {
  content: ResolvedContent;
  queue: Array<Episode | Movie>;
  similarityByMovieId: Map<string, SimilarMovieItem>;
  activeEpisodeId?: string;
  isPlaying: boolean;
  autoplay: boolean;
  onToggleAutoplay: () => void;
  canWatch: (target: {
    accessMode: "FREE" | "LOCKED";
    publicationStatus: "PUBLISHED" | "HIDDEN";
    contentId: string;
  }) => boolean;
}

export default function WatchQueueSidebar({
  content,
  queue,
  similarityByMovieId,
  activeEpisodeId,
  isPlaying,
  autoplay,
  onToggleAutoplay,
  canWatch,
}: WatchQueueSidebarProps) {
  return (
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
          const active = isEpisode && item.id === activeEpisodeId;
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
                  {itemLocked ? ` · ${formatVND(item.resolvedPrice)}` : ""}
                </p>
              </div>
            </Link>
          );
        })}
      </div>

      <div className="flex items-center justify-between border-t border-white/10 px-5 py-3.5">
        <span className="text-xs font-medium text-white/55">Autoplay next</span>
        <button
          type="button"
          role="switch"
          aria-checked={autoplay}
          onClick={onToggleAutoplay}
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
  );
}
