import { useState } from "react";
import { Layers, X } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import Button from "@/components/ui/Button";
import { createSeasonApi } from "@/services/adminService";
import { getErrorMessage } from "@/services/apiClient";
import type {
  AccessMode,
  PricePreset,
  PriceSource,
  PublicationStatus,
  Season,
  Series,
} from "@/types";

interface InlineNewSeasonFormProps {
  series: Series;
  presets: PricePreset[];
  onCancel: () => void;
  onCreated: (season: Season) => void;
}

export default function InlineNewSeasonForm({
  series,
  presets,
  onCancel,
  onCreated,
}: InlineNewSeasonFormProps) {
  const queryClient = useQueryClient();
  const [creatingSeason, setCreatingSeason] = useState(false);
  const [seasonForm, setSeasonForm] = useState(() => {
    const maxSeasonNum = series.seasons.reduce(
      (max, sn) => Math.max(max, sn.seasonNumber),
      0,
    );
    const nextNum = maxSeasonNum + 1;
    return {
      seasonNumber: String(nextNum),
      title: `Season ${nextNum}`,
      overview: "",
      publicationStatus: series.publicationStatus as PublicationStatus,
      defaultAccessMode: series.defaultAccessMode as AccessMode,
      defaultPriceSource: series.defaultPriceSource as PriceSource,
      defaultCustomPrice: String(series.defaultCustomPrice ?? ""),
      defaultUnlockDurationHours: String(
        series.defaultUnlockDurationHours || 48,
      ),
    };
  });

  async function handleCreateSeason() {
    const seasonNum = Number(seasonForm.seasonNumber);
    if (!Number.isInteger(seasonNum) || seasonNum < 1) {
      toast.error("Season number must be at least 1");
      return;
    }
    if (!seasonForm.title.trim()) {
      toast.error("Enter a season title");
      return;
    }
    if (
      seasonForm.defaultAccessMode === "LOCKED" &&
      seasonForm.defaultPriceSource === "CUSTOM" &&
      Number(seasonForm.defaultCustomPrice) <= 0
    ) {
      toast.error("Set a valid custom price for locked season");
      return;
    }

    setCreatingSeason(true);
    try {
      const created = await createSeasonApi(series.id, {
        seasonNumber: seasonNum,
        title: seasonForm.title.trim(),
        overview: seasonForm.overview.trim() || undefined,
        publicationStatus: seasonForm.publicationStatus,
        defaultAccessMode: seasonForm.defaultAccessMode,
        defaultPriceSource: seasonForm.defaultPriceSource,
        defaultCustomPrice:
          seasonForm.defaultPriceSource === "CUSTOM"
            ? Number(seasonForm.defaultCustomPrice) || 0
            : undefined,
        defaultUnlockDurationHours:
          Number(seasonForm.defaultUnlockDurationHours) || 48,
      });
      await queryClient.invalidateQueries({ queryKey: ["admin", "content"] });
      void queryClient.invalidateQueries({ queryKey: ["series"] });
      toast.success(`Created "${created.title}" under "${series.title}"`);
      onCreated(created);
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to create season"));
    } finally {
      setCreatingSeason(false);
    }
  }

  return (
    <div className="mt-4 space-y-4 rounded-xl border border-primary/30 bg-primary/5 p-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-bold text-foreground">
          <Layers className="h-4 w-4 text-primary" />
          New Season for "{series.title}"
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-[110px_minmax(0,1fr)]">
        <div>
          <label className="mb-1 block text-xs text-muted-foreground">
            Season # *
          </label>
          <input
            type="number"
            min={1}
            value={seasonForm.seasonNumber}
            onChange={(e) =>
              setSeasonForm((f) => ({ ...f, seasonNumber: e.target.value }))
            }
            className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs text-muted-foreground">
            Season Title *
          </label>
          <input
            type="text"
            value={seasonForm.title}
            onChange={(e) =>
              setSeasonForm((f) => ({ ...f, title: e.target.value }))
            }
            placeholder="Season 2"
            className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
          />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className="mb-1 block text-xs text-muted-foreground">
            Default Access
          </label>
          <select
            value={seasonForm.defaultAccessMode}
            onChange={(e) =>
              setSeasonForm((f) => ({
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
          <label className="mb-1 block text-xs text-muted-foreground">
            Publication
          </label>
          <select
            value={seasonForm.publicationStatus}
            onChange={(e) =>
              setSeasonForm((f) => ({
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
          <label className="mb-1 block text-xs text-muted-foreground">
            Unlock Duration (h)
          </label>
          <input
            type="number"
            min={1}
            value={seasonForm.defaultUnlockDurationHours}
            onChange={(e) =>
              setSeasonForm((f) => ({
                ...f,
                defaultUnlockDurationHours: e.target.value,
              }))
            }
            className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
          />
        </div>
      </div>

      {seasonForm.defaultAccessMode === "LOCKED" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs text-muted-foreground">
              Default Price Source
            </label>
            <select
              value={seasonForm.defaultPriceSource}
              onChange={(e) =>
                setSeasonForm((f) => ({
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
          {seasonForm.defaultPriceSource === "CUSTOM" && (
            <div>
              <label className="mb-1 block text-xs text-muted-foreground">
                Custom Price (VND)
              </label>
              <input
                type="number"
                min={1000}
                step={1000}
                value={seasonForm.defaultCustomPrice}
                onChange={(e) =>
                  setSeasonForm((f) => ({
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

      <div className="flex justify-end gap-2">
        <Button
          size="sm"
          variant="secondary"
          onClick={onCancel}
          disabled={creatingSeason}
        >
          Cancel
        </Button>
        <Button
          size="sm"
          onClick={() => void handleCreateSeason()}
          disabled={creatingSeason}
        >
          {creatingSeason ? "Creating..." : "Create Season"}
        </Button>
      </div>
    </div>
  );
}
