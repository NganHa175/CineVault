import { useState } from "react";
import { Check } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import Button from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { formatGenreLabel } from "@/lib/format";
import { uploadSeriesApi } from "@/services/adminService";
import { getErrorMessage } from "@/services/apiClient";
import type {
  AccessMode,
  PricePreset,
  PriceSource,
  PublicationStatus,
  Series,
} from "@/types";
import { GENRE_OPTIONS } from "./episodeUploadUtils";

interface CreateSeriesModalProps {
  open: boolean;
  presets: PricePreset[];
  onClose: () => void;
  onCreated: (series: Series) => void;
}

function buildInitialSeriesForm() {
  return {
    title: "",
    originalTitle: "",
    overview: "",
    releaseYear: String(new Date().getFullYear()),
    director: "",
    cast: "",
    trailerUrl: "",
    defaultAccessMode: "FREE" as AccessMode,
    defaultPriceSource: "PRESET_1" as PriceSource,
    defaultCustomPrice: "",
    defaultUnlockDurationHours: "48",
    publicationStatus: "PUBLISHED" as PublicationStatus,
    initialSeasonTitle: "Season 1",
  };
}

export default function CreateSeriesModal({
  open,
  presets,
  onClose,
  onCreated,
}: CreateSeriesModalProps) {
  const queryClient = useQueryClient();
  const [creatingSeries, setCreatingSeries] = useState(false);
  const [seriesPoster, setSeriesPoster] = useState<File | null>(null);
  const [seriesBackdrop, setSeriesBackdrop] = useState<File | null>(null);
  const [seriesGenres, setSeriesGenres] = useState<string[]>([]);
  const [seriesForm, setSeriesForm] = useState(buildInitialSeriesForm);

  async function handleCreateSeries() {
    if (!seriesForm.title.trim()) {
      toast.error("Enter a series title");
      return;
    }
    if (!seriesForm.overview.trim()) {
      toast.error("Enter a series overview");
      return;
    }
    if (!seriesPoster) {
      toast.error("Select a poster image for the series");
      return;
    }
    if (seriesGenres.length === 0) {
      toast.error("Select at least one genre");
      return;
    }
    if (
      seriesForm.defaultAccessMode === "LOCKED" &&
      seriesForm.defaultPriceSource === "CUSTOM" &&
      Number(seriesForm.defaultCustomPrice) <= 0
    ) {
      toast.error("Set a valid default custom price");
      return;
    }

    setCreatingSeries(true);
    try {
      const formData = new FormData();
      formData.append("poster", seriesPoster);
      if (seriesBackdrop) formData.append("backdrop", seriesBackdrop);
      formData.append("title", seriesForm.title.trim());
      if (seriesForm.originalTitle.trim()) {
        formData.append("originalTitle", seriesForm.originalTitle.trim());
      }
      formData.append("overview", seriesForm.overview.trim());
      if (seriesForm.trailerUrl.trim()) {
        formData.append("trailerUrl", seriesForm.trailerUrl.trim());
      }
      formData.append("genres", JSON.stringify(seriesGenres));
      formData.append("releaseYear", String(Number(seriesForm.releaseYear)));
      if (seriesForm.director.trim()) {
        formData.append("director", seriesForm.director.trim());
      }
      if (seriesForm.cast.trim()) {
        formData.append("cast", seriesForm.cast.trim());
      }
      formData.append("defaultAccessMode", seriesForm.defaultAccessMode);
      formData.append("defaultPriceSource", seriesForm.defaultPriceSource);
      if (seriesForm.defaultPriceSource === "CUSTOM") {
        formData.append(
          "defaultCustomPrice",
          String(Number(seriesForm.defaultCustomPrice) || 0),
        );
      }
      formData.append(
        "defaultUnlockDurationHours",
        String(Number(seriesForm.defaultUnlockDurationHours) || 48),
      );
      formData.append("publicationStatus", seriesForm.publicationStatus);
      formData.append("createInitialSeason", "true");
      if (seriesForm.initialSeasonTitle.trim()) {
        formData.append(
          "initialSeasonTitle",
          seriesForm.initialSeasonTitle.trim(),
        );
      }

      const created = await uploadSeriesApi(formData);
      await queryClient.invalidateQueries({ queryKey: ["admin", "content"] });
      void queryClient.invalidateQueries({ queryKey: ["series"] });

      setSeriesPoster(null);
      setSeriesBackdrop(null);
      setSeriesGenres([]);
      setSeriesForm(buildInitialSeriesForm());
      toast.success(
        `Series "${created.title}" created with Season 1! Ready to upload Episode 1.`,
      );
      onCreated(created);
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to create series"));
    } finally {
      setCreatingSeries(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => !creatingSeries && onClose()}
      title="Create New TV Series"
      size="lg"
    >
      <div className="max-h-[75vh] space-y-4 overflow-y-auto pr-1">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              Series Title *
            </label>
            <input
              type="text"
              value={seriesForm.title}
              onChange={(e) =>
                setSeriesForm((f) => ({ ...f, title: e.target.value }))
              }
              placeholder="e.g., Dark Horizon"
              className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              Original Title
            </label>
            <input
              type="text"
              value={seriesForm.originalTitle}
              onChange={(e) =>
                setSeriesForm((f) => ({ ...f, originalTitle: e.target.value }))
              }
              placeholder="Optional"
              className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-muted-foreground">
            Overview *
          </label>
          <textarea
            rows={3}
            value={seriesForm.overview}
            onChange={(e) =>
              setSeriesForm((f) => ({ ...f, overview: e.target.value }))
            }
            placeholder="Brief summary of the TV series..."
            className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              Poster Image * (2:3)
            </label>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => setSeriesPoster(e.target.files?.[0] ?? null)}
              className="w-full rounded-xl border border-border bg-input px-3 py-1.5 text-xs text-foreground"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              Backdrop Image (Optional, 16:9)
            </label>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => setSeriesBackdrop(e.target.files?.[0] ?? null)}
              className="w-full rounded-xl border border-border bg-input px-3 py-1.5 text-xs text-foreground"
            />
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
            Genres *
          </label>
          <div className="flex flex-wrap gap-1.5">
            {GENRE_OPTIONS.map((g) => {
              const active = seriesGenres.includes(g);
              return (
                <button
                  key={g}
                  type="button"
                  onClick={() =>
                    setSeriesGenres((cur) =>
                      cur.includes(g)
                        ? cur.filter((item) => item !== g)
                        : [...cur, g],
                    )
                  }
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                    active
                      ? "border-primary bg-primary/15 text-primary"
                      : "border-border bg-muted/30 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {active && <Check className="h-3 w-3" />}
                  {formatGenreLabel(g)}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              Release Year *
            </label>
            <input
              type="number"
              min={1888}
              max={2100}
              value={seriesForm.releaseYear}
              onChange={(e) =>
                setSeriesForm((f) => ({ ...f, releaseYear: e.target.value }))
              }
              className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              Director
            </label>
            <input
              type="text"
              value={seriesForm.director}
              onChange={(e) =>
                setSeriesForm((f) => ({ ...f, director: e.target.value }))
              }
              placeholder="Showrunner / Director"
              className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              Initial Season 1 Title
            </label>
            <input
              type="text"
              value={seriesForm.initialSeasonTitle}
              onChange={(e) =>
                setSeriesForm((f) => ({
                  ...f,
                  initialSeasonTitle: e.target.value,
                }))
              }
              className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
            />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              Default Access
            </label>
            <select
              value={seriesForm.defaultAccessMode}
              onChange={(e) =>
                setSeriesForm((f) => ({
                  ...f,
                  defaultAccessMode: e.target.value as AccessMode,
                }))
              }
              className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
            >
              <option value="FREE">FREE</option>
              <option value="LOCKED">LOCKED</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              Publication Status
            </label>
            <select
              value={seriesForm.publicationStatus}
              onChange={(e) =>
                setSeriesForm((f) => ({
                  ...f,
                  publicationStatus: e.target.value as PublicationStatus,
                }))
              }
              className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
            >
              <option value="PUBLISHED">Published</option>
              <option value="HIDDEN">Hidden</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">
              Unlock Duration (h)
            </label>
            <input
              type="number"
              min={1}
              value={seriesForm.defaultUnlockDurationHours}
              onChange={(e) =>
                setSeriesForm((f) => ({
                  ...f,
                  defaultUnlockDurationHours: e.target.value,
                }))
              }
              className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
            />
          </div>
        </div>

        {seriesForm.defaultAccessMode === "LOCKED" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                Default Price Source
              </label>
              <select
                value={seriesForm.defaultPriceSource}
                onChange={(e) =>
                  setSeriesForm((f) => ({
                    ...f,
                    defaultPriceSource: e.target.value as PriceSource,
                  }))
                }
                className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
              >
                {presets[0] && (
                  <option value="PRESET_1">
                    {presets[0].name} (
                    {presets[0].amount.toLocaleString("vi-VN")} VND)
                  </option>
                )}
                {presets[1] && (
                  <option value="PRESET_2">
                    {presets[1].name} (
                    {presets[1].amount.toLocaleString("vi-VN")} VND)
                  </option>
                )}
                <option value="CUSTOM">Custom Price</option>
              </select>
            </div>
            {seriesForm.defaultPriceSource === "CUSTOM" && (
              <div>
                <label className="mb-1 block text-xs font-medium text-muted-foreground">
                  Custom Price (VND)
                </label>
                <input
                  type="number"
                  min={1000}
                  step={1000}
                  value={seriesForm.defaultCustomPrice}
                  onChange={(e) =>
                    setSeriesForm((f) => ({
                      ...f,
                      defaultCustomPrice: e.target.value,
                    }))
                  }
                  placeholder="5000"
                  className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                />
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-border pt-3">
          <Button
            variant="secondary"
            onClick={onClose}
            disabled={creatingSeries}
          >
            Cancel
          </Button>
          <Button
            onClick={() => void handleCreateSeries()}
            disabled={creatingSeries}
          >
            {creatingSeries ? "Creating..." : "Create Series & Season 1"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
