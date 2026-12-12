import { useRef, useState } from "react";
import { useParams, useNavigate } from "react-router";
import { ChevronLeft, Save, Lock, Unlock, Eye, EyeOff, Upload } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Button from "@/components/ui/Button";
import type {
  Movie,
  PricePreset,
  PublicationStatus,
  AccessMode,
  PriceSource,
} from "@/types";
import { toast } from "sonner";
import { uploadVideoInChunks } from "@/lib/chunkedUpload";
import { getErrorMessage } from "@/services/apiClient";
import {
  getContentOverview,
  getPricingSettings,
  updateMovieApi,
} from "@/services/adminService";

function MovieEditorForm({
  movie,
  presets,
}: {
  movie: Movie;
  presets: PricePreset[];
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const videoInputRef = useRef<HTMLInputElement>(null);
  const [videoUploading, setVideoUploading] = useState(false);
  const [videoUploadPct, setVideoUploadPct] = useState(0);

  const [form, setForm] = useState({
    publicationStatus: movie.publicationStatus as PublicationStatus,
    playbackUrl: movie.playbackUrl ?? "",
    trailerUrl: movie.trailerYoutubeId
      ? `https://youtube.com/watch?v=${movie.trailerYoutubeId}`
      : "",
    accessMode: movie.accessMode as AccessMode,
    priceSource: movie.priceSource as PriceSource,
    customPrice: String(movie.customPrice ?? ""),
    unlockDurationHours: String(movie.unlockDurationHours || 48),
  });

  const activePresets = presets.filter((p) => p.isActive);

  function resolvedPrice() {
    if (form.priceSource === "PRESET_1") return activePresets[0]?.amount ?? 0;
    if (form.priceSource === "PRESET_2") return activePresets[1]?.amount ?? 0;
    return Number(form.customPrice) || 0;
  }

  const saveMutation = useMutation({
    mutationFn: () =>
      updateMovieApi(movie.id, {
        publicationStatus: form.publicationStatus,
        playbackUrl: form.playbackUrl,
        trailerUrl: form.trailerUrl,
        accessMode: form.accessMode,
        priceSource: form.priceSource,
        customPrice:
          form.priceSource === "CUSTOM"
            ? Number(form.customPrice) || 0
            : undefined,
        unlockDurationHours: Number(form.unlockDurationHours) || 48,
      }),
    onSuccess: () => {
      toast.success("Movie settings saved");
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
      void queryClient.invalidateQueries({ queryKey: ["movies"] });
      navigate("/admin/content");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  function handleSave() {
    if (form.accessMode === "LOCKED" && resolvedPrice() <= 0) {
      toast.error("Set a valid price for locked content");
      return;
    }
    saveMutation.mutate();
  }

  async function handleVideoFileSelected(file: File | null) {
    if (!file) return;
    setVideoUploading(true);
    setVideoUploadPct(1);
    try {
      const { playbackUrl } = await uploadVideoInChunks(file, {
        onProgress: (info) => setVideoUploadPct(info.percent),
      });
      const updated = await updateMovieApi(movie.id, { playbackUrl });
      setForm((f) => ({ ...f, playbackUrl: updated.playbackUrl ?? playbackUrl }));
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
      void queryClient.invalidateQueries({ queryKey: ["movies"] });
      toast.success("Video uploaded (100% lossless) and attached to movie!");
    } catch (err) {
      toast.error(
        `${getErrorMessage(err, "Video upload interrupted")} — re-select the same file to resume`,
      );
    } finally {
      setVideoUploading(false);
      setVideoUploadPct(0);
    }
  }

  return (
    <div className="max-w-2xl">
      <button
        type="button"
        onClick={() => navigate("/admin/content")}
        className="flex items-center gap-1.5 text-muted-foreground hover:text-foreground text-sm mb-6 transition-colors"
      >
        <ChevronLeft className="w-4 h-4" /> Back to Content
      </button>

      <div className="flex items-start gap-4 mb-8">
        <img
          src={movie.posterUrl}
          alt={movie.title}
          className="w-20 rounded-xl object-cover aspect-[2/3] border border-border flex-shrink-0"
        />
        <div>
          <h1 className="text-2xl font-bold text-foreground">{movie.title}</h1>
          <p className="text-muted-foreground text-sm">
            {movie.releaseYear} · {movie.director}
          </p>
          <p className="text-muted-foreground text-xs mt-1 line-clamp-2">
            {movie.overview}
          </p>
        </div>
      </div>

      <div className="space-y-6">
        {/* Publication */}
        <div className="p-5 rounded-2xl border border-border bg-card">
          <h2 className="text-sm font-bold text-foreground mb-3">
            Publication
          </h2>
          <div className="flex gap-2">
            {(["PUBLISHED", "HIDDEN"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setForm((f) => ({ ...f, publicationStatus: s }))}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
                  form.publicationStatus === s
                    ? "bg-primary text-white"
                    : "bg-muted text-muted-foreground hover:text-foreground"
                }`}
              >
                {s === "PUBLISHED" ? (
                  <Eye className="w-4 h-4" />
                ) : (
                  <EyeOff className="w-4 h-4" />
                )}
                {s}
              </button>
            ))}
          </div>
        </div>

        {/* Playback */}
        <div className="p-5 rounded-2xl border border-border bg-card">
          <h2 className="text-sm font-bold text-foreground mb-3">
            Playback & Trailer
          </h2>
          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs text-muted-foreground">
                  Playback URL
                </label>
                <button
                  type="button"
                  disabled={videoUploading}
                  onClick={() => videoInputRef.current?.click()}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {videoUploading
                    ? `Uploading ${videoUploadPct}%...`
                    : "Upload Video File"}
                </button>
                <input
                  ref={videoInputRef}
                  type="file"
                  accept="video/mp4,video/webm,video/x-matroska,video/quicktime"
                  className="hidden"
                  onChange={(e) => {
                    void handleVideoFileSelected(e.target.files?.[0] ?? null);
                    e.target.value = "";
                  }}
                />
              </div>
              <input
                value={form.playbackUrl}
                onChange={(e) =>
                  setForm((f) => ({ ...f, playbackUrl: e.target.value }))
                }
                placeholder="https://... or upload a video file above"
                className="w-full px-4 py-2.5 rounded-xl bg-muted border border-border text-foreground focus:outline-none focus:border-primary/50 text-sm"
              />
            </div>
            <div>
              <label className="text-xs text-muted-foreground block mb-1.5">
                Trailer YouTube URL
              </label>
              <input
                value={form.trailerUrl}
                onChange={(e) =>
                  setForm((f) => ({ ...f, trailerUrl: e.target.value }))
                }
                placeholder="https://youtube.com/watch?v=..."
                className="w-full px-4 py-2.5 rounded-xl bg-muted border border-border text-foreground focus:outline-none focus:border-primary/50 text-sm"
              />
            </div>
          </div>
        </div>

        {/* Access */}
        <div className="p-5 rounded-2xl border border-border bg-card">
          <h2 className="text-sm font-bold text-foreground mb-3">
            Access Settings
          </h2>
          <div className="flex gap-2 mb-4">
            {(["FREE", "LOCKED"] as const).map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => setForm((f) => ({ ...f, accessMode: a }))}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
                  form.accessMode === a
                    ? "bg-primary text-white"
                    : "bg-muted text-muted-foreground hover:text-foreground"
                }`}
              >
                {a === "FREE" ? (
                  <Unlock className="w-4 h-4" />
                ) : (
                  <Lock className="w-4 h-4" />
                )}
                {a}
              </button>
            ))}
          </div>

          {form.accessMode === "LOCKED" && (
            <div className="space-y-3 pt-3 border-t border-border">
              <div>
                <label className="text-xs text-muted-foreground block mb-1.5">
                  Price Source
                </label>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      {
                        label: activePresets[0]
                          ? `${activePresets[0].name} (${activePresets[0].amount.toLocaleString("vi-VN")} VND)`
                          : "Default Price 1",
                        value: "PRESET_1" as PriceSource,
                      },
                      {
                        label: activePresets[1]
                          ? `${activePresets[1].name} (${activePresets[1].amount.toLocaleString("vi-VN")} VND)`
                          : "Default Price 2",
                        value: "PRESET_2" as PriceSource,
                      },
                      {
                        label: "Custom Price",
                        value: "CUSTOM" as PriceSource,
                      },
                    ] as const
                  ).map(({ label, value }) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() =>
                        setForm((f) => ({ ...f, priceSource: value }))
                      }
                      disabled={value === "PRESET_2" && !activePresets[1]}
                      className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                        form.priceSource === value
                          ? "bg-primary text-white"
                          : "bg-muted text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              {form.priceSource === "CUSTOM" && (
                <div>
                  <label className="text-xs text-muted-foreground block mb-1.5">
                    Custom Price (VND)
                  </label>
                  <input
                    type="number"
                    value={form.customPrice}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, customPrice: e.target.value }))
                    }
                    placeholder="e.g. 5000"
                    className="w-full px-4 py-2.5 rounded-xl bg-muted border border-border text-foreground focus:outline-none focus:border-primary/50 text-sm"
                  />
                </div>
              )}
              <div>
                <label className="text-xs text-muted-foreground block mb-1.5">
                  Unlock Duration (hours)
                </label>
                <input
                  type="number"
                  min="1"
                  value={form.unlockDurationHours}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      unlockDurationHours: e.target.value,
                    }))
                  }
                  placeholder="Hours"
                  className="w-full px-4 py-2.5 rounded-xl bg-muted border border-border text-foreground focus:outline-none focus:border-primary/50 text-sm"
                />
                <p className="text-muted-foreground text-xs mt-1">
                  {Number(form.unlockDurationHours) >= 24
                    ? `${Math.round(Number(form.unlockDurationHours) / 24)} day${
                        Math.round(Number(form.unlockDurationHours) / 24) !== 1
                          ? "s"
                          : ""
                      }`
                    : `${form.unlockDurationHours} hours`}
                </p>
              </div>

              {/* Preview */}
              <div className="pt-3 border-t border-border">
                <p className="text-xs font-semibold text-muted-foreground mb-2">
                  Preview: User-facing locked card
                </p>
                <div className="relative w-28 rounded-xl overflow-hidden border border-border">
                  <img
                    src={movie.posterUrl}
                    alt=""
                    className="w-full aspect-[2/3] object-cover opacity-60"
                  />
                  <div className="absolute inset-0 bg-black/30 flex flex-col items-center justify-center gap-1">
                    <Lock className="w-5 h-5 text-white" />
                    <span className="text-white text-xs font-semibold bg-black/50 px-2 py-0.5 rounded-full">
                      {resolvedPrice().toLocaleString("vi-VN")} VND
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex gap-3">
          <Button variant="ghost" onClick={() => navigate("/admin/content")}>
            Cancel
          </Button>
          <Button loading={saveMutation.isPending} onClick={handleSave}>
            <Save className="w-4 h-4" /> Save Changes
          </Button>
        </div>
      </div>
    </div>
  );
}

export default function AdminMovieEditorPage() {
  const { movieId } = useParams<{ movieId: string }>();
  const navigate = useNavigate();

  const contentQuery = useQuery({
    queryKey: ["admin", "content"],
    queryFn: getContentOverview,
  });

  const pricingQuery = useQuery({
    queryKey: ["admin", "pricing"],
    queryFn: getPricingSettings,
  });

  if (contentQuery.isLoading || pricingQuery.isLoading) {
    return (
      <div className="py-16 text-center text-sm text-muted-foreground">
        Loading movie editor...
      </div>
    );
  }

  const movie = contentQuery.data?.movies.find((m) => m.id === movieId);

  if (!movie) {
    return (
      <div className="text-center py-16">
        <p className="text-muted-foreground">Movie not found.</p>
        <button
          type="button"
          onClick={() => navigate("/admin/content")}
          className="text-primary hover:underline text-sm mt-2"
        >
          Back to Content
        </button>
      </div>
    );
  }

  return (
    <MovieEditorForm
      key={movie.id}
      movie={movie}
      presets={pricingQuery.data?.presets ?? []}
    />
  );
}
