import { Link } from "react-router";
import {
  BadgeCheck,
  Captions,
  Check,
  ChevronRight,
  Clock3,
  Crown,
  Expand,
  Heart,
  Languages,
  Share2,
  Star,
} from "lucide-react";
import {
  SUBTITLE_OPTIONS,
  type QualityOption,
  type ResolvedContent,
  type SubtitleOption,
} from "./watchTypes";

interface WatchContentDetailsProps {
  content: ResolvedContent;
  quality: QualityOption;
  subtitle: SubtitleOption;
  hasRealVideo: boolean;
  hasPremium: boolean;
  accessExpiresAt?: string;
  favorited: boolean;
  favoritePending: boolean;
  hasCurrentUser: boolean;
  onToggleFavorite: () => void;
  onShare: () => void;
}

export default function WatchContentDetails({
  content,
  quality,
  subtitle,
  hasRealVideo,
  hasPremium,
  accessExpiresAt,
  favorited,
  favoritePending,
  hasCurrentUser,
  onToggleFavorite,
  onShare,
}: WatchContentDetailsProps) {
  const activeSubtitleLabel =
    SUBTITLE_OPTIONS.find((option) => option.value === subtitle)?.label ??
    "Off";

  return (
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
            {accessExpiresAt && (
              <span className="flex items-center gap-1 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-1.5 text-emerald-400">
                <Check className="h-3 w-3" /> Unlocked until{" "}
                {new Date(accessExpiresAt).toLocaleDateString()}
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
                disabled={favoritePending}
                onClick={onToggleFavorite}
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
                onClick={onShare}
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

          {hasCurrentUser && (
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
  );
}
