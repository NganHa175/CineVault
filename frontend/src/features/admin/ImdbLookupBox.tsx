import { useState } from "react";
import { Download, ExternalLink, Loader2, Search, Star } from "lucide-react";
import { toast } from "sonner";
import { getErrorMessage } from "@/services/apiClient";
import { lookupImdbApi, type ImdbLookupResult } from "@/services/adminService";

interface ImdbLookupBoxProps {
  title: string;
  releaseYear?: string;
  type?: "movie" | "series";
  disabled?: boolean;
  onRatingFetched: (result: ImdbLookupResult) => void;
  onApplyMetadata?: (result: ImdbLookupResult) => void;
}

export default function ImdbLookupBox({
  title,
  releaseYear,
  type = "movie",
  disabled = false,
  onRatingFetched,
  onApplyMetadata,
}: ImdbLookupBoxProps) {
  const [imdbQuery, setImdbQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ImdbLookupResult | null>(null);

  async function handleLookup() {
    const trimmedQuery = imdbQuery.trim();
    const isImdbIdOrUrl = /tt\d{6,10}/i.test(trimmedQuery);
    const effectiveTitle = isImdbIdOrUrl
      ? undefined
      : trimmedQuery || title.trim();
    const effectiveImdbId = isImdbIdOrUrl ? trimmedQuery : undefined;
    const parsedYear =
      !trimmedQuery && releaseYear && Number(releaseYear) >= 1888
        ? Number(releaseYear)
        : undefined;

    if (!effectiveImdbId && !effectiveTitle) {
      toast.error(
        "Enter a movie title first, or paste an IMDb ID / URL (e.g. tt1375666)",
      );
      return;
    }

    setLoading(true);
    try {
      const data = await lookupImdbApi({
        imdbId: effectiveImdbId,
        title: effectiveTitle,
        year: parsedYear,
        type,
      });
      setResult(data);
      onRatingFetched(data);
      if (data.imdbRating !== undefined) {
        toast.success(
          `IMDb rating loaded: ${data.imdbRating.toFixed(1)}/10 (${data.title})`,
        );
      } else {
        toast.info(
          `Found "${data.title}" on IMDb, but it does not have a public rating yet`,
        );
      }
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not fetch IMDb data"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-3.5">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded bg-[#f5c518] px-1.5 py-0.5 text-[11px] font-black tracking-tight text-black">
            IMDb
          </span>
          <span className="text-xs font-semibold text-foreground">
            Sync Rating &amp; Metadata via OMDb API
          </span>
        </div>
        <span className="text-[11px] text-muted-foreground">
          Leave blank to search by current title &amp; year
        </span>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          value={imdbQuery}
          disabled={disabled || loading}
          onChange={(event) => setImdbQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void handleLookup();
            }
          }}
          placeholder="Optional: IMDb ID (tt1375666), IMDb link, or English title..."
          className="flex-1 rounded-xl border border-border bg-card px-3.5 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-amber-400/60 focus:outline-none"
        />
        <button
          type="button"
          disabled={disabled || loading}
          onClick={() => void handleLookup()}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#f5c518] px-3.5 py-2 text-xs font-bold text-black transition-colors hover:bg-[#e2b616] disabled:opacity-50"
        >
          {loading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Search className="h-3.5 w-3.5" />
          )}
          {loading ? "Fetching..." : "Fetch IMDb Rating"}
        </button>
      </div>

      {result && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card/80 px-3 py-2.5 text-xs">
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-foreground">{result.title}</span>
              {result.releaseYear && (
                <span className="text-muted-foreground">
                  ({result.releaseYear})
                </span>
              )}
              {result.imdbRating !== undefined && (
                <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-1.5 py-0.5 font-bold text-amber-400">
                  <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                  {result.imdbRating.toFixed(1)}/10
                </span>
              )}
              {result.imdbVotes && (
                <span className="text-[11px] text-muted-foreground">
                  {result.imdbVotes} votes
                </span>
              )}
              {result.metascore !== undefined && (
                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-400">
                  Metascore {result.metascore}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
              {result.imdbId && <span>ID: {result.imdbId}</span>}
              {result.director && <span>Dir: {result.director}</span>}
              <a
                href={result.imdbUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-amber-400 hover:underline"
              >
                Open on IMDb <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>

          {onApplyMetadata && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => onApplyMetadata(result)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border bg-muted px-2.5 py-1.5 text-[11px] font-semibold text-foreground transition-colors hover:border-amber-400/50 hover:text-amber-400"
            >
              <Download className="h-3.5 w-3.5" /> Apply All Details
            </button>
          )}
        </div>
      )}
    </div>
  );
}
