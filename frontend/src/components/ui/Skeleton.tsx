import { useEffect, useRef, useState, type ImgHTMLAttributes, type ReactNode } from "react";
import { Film } from "lucide-react";
import { cn } from "@/lib/utils";

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("skeleton-shimmer rounded-lg", className)}
    />
  );
}

interface SkeletonImageProps
  extends Omit<ImgHTMLAttributes<HTMLImageElement>, "className"> {
  wrapperClassName?: string;
  imgClassName?: string;
  fallbackIcon?: ReactNode;
}

/**
 * Image with built-in shimmer skeleton placeholder while loading and smooth fade-in.
 * Automatically stays visible if already cached by the browser.
 */
export function SkeletonImage({
  src,
  alt = "",
  wrapperClassName,
  imgClassName,
  fallbackIcon,
  loading = "lazy",
  decoding = "async",
  onLoad,
  onError,
  ...rest
}: SkeletonImageProps) {
  const imgRef = useRef<HTMLImageElement>(null);
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [errorSrc, setErrorSrc] = useState<string | null>(null);

  const isLoaded = Boolean(src) && loadedSrc === src;
  const hasError = !src || errorSrc === src;

  useEffect(() => {
    const el = imgRef.current;
    if (!src || !el || !el.complete || el.naturalWidth === 0) return;
    const frame = window.requestAnimationFrame(() => setLoadedSrc(src));
    return () => window.cancelAnimationFrame(frame);
  }, [src]);

  return (
    <div className={cn("relative overflow-hidden bg-muted", wrapperClassName)}>
      {!isLoaded && !hasError && (
        <div aria-hidden="true" className="skeleton-shimmer absolute inset-0" />
      )}
      {hasError ? (
        <div className="flex h-full w-full items-center justify-center bg-muted text-muted-foreground">
          {fallbackIcon ?? <Film className="h-7 w-7 opacity-40" />}
        </div>
      ) : (
        <img
          ref={imgRef}
          src={src}
          alt={alt}
          loading={loading}
          decoding={decoding}
          onLoad={(e) => {
            if (src) setLoadedSrc(src);
            onLoad?.(e);
          }}
          onError={(e) => {
            if (src) setErrorSrc(src);
            onError?.(e);
          }}
          className={cn(
            "h-full w-full object-cover transition-opacity duration-300",
            isLoaded ? "opacity-100" : "opacity-0",
            imgClassName,
          )}
          {...rest}
        />
      )}
    </div>
  );
}

export function MovieCardSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn("flex-shrink-0 w-36 md:w-44", className)}>
      <Skeleton className="aspect-[2/3] w-full rounded-xl mb-2" />
      <Skeleton className="h-3.5 w-4/5 mb-1.5 rounded-md" />
      <Skeleton className="h-3 w-1/2 rounded-md" />
    </div>
  );
}

export function MovieGridSkeleton({
  count = 10,
  columnsClass = "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5",
}: {
  count?: number;
  columnsClass?: string;
}) {
  return (
    <div
      role="status"
      aria-label="Loading content"
      className={cn("grid gap-4", columnsClass)}
    >
      {Array.from({ length: count }).map((_, i) => (
        <MovieCardSkeleton key={i} className="w-full" />
      ))}
    </div>
  );
}

export function HorizontalRowSkeleton({
  count = 6,
  titleWidth = "w-48",
}: {
  count?: number;
  titleWidth?: string;
}) {
  return (
    <section role="status" aria-label="Loading section" className="py-8">
      <div className="mb-4 space-y-2">
        <Skeleton className={cn("h-6 rounded-md", titleWidth)} />
        <Skeleton className="h-3.5 w-64 rounded-md" />
      </div>
      <div className="flex gap-4 overflow-hidden">
        {Array.from({ length: count }).map((_, i) => (
          <MovieCardSkeleton
            key={i}
            className="w-[140px] sm:w-[160px] md:w-[180px]"
          />
        ))}
      </div>
    </section>
  );
}

