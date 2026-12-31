import { useCallback, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { ArrowLeft, ListVideo, SkipForward } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import Button from "@/components/ui/Button";
import { WatchPageSkeleton } from "@/components/ui/Skeleton";
import UnlockModal from "@/features/movies/UnlockModal";
import WatchContentDetails from "@/features/watch/WatchContentDetails";
import WatchPlayerStage from "@/features/watch/WatchPlayerStage";
import WatchQueueSidebar from "@/features/watch/WatchQueueSidebar";
import { useWatchPlayer } from "@/features/watch/useWatchPlayer";
import {
  WATCH_DETAIL_STALE_MS,
  type ResolvedContent,
  type WatchLocationState,
} from "@/features/watch/watchTypes";
import { useAuth } from "@/hooks/useAuth";
import { formatGenreLabel } from "@/lib/format";
import { getErrorMessage } from "@/services/apiClient";
import {
  getFavorites,
  getWatchHistory,
  toggleFavoriteApi,
} from "@/services/collectionService";
import { getEpisodeWatchDetail, getMovieById } from "@/services/movieService";
import {
  getSimilarMovies,
  type SimilarMovieItem,
} from "@/services/recommendationService";
import type { Episode } from "@/types";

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
  const [unlockOpen, setUnlockOpen] = useState(false);

  const access = getAccess(content.item.id);
  const watchable =
    isAuthenticated &&
    canWatch({
      accessMode: content.accessMode,
      publicationStatus: content.item.publicationStatus,
      contentId: content.item.id,
    });
  const requiresSignIn = !isAuthenticated;

  const { playerRef, videoRef, ...player } = useWatchPlayer({
    content,
    initialProgress,
    autoStart,
    isAuthenticated,
    watchable,
    refreshPlaybackUrl,
  });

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

  const activeEpisode =
    content.contentType === "EPISODE" ? (content.item as Episode) : undefined;
  const backLabel = content.series?.title ?? content.title;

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
                <span className="font-semibold text-primary">{backLabel}</span>
                {backLabel.endsWith("s") ? "'" : "'s"} details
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
            <WatchPlayerStage
              content={content}
              playerRef={playerRef}
              videoRef={videoRef}
              player={player}
              watchable={watchable}
              requiresSignIn={requiresSignIn}
              isAuthenticated={isAuthenticated}
              onUnlock={handleUnlock}
            />

            <WatchQueueSidebar
              content={content}
              queue={queue}
              similarityByMovieId={similarityByMovieId}
              activeEpisodeId={activeEpisode?.id}
              isPlaying={player.isPlaying}
              autoplay={player.autoplay}
              onToggleAutoplay={() => player.setAutoplay((enabled) => !enabled)}
              canWatch={canWatch}
            />
          </div>
        </div>
      </div>

      <WatchContentDetails
        content={content}
        quality={player.quality}
        subtitle={player.subtitle}
        hasRealVideo={player.hasRealVideo}
        hasPremium={hasPremium}
        accessExpiresAt={access?.expiresAt}
        favorited={favorited}
        favoritePending={favoriteMutation.isPending}
        hasCurrentUser={Boolean(currentUser)}
        onToggleFavorite={() => favoriteMutation.mutate()}
        onShare={() => void handleShare()}
      />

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
        eyebrow: `${movie.releaseYear} · ${movie.genres.map(formatGenreLabel).join(" · ")}`,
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
