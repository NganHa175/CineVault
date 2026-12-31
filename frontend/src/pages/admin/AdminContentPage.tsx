import { useState, useMemo } from "react";
import {
  Edit,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Film,
  Tv,
  Upload,
} from "lucide-react";
import { Link } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { PublicationStatus, AccessMode } from "@/types";
import { toast } from "sonner";
import { Select } from "@/components/ui/Select";
import { SearchInput } from "@/components/ui/SearchInput";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Skeleton, TableRowsSkeleton } from "@/components/ui/Skeleton";
import { formatGenreLabel } from "@/lib/format";
import { getErrorMessage } from "@/services/apiClient";
import {
  getContentOverview,
  updateMovieApi,
  updateSeriesApi,
} from "@/services/adminService";

type ContentItem = {
  id: string;
  title: string;
  type: "MOVIE" | "SERIES";
  genres: string[];
  releaseYear: number;
  publicationStatus: PublicationStatus;
  accessMode: AccessMode;
  resolvedPrice: number;
  popularity: number;
  editHref: string;
};

export default function AdminContentPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"ALL" | "MOVIE" | "SERIES">(
    "ALL",
  );
  const [pubFilter, setPubFilter] = useState<"ALL" | "PUBLISHED" | "HIDDEN">(
    "ALL",
  );
  const [accessFilter, setAccessFilter] = useState<"ALL" | "FREE" | "LOCKED">(
    "ALL",
  );

  const { data, isLoading } = useQuery({
    queryKey: ["admin", "content"],
    queryFn: getContentOverview,
  });

  const invalidateCatalog = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin", "content"] });
    void queryClient.invalidateQueries({ queryKey: ["movies"] });
    void queryClient.invalidateQueries({ queryKey: ["series"] });
  };

  const movieToggleMutation = useMutation({
    mutationFn: ({
      id,
      patch,
    }: {
      id: string;
      patch: { publicationStatus?: PublicationStatus; accessMode?: AccessMode };
    }) => updateMovieApi(id, patch),
    onSuccess: () => {
      toast.success("Movie updated");
      invalidateCatalog();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const seriesToggleMutation = useMutation({
    mutationFn: ({
      id,
      patch,
    }: {
      id: string;
      patch: {
        publicationStatus?: PublicationStatus;
        defaultAccessMode?: AccessMode;
      };
    }) => updateSeriesApi(id, patch),
    onSuccess: () => {
      toast.success("Series updated");
      invalidateCatalog();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const filtered = useMemo(() => {
    const movies = data?.movies ?? [];
    const series = data?.series ?? [];

    const allItems: ContentItem[] = [
      ...movies.map((m) => ({
        id: m.id,
        title: m.title,
        type: "MOVIE" as const,
        genres: m.genres,
        releaseYear: m.releaseYear,
        publicationStatus: m.publicationStatus,
        accessMode: m.accessMode,
        resolvedPrice: m.resolvedPrice,
        popularity: m.popularity,
        editHref: `/admin/movies/${m.id}`,
      })),
      ...series.map((s) => ({
        id: s.id,
        title: s.title,
        type: "SERIES" as const,
        genres: s.genres,
        releaseYear: s.releaseYear,
        publicationStatus: s.publicationStatus,
        accessMode: s.defaultAccessMode,
        resolvedPrice: 0,
        popularity: s.popularity,
        editHref: s.seasons[0]
          ? `/admin/series/${s.id}/seasons/${s.seasons[0].id}`
          : `/admin/content`,
      })),
    ];

    return allItems
      .filter((item) => {
        if (search && !item.title.toLowerCase().includes(search.toLowerCase())) {
          return false;
        }
        if (typeFilter !== "ALL" && item.type !== typeFilter) return false;
        if (pubFilter !== "ALL" && item.publicationStatus !== pubFilter) {
          return false;
        }
        if (accessFilter !== "ALL" && item.accessMode !== accessFilter) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.popularity - a.popularity);
  }, [data, search, typeFilter, pubFilter, accessFilter]);

  function togglePub(item: ContentItem) {
    const next: PublicationStatus =
      item.publicationStatus === "PUBLISHED" ? "HIDDEN" : "PUBLISHED";
    if (item.type === "MOVIE") {
      movieToggleMutation.mutate({
        id: item.id,
        patch: { publicationStatus: next },
      });
    } else {
      seriesToggleMutation.mutate({
        id: item.id,
        patch: { publicationStatus: next },
      });
    }
  }

  function toggleAccess(item: ContentItem) {
    const next: AccessMode = item.accessMode === "FREE" ? "LOCKED" : "FREE";
    if (item.type === "MOVIE") {
      movieToggleMutation.mutate({
        id: item.id,
        patch: { accessMode: next },
      });
    } else {
      seriesToggleMutation.mutate({
        id: item.id,
        patch: { defaultAccessMode: next },
      });
    }
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
        <h1 className="text-2xl font-bold text-foreground">
          Content Management
        </h1>
        <div className="flex items-center gap-2">
          <Link
            to="/admin/upload"
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-white text-sm font-semibold hover:bg-red-700 transition-colors"
          >
            <Upload className="w-4 h-4" /> Upload Movie
          </Link>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3 mb-6">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search title..."
          className="w-56"
        />
        {[
          {
            label: "Type",
            value: typeFilter,
            set: setTypeFilter,
            options: ["ALL", "MOVIE", "SERIES"],
          },
          {
            label: "Status",
            value: pubFilter,
            set: setPubFilter,
            options: ["ALL", "PUBLISHED", "HIDDEN"],
          },
          {
            label: "Access",
            value: accessFilter,
            set: setAccessFilter,
            options: ["ALL", "FREE", "LOCKED"],
          },
        ].map(({ label, value, set, options }) => (
          <Select
            key={label}
            value={value}
            onChange={(v) => (set as (v: string) => void)(v)}
            options={options.map((o) => ({
              value: o,
              label: o === "ALL" ? `All ${label}s` : o,
            }))}
          />
        ))}
        <span className="ml-auto text-sm text-muted-foreground self-center">
          {isLoading ? (
            <Skeleton className="h-4 w-16 inline-block align-middle rounded-md" />
          ) : (
            `${filtered.length} items`
          )}
        </span>
      </div>

      <div className="rounded-2xl border border-border bg-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[700px]">
            <thead>
              <tr className="border-b border-border">
                {[
                  "Title",
                  "Type",
                  "Genres",
                  "Year",
                  "Status",
                  "Access",
                  "Price",
                  "Actions",
                ].map((h) => (
                  <th
                    key={h}
                    className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground whitespace-nowrap"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <TableRowsSkeleton rows={6} columns={8} />
              ) : (
                filtered.map((item) => (
                <tr
                  key={`${item.type}-${item.id}`}
                  className="border-b border-border/50 hover:bg-muted/20"
                >
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      {item.type === "MOVIE" ? (
                        <Film className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                      ) : (
                        <Tv className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
                      )}
                      <span className="text-foreground font-medium truncate max-w-[180px]">
                        {item.title}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {item.type}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground text-xs">
                    {item.genres.slice(0, 2).map(formatGenreLabel).join(", ")}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {item.releaseYear}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge
                      variant={
                        item.publicationStatus === "PUBLISHED"
                          ? "success"
                          : "warning"
                      }
                    >
                      {item.publicationStatus}
                    </StatusBadge>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge
                      variant={item.accessMode === "FREE" ? "info" : "muted"}
                    >
                      {item.accessMode}
                    </StatusBadge>
                  </td>
                  <td className="px-4 py-3 text-foreground text-xs">
                    {item.accessMode === "LOCKED" && item.resolvedPrice > 0
                      ? `${item.resolvedPrice.toLocaleString("vi-VN")} VND`
                      : "—"}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1.5">
                      <Link
                        to={item.editHref}
                        className="w-7 h-7 rounded-lg bg-muted flex items-center justify-center hover:bg-muted/70 transition-colors"
                        title="Edit"
                      >
                        <Edit className="w-3.5 h-3.5 text-foreground" />
                      </Link>
                      <button
                        type="button"
                        onClick={() => togglePub(item)}
                        className="w-7 h-7 rounded-lg bg-muted flex items-center justify-center hover:bg-muted/70 transition-colors"
                        title={
                          item.publicationStatus === "PUBLISHED"
                            ? "Hide"
                            : "Publish"
                        }
                      >
                        {item.publicationStatus === "PUBLISHED" ? (
                          <EyeOff className="w-3.5 h-3.5 text-foreground" />
                        ) : (
                          <Eye className="w-3.5 h-3.5 text-foreground" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleAccess(item)}
                        className="w-7 h-7 rounded-lg bg-muted flex items-center justify-center hover:bg-muted/70 transition-colors"
                        title={
                          item.accessMode === "LOCKED" ? "Make Free" : "Lock"
                        }
                      >
                        {item.accessMode === "LOCKED" ? (
                          <Unlock className="w-3.5 h-3.5 text-foreground" />
                        ) : (
                          <Lock className="w-3.5 h-3.5 text-foreground" />
                        )}
                      </button>
                    </div>
                  </td>
                </tr>
              ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