export function DetailPageSkeleton({
  withEpisodes = false,
}: {
  withEpisodes?: boolean;
}) {
  return (
    <div role="status" aria-label="Loading details">
      {/* Backdrop hero */}
      <div className="relative w-full h-[380px] md:h-[480px] overflow-hidden bg-muted/40">
        <Skeleton className="h-full w-full rounded-none" />
        <div className="absolute inset-0 bg-gradient-to-t from-background via-background/60 to-transparent" />
      </div>

      <div className="max-w-7xl mx-auto px-4 md:px-8 -mt-20 pb-16 relative z-10">
        <div className="flex flex-col md:flex-row gap-8">
          {/* Poster */}
          <div className="flex-shrink-0">
            <Skeleton className="w-40 md:w-52 aspect-[2/3] rounded-2xl border border-border shadow-2xl" />
          </div>

          {/* Info column */}
          <div className="flex-1 min-w-0 space-y-4 pt-2">
            <div className="flex flex-wrap gap-2">
              <Skeleton className="h-6 w-16 rounded-full" />
              <Skeleton className="h-6 w-20 rounded-full" />
              <Skeleton className="h-6 w-16 rounded-full" />
            </div>
            <Skeleton className="h-10 w-3/4 max-w-md rounded-xl" />
            <div className="flex flex-wrap gap-4">
              <Skeleton className="h-4 w-16 rounded-md" />
              <Skeleton className="h-4 w-14 rounded-md" />
              <Skeleton className="h-4 w-24 rounded-md" />
              <Skeleton className="h-4 w-28 rounded-md" />
            </div>
            <div className="space-y-2 max-w-2xl pt-2">
              <Skeleton className="h-4 w-full rounded-md" />
              <Skeleton className="h-4 w-11/12 rounded-md" />
              <Skeleton className="h-4 w-4/5 rounded-md" />
            </div>
            <div className="flex flex-wrap gap-3 pt-3">
              <Skeleton className="h-12 w-40 rounded-xl" />
              <Skeleton className="h-12 w-36 rounded-xl" />
              <Skeleton className="h-12 w-12 rounded-xl" />
            </div>
          </div>
        </div>

        {/* Lower section: Episodes or Cast/Similar */}
        <div className="mt-12 space-y-4">
          <Skeleton className="h-6 w-40 rounded-md" />
          {withEpisodes ? (
            <div className="space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="flex gap-4 p-4 rounded-2xl border border-border bg-card"
                >
                  <Skeleton className="w-32 sm:w-40 aspect-video rounded-xl flex-shrink-0" />
                  <div className="flex-1 space-y-2 py-1">
                    <Skeleton className="h-4 w-48 rounded-md" />
                    <Skeleton className="h-3.5 w-full max-w-xl rounded-md" />
                    <Skeleton className="h-3.5 w-2/3 max-w-md rounded-md" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4">
              {Array.from({ length: 5 }).map((_, i) => (
                <MovieCardSkeleton key={i} className="w-full" />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function WatchPageSkeleton() {
  return (
    <div role="status" aria-label="Loading player">
      <div className="bg-[#0a0a0a] text-white">
        <div className="mx-auto max-w-[1500px] px-3 py-4 sm:px-5 md:py-6 lg:px-8">
          <div className="mb-4 flex items-center justify-between">
            <Skeleton className="h-8 w-36 rounded-full bg-white/10" />
            <Skeleton className="h-7 w-40 rounded-full bg-white/10" />
          </div>
          <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
            <Skeleton className="aspect-video w-full rounded-2xl border border-white/10 bg-white/10" />
            <div className="flex flex-col rounded-2xl border border-white/10 bg-white/[0.035] p-4 space-y-3">
              <div className="space-y-1.5 border-b border-white/10 pb-3">
                <Skeleton className="h-4 w-32 rounded-md bg-white/10" />
                <Skeleton className="h-3 w-20 rounded-md bg-white/10" />
              </div>
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="flex gap-3">
                  <Skeleton className="w-28 aspect-video rounded-lg flex-shrink-0 bg-white/10" />
                  <div className="flex-1 space-y-2 py-1">
                    <Skeleton className="h-3 w-16 rounded-md bg-white/10" />
                    <Skeleton className="h-4 w-full rounded-md bg-white/10" />
                    <Skeleton className="h-3 w-20 rounded-md bg-white/10" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-[1500px] px-4 py-8 md:px-8 md:py-10">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="space-y-4">
            <div className="flex gap-2">
              <Skeleton className="h-7 w-32 rounded-full" />
              <Skeleton className="h-7 w-20 rounded-full" />
              <Skeleton className="h-7 w-14 rounded-full" />
            </div>
            <Skeleton className="h-9 w-2/3 max-w-lg rounded-xl" />
            <div className="space-y-2 max-w-3xl pt-2">
              <Skeleton className="h-4 w-full rounded-md" />
              <Skeleton className="h-4 w-5/6 rounded-md" />
              <Skeleton className="h-4 w-2/3 rounded-md" />
            </div>
          </div>
          <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
            <Skeleton className="h-4 w-32 rounded-md" />
            <Skeleton className="h-4 w-full rounded-md" />
            <Skeleton className="h-4 w-full rounded-md" />
            <Skeleton className="h-4 w-full rounded-md" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function HistoryListSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div role="status" aria-label="Loading watch history" className="space-y-3">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="flex gap-4 p-4 rounded-2xl border border-border bg-card"
        >
          <Skeleton className="w-28 aspect-video rounded-xl flex-shrink-0" />
          <div className="flex-1 min-w-0 space-y-2.5">
            <Skeleton className="h-4 w-48 max-w-full rounded-md" />
            <div className="flex gap-3">
              <Skeleton className="h-3 w-20 rounded-md" />
              <Skeleton className="h-3 w-24 rounded-md" />
              <Skeleton className="h-3 w-20 rounded-md" />
            </div>
            <Skeleton className="h-7 w-24 rounded-lg" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function TransactionListSkeleton({ count = 5 }: { count?: number }) {
  return (
    <div role="status" aria-label="Loading transactions" className="space-y-2">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="flex items-center gap-4 p-4 rounded-2xl border border-border bg-card"
        >
          <Skeleton className="w-10 h-10 rounded-xl flex-shrink-0" />
          <div className="flex-1 min-w-0 space-y-2">
            <Skeleton className="h-4 w-36 rounded-md" />
            <Skeleton className="h-3 w-48 max-w-full rounded-md" />
          </div>
          <div className="text-right space-y-2 flex-shrink-0">
            <Skeleton className="h-4 w-24 rounded-md ml-auto" />
            <Skeleton className="h-3 w-16 rounded-md ml-auto" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function AdminDashboardSkeleton() {
  return (
    <div role="status" aria-label="Loading dashboard">
      <Skeleton className="h-8 w-40 rounded-lg mb-6" />

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        {Array.from({ length: 6 }).map((_, i) => (
          <div
            key={i}
            className="p-5 rounded-2xl border border-border bg-card space-y-3"
          >
            <Skeleton className="w-10 h-10 rounded-xl" />
            <Skeleton className="h-3 w-24 rounded-md" />
            <Skeleton className="h-7 w-28 rounded-md" />
          </div>
        ))}
      </div>

      <div className="grid md:grid-cols-2 gap-6 mb-8">
        {Array.from({ length: 2 }).map((_, i) => (
          <div
            key={i}
            className="p-6 rounded-2xl border border-border bg-card space-y-4"
          >
            <Skeleton className="h-5 w-44 rounded-md" />
            <Skeleton className="h-[200px] w-full rounded-xl" />
          </div>
        ))}
      </div>

      <div className="p-6 rounded-2xl border border-border bg-card space-y-3">
        <Skeleton className="h-5 w-44 rounded-md mb-4" />
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-11 w-full rounded-xl" />
        ))}
      </div>
    </div>
  );
}

export function TableRowsSkeleton({
  rows = 6,
  columns = 7,
}: {
  rows?: number;
  columns?: number;
}) {
  return (
    <>
      {Array.from({ length: rows }).map((_, rowIdx) => (
        <tr key={rowIdx} className="border-b border-border/50">
          {Array.from({ length: columns }).map((__, colIdx) => (
            <td key={colIdx} className="px-4 py-3.5">
              <Skeleton
                className={cn(
                  "h-4 rounded-md",
                  colIdx === 0
                    ? "w-36"
                    : colIdx === columns - 1
                      ? "w-16"
                      : "w-20",
                )}
              />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

export function AdminPricingSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading pricing settings"
      className="grid sm:grid-cols-2 gap-4 mb-8"
    >
      {Array.from({ length: 2 }).map((_, i) => (
        <div
          key={i}
          className="rounded-2xl border border-border bg-card p-6 space-y-4"
        >
          <div className="flex items-start justify-between">
            <div className="space-y-2">
              <Skeleton className="h-5 w-36 rounded-md" />
              <Skeleton className="h-3.5 w-16 rounded-md" />
            </div>
            <div className="flex gap-2">
              <Skeleton className="w-8 h-8 rounded-lg" />
              <Skeleton className="w-8 h-8 rounded-lg" />
            </div>
          </div>
          <Skeleton className="h-9 w-40 rounded-lg" />
        </div>
      ))}
    </div>
  );
}

export function AdminEditorSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading editor"
      className="mx-auto max-w-6xl space-y-6"
    >
      <Skeleton className="h-4 w-32 rounded-md" />
      <div className="flex items-start gap-4">
        <Skeleton className="w-20 aspect-[2/3] rounded-xl flex-shrink-0" />
        <div className="flex-1 space-y-2.5 pt-1">
          <Skeleton className="h-3.5 w-24 rounded-md" />
          <Skeleton className="h-7 w-64 max-w-full rounded-lg" />
          <Skeleton className="h-4 w-48 rounded-md" />
        </div>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <div className="rounded-2xl border border-border bg-card p-6 space-y-4">
            <Skeleton className="h-5 w-44 rounded-md" />
            <Skeleton className="h-36 w-full rounded-xl" />
            <div className="grid gap-4 sm:grid-cols-2">
              <Skeleton className="h-52 w-full rounded-xl" />
              <Skeleton className="h-52 w-full rounded-xl" />
            </div>
          </div>
          <div className="rounded-2xl border border-border bg-card p-6 space-y-4">
            <Skeleton className="h-5 w-36 rounded-md" />
            <div className="grid gap-4 sm:grid-cols-2">
              <Skeleton className="h-10 w-full rounded-xl" />
              <Skeleton className="h-10 w-full rounded-xl" />
              <Skeleton className="h-28 w-full rounded-xl sm:col-span-2" />
            </div>
          </div>
        </div>

        <div className="space-y-6">
          <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
            <Skeleton className="h-4 w-28 rounded-md" />
            <Skeleton className="h-10 w-full rounded-xl" />
            <Skeleton className="h-14 w-full rounded-xl" />
          </div>
          <div className="rounded-2xl border border-border bg-card p-5 space-y-3">
            <Skeleton className="h-4 w-32 rounded-md" />
            <Skeleton className="h-10 w-full rounded-xl" />
            <Skeleton className="h-24 w-full rounded-xl" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function AuthPageSkeleton() {
  return (
    <div
      role="status"
      aria-label="Checking session"
      className="mx-auto max-w-5xl px-4 md:px-8 py-10 space-y-6"
    >
      <Skeleton className="h-8 w-48 rounded-xl" />
      <div className="rounded-2xl border border-border bg-card p-6 space-y-4">
        <Skeleton className="h-5 w-40 rounded-md" />
        <Skeleton className="h-12 w-full rounded-xl" />
        <Skeleton className="h-12 w-full rounded-xl" />
        <Skeleton className="h-12 w-2/3 rounded-xl" />
      </div>
    </div>
  );
}

export function AdminShellSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading admin panel"
      className="flex min-h-screen bg-background"
    >
      <aside className="hidden md:flex w-60 flex-col border-r border-border bg-card p-4 space-y-3">
        <Skeleton className="h-9 w-36 rounded-xl mb-4" />
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-9 w-full rounded-xl" />
        ))}
      </aside>
      <main className="flex-1 p-6 md:p-8">
        <AdminDashboardSkeleton />
      </main>
    </div>
  );
}

export function EmptyState({
  title,
  desc,
  icon: Icon,
  action,
}: {
  title: string;
  desc?: string;
  icon?: React.ComponentType<{ className?: string }>;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center gap-4">
      {Icon && <Icon className="w-12 h-12 text-muted-foreground" />}
      <h3 className="text-lg font-semibold text-foreground">{title}</h3>
      {desc && <p className="text-muted-foreground text-sm max-w-sm">{desc}</p>}
      {action}
    </div>
  );
}
