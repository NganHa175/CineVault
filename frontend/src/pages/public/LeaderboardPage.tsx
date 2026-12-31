import { Link, useSearchParams } from "react-router";
import {
  ChevronRight,
  Crown,
  Eye,
  Flame,
  Heart,
  Lock,
  Medal,
  Star,
  Trophy,
  Unlock,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { EmptyState, Skeleton, SkeletonImage } from "@/components/ui/Skeleton";
import { formatGenreLabel, formatVND } from "@/lib/format";
import { resolveMediaUrl } from "@/lib/mediaUrl";
import {
  getMovieLeaderboard,
  type LeaderboardItem,
  type LeaderboardPeriod,
} from "@/services/movieService";

const PERIODS: { value: LeaderboardPeriod; label: string; desc: string }[] = [
  { value: "day", label: "Today", desc: "Hottest movies in the last 24 hours" },
  { value: "week", label: "This Week", desc: "Most popular titles over the past 7 days" },
  { value: "month", label: "This Month", desc: "Top-performing movies in the last 30 days" },
  { value: "year", label: "This Year", desc: `Biggest hits of ${new Date().getFullYear()}` },
  { value: "all", label: "All Time", desc: "Highest-ranked CineVault legends" },
];

function isValidPeriod(raw: string | null): raw is LeaderboardPeriod {
  return (
    raw === "day" ||
    raw === "week" ||
    raw === "month" ||
    raw === "year" ||
    raw === "all"
  );
}

function LeaderboardSkeleton() {
  return (
    <div role="status" aria-label="Loading leaderboard" className="space-y-8">
      <div className="grid gap-5 md:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <div
            key={i}
            className="overflow-hidden rounded-2xl border border-border bg-card"
          >
            <Skeleton className="aspect-video w-full rounded-none" />
            <div className="p-4 space-y-2.5">
              <Skeleton className="h-5 w-3/4 rounded-md" />
              <Skeleton className="h-3.5 w-1/2 rounded-md" />
              <Skeleton className="h-4 w-2/3 rounded-md" />
            </div>
          </div>
        ))}
      </div>
      <div className="space-y-2.5">
        {Array.from({ length: 7 }).map((_, i) => (
          <div
            key={i}
            className="flex items-center gap-4 rounded-2xl border border-border bg-card p-3.5"
          >
            <Skeleton className="h-7 w-8 rounded-md" />
            <Skeleton className="h-16 w-11 rounded-lg flex-shrink-0" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-48 max-w-full rounded-md" />
              <Skeleton className="h-3 w-36 rounded-md" />
            </div>
            <Skeleton className="h-6 w-20 rounded-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

function PodiumCard({ item }: { item: LeaderboardItem }) {
  const { rank, movie, hotScore, views, favorites, unlocks } = item;

  const rankTheme =
    rank === 1
      ? {
          ring: "border-amber-500/50 bg-gradient-to-b from-amber-500/15 via-card to-card",
          badge: "bg-amber-400 text-black",
          icon: Crown,
        }
      : rank === 2
        ? {
            ring: "border-slate-400/40 bg-gradient-to-b from-slate-400/10 via-card to-card",
            badge: "bg-slate-300 text-black",
            icon: Medal,
          }
        : {
            ring: "border-orange-500/40 bg-gradient-to-b from-orange-500/10 via-card to-card",
            badge: "bg-orange-400 text-black",
            icon: Medal,
          };

  const RankIcon = rankTheme.icon;

  return (
    <Link
      to={`/movie/${movie.id}`}
      className={`group relative flex flex-col overflow-hidden rounded-2xl border transition-all duration-300 hover:-translate-y-0.5 hover:border-primary/60 ${rankTheme.ring}`}
    >
      <div className="relative aspect-video w-full overflow-hidden">
        <SkeletonImage
          src={
            resolveMediaUrl(movie.backdropUrl ?? movie.posterUrl) ??
            (movie.backdropUrl ?? movie.posterUrl)
          }
          alt={movie.title}
          wrapperClassName="h-full w-full"
          imgClassName="transition-transform duration-500 group-hover:scale-105"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />

        <div className="absolute left-3 top-3 flex items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-black shadow ${rankTheme.badge}`}
          >
            <RankIcon className="h-3.5 w-3.5" /> #{rank}
          </span>
          {movie.accessMode === "FREE" ? (
            <span className="rounded-full bg-emerald-600/90 px-2 py-0.5 text-[10px] font-bold text-white">
              FREE
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-white">
              <Lock className="h-2.5 w-2.5" />
              {formatVND(movie.resolvedPrice)}
            </span>
          )}
        </div>

        <div className="absolute right-3 top-3 flex items-center gap-1 rounded-full bg-black/70 px-2 py-0.5 text-xs font-bold text-white backdrop-blur-sm">
          <Star className="h-3 w-3 fill-yellow-400 text-yellow-400" />
          {movie.voteAverage.toFixed(1)}
        </div>

        <div className="absolute inset-x-3 bottom-3">
          <h2 className="truncate text-lg font-black text-white group-hover:text-primary transition-colors">
            {movie.title}
          </h2>
          <p className="text-xs text-white/75">
            {movie.releaseYear} · {movie.genres.slice(0, 2).map(formatGenreLabel).join(", ")}
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-3 text-muted-foreground">
          <span className="inline-flex items-center gap-1" title="Views">
            <Eye className="h-3.5 w-3.5 text-blue-400" />
            {views}
          </span>
          <span className="inline-flex items-center gap-1" title="Favorites">
            <Heart className="h-3.5 w-3.5 text-red-400" />
            {favorites}
          </span>
          <span className="inline-flex items-center gap-1" title="Unlocks">
            <Unlock className="h-3.5 w-3.5 text-emerald-400" />
            {unlocks}
          </span>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-primary/15 px-2.5 py-0.5 font-bold text-primary">
          <Flame className="h-3 w-3" /> {hotScore.toFixed(0)} pts
        </span>
      </div>
    </Link>
  );
}

export default function LeaderboardPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawPeriod = searchParams.get("period");
  const period: LeaderboardPeriod = isValidPeriod(rawPeriod)
    ? rawPeriod
    : "week";

  const { data, isLoading } = useQuery({
    queryKey: ["movies", "leaderboard", period],
    queryFn: () => getMovieLeaderboard(period, 20),
    staleTime: 60_000,
  });

  const activeMeta =
    PERIODS.find((p) => p.value === period) ?? PERIODS[1]!;
  const items = data?.items ?? [];
  const topThree = items.slice(0, 3);
  const rest = items.slice(3);

  function selectPeriod(next: LeaderboardPeriod) {
    setSearchParams({ period: next }, { replace: true });
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 md:px-8">
      {/* Header */}
      <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/10 px-3 py-1 text-xs font-bold uppercase tracking-wider text-primary">
            <Trophy className="h-3.5 w-3.5" /> Trending Charts
          </div>
          <h1 className="text-2xl font-black text-foreground md:text-4xl">
            Movie Leaderboard
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {activeMeta.desc} — ranked by views, favorites, unlocks &amp; ratings.
          </p>
        </div>

        {/* Period Switcher */}
        <div
          role="tablist"
          aria-label="Leaderboard timeframe"
          className="inline-flex flex-wrap gap-1 rounded-2xl border border-border bg-card p-1.5"
        >
          {PERIODS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={period === tab.value}
              onClick={() => selectPeriod(tab.value)}
              className={`rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${
                period === tab.value
                  ? "bg-primary text-white shadow-sm"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <LeaderboardSkeleton />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Trophy}
          title="No ranked movies yet"
          desc="Publish movies in the catalog to populate the leaderboard."
        />
      ) : (
        <div className="space-y-8">
          {/* Top 3 Podium */}
          <section className="grid gap-5 md:grid-cols-3">
            {topThree.map((item) => (
              <PodiumCard key={item.movie.id} item={item} />
            ))}
          </section>

          {/* #4 - #20 List */}
          {rest.length > 0 && (
            <section className="space-y-2.5">
              <h2 className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
                Top {topThree.length + 1} – {items.length}
              </h2>
              <div className="space-y-2">
                {rest.map((item) => {
                  const { rank, movie, hotScore, views, favorites, unlocks } =
                    item;
                  return (
                    <Link
                      key={movie.id}
                      to={`/movie/${movie.id}`}
                      className="group flex items-center gap-3.5 rounded-2xl border border-border bg-card p-3 transition-colors hover:border-primary/40 hover:bg-card/80 sm:gap-4 sm:p-3.5"
                    >
                      <span className="w-8 shrink-0 text-center text-base font-black tabular-nums text-muted-foreground group-hover:text-primary">
                        #{rank}
                      </span>

                      <div className="h-16 w-11 shrink-0 overflow-hidden rounded-lg border border-border">
                        <SkeletonImage
                          src={
                            resolveMediaUrl(movie.posterUrl) ?? movie.posterUrl
                          }
                          alt={movie.title}
                          wrapperClassName="h-full w-full"
                        />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-sm font-bold text-foreground group-hover:text-primary transition-colors">
                            {movie.title}
                          </p>
                          {movie.accessMode === "FREE" ? (
                            <span className="rounded bg-emerald-600/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-400">
                              FREE
                            </span>
                          ) : (
                            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                              {formatVND(movie.resolvedPrice)}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          {movie.releaseYear} · {movie.genres.slice(0, 3).map(formatGenreLabel).join(", ")} ·{" "}
                          {movie.director}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground sm:hidden">
                          <span className="inline-flex items-center gap-1">
                            <Star className="h-3 w-3 fill-yellow-400 text-yellow-400" />
                            {movie.voteAverage.toFixed(1)}
                          </span>
                          <span>{views} views</span>
                          <span>{favorites} saves</span>
                        </div>
                      </div>

                      <div className="hidden items-center gap-4 text-xs text-muted-foreground sm:flex">
                        <span
                          className="inline-flex items-center gap-1"
                          title="Views"
                        >
                          <Eye className="h-3.5 w-3.5 text-blue-400" />
                          {views}
                        </span>
                        <span
                          className="inline-flex items-center gap-1"
                          title="Favorites"
                        >
                          <Heart className="h-3.5 w-3.5 text-red-400" />
                          {favorites}
                        </span>
                        <span
                          className="inline-flex items-center gap-1"
                          title="Unlocks"
                        >
                          <Unlock className="h-3.5 w-3.5 text-emerald-400" />
                          {unlocks}
                        </span>
                        <span className="inline-flex items-center gap-1 font-semibold text-foreground">
                          <Star className="h-3.5 w-3.5 fill-yellow-400 text-yellow-400" />
                          {movie.voteAverage.toFixed(1)}
                        </span>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-bold text-primary">
                          <Flame className="h-3 w-3" /> {hotScore.toFixed(0)}
                        </span>
                        <ChevronRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
                      </div>
                    </Link>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
