import { Heart, Trash2 } from "lucide-react";
import { Link } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import {
  EmptyState,
  MovieGridSkeleton,
  SkeletonImage,
} from "@/components/ui/Skeleton";
import { resolveMediaUrl } from "@/lib/mediaUrl";
import { getErrorMessage } from "@/services/apiClient";
import { getFavorites, removeFavoriteApi } from "@/services/collectionService";

export default function FavoritesPage() {
  const { isAuthenticated, currentUser } = useAuth();
  const queryClient = useQueryClient();

  const { data: favorites = [], isLoading } = useQuery({
    queryKey: ["collections", "favorites", currentUser?.id],
    queryFn: getFavorites,
    enabled: isAuthenticated,
  });

  const removeMutation = useMutation({
    mutationFn: removeFavoriteApi,
    onSuccess: () => {
      toast.success("Removed from favorites");
      void queryClient.invalidateQueries({
        queryKey: ["collections", "favorites"],
      });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  if (!isAuthenticated) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center">
        <h1 className="text-2xl font-bold text-foreground mb-4">
          Sign in to view your Favorites
        </h1>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 md:px-8 py-8">
      <h1 className="text-2xl md:text-3xl font-bold text-foreground mb-8 flex items-center gap-2">
        <Heart className="w-6 h-6 text-red-400 fill-red-400" /> My Favorites
      </h1>

      {isLoading ? (
        <MovieGridSkeleton
          count={6}
          columnsClass="grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6"
        />
      ) : favorites.length === 0 ? (
        <EmptyState
          icon={Heart}
          title="No favorites yet"
          desc="Browse movies and series and save what you love."
          action={
            <Link to="/movies" className="text-primary hover:underline text-sm">
              Explore Movies
            </Link>
          }
        />
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6 gap-4">
          {favorites.map((fav) => {
            const href =
              fav.contentType === "MOVIE"
                ? `/movie/${fav.contentId}`
                : `/series/${fav.contentId}`;
            return (
              <div key={fav.id} className="relative group">
                <Link to={href}>
                  <div className="relative aspect-[2/3] rounded-xl overflow-hidden border border-border">
                    {fav.posterUrl ? (
                      <SkeletonImage
                        src={resolveMediaUrl(fav.posterUrl) ?? fav.posterUrl}
                        alt={fav.title}
                        wrapperClassName="w-full h-full"
                        imgClassName="transition-transform duration-500 group-hover:scale-110"
                      />
                    ) : (
                      <div className="w-full h-full bg-muted flex items-center justify-center">
                        <Heart className="w-8 h-8 text-muted-foreground" />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-all duration-300" />
                  </div>
                  <p className="text-foreground text-sm font-medium mt-2 truncate px-0.5">
                    {fav.title}
                  </p>
                  <p className="text-muted-foreground text-xs px-0.5">
                    {fav.contentType === "MOVIE" ? "Movie" : "Series"}
                  </p>
                </Link>
                <button
                  type="button"
                  onClick={() => removeMutation.mutate(fav.id)}
                  className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/70 border border-white/20 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-900/80"
                >
                  <Trash2 className="w-3.5 h-3.5 text-white" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
