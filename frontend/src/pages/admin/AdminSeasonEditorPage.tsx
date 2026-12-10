import { useState } from "react";
import { Link, useParams, useNavigate } from "react-router";
import {
  ChevronLeft,
  Save,
  Lock,
  Unlock,
  Eye,
  EyeOff,
  AlertTriangle,
  Edit,
} from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Button from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import type {
  Episode,
  PricePreset,
  PublicationStatus,
  AccessMode,
  PriceSource,
  Season,
  Series,
} from "@/types";
import { toast } from "sonner";
import { getErrorMessage } from "@/services/apiClient";
import {
  getContentOverview,
  getPricingSettings,
  updateEpisodeApi,
  updateSeasonApi,
} from "@/services/adminService";

function SeasonEditorForm({
  series,
  season,
  presets,
}: {
  series: Series;
  season: Season;
  presets: PricePreset[];
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const activePresets = presets.filter((p) => p.isActive);

  const [applyConfirmMode, setApplyConfirmMode] = useState<
    "future" | "inheriting" | "all" | null
  >(null);
  const [applyDialogOpen, setApplyDialogOpen] = useState(false);
  const [editingEp, setEditingEp] = useState<Episode | null>(null);
  const [epForm, setEpForm] = useState({
    accessMode: "FREE" as AccessMode,
    priceSource: "PRESET_1" as PriceSource,
    customPrice: "",
    unlockDurationHours: "24",
    publicationStatus: "PUBLISHED" as PublicationStatus,
  });

  const [seasonForm, setSeasonForm] = useState({
    defaultAccessMode: season.defaultAccessMode as AccessMode,
    defaultPriceSource: season.defaultPriceSource as PriceSource,
    defaultCustomPrice: String(season.defaultCustomPrice ?? ""),
    defaultUnlockDurationHours: String(
      season.defaultUnlockDurationHours || 48,
    ),
    publicationStatus: season.publicationStatus as PublicationStatus,
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin"] });
    void queryClient.invalidateQueries({ queryKey: ["series"] });
  };

  const seasonMutation = useMutation({
    mutationFn: (mode: "future" | "inheriting" | "all") =>
      updateSeasonApi(season.id, {
        publicationStatus: seasonForm.publicationStatus,
        defaultAccessMode: seasonForm.defaultAccessMode,
        defaultPriceSource: seasonForm.defaultPriceSource,
        defaultCustomPrice:
          seasonForm.defaultPriceSource === "CUSTOM"
            ? Number(seasonForm.defaultCustomPrice) || 0
            : undefined,
        defaultUnlockDurationHours:
          Number(seasonForm.defaultUnlockDurationHours) || 48,
        applyMode: mode,
      }),
    onSuccess: () => {
      toast.success("Season defaults applied");
      setApplyDialogOpen(false);
      setApplyConfirmMode(null);
      invalidateAll();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const episodeMutation = useMutation({
    mutationFn: () =>
      updateEpisodeApi(editingEp!.id, {
        publicationStatus: epForm.publicationStatus,
        accessMode: epForm.accessMode,
        priceSource: epForm.priceSource,
        customPrice:
          epForm.priceSource === "CUSTOM"
            ? Number(epForm.customPrice) || 0
            : undefined,
        unlockDurationHours: Number(epForm.unlockDurationHours) || 24,
      }),
    onSuccess: () => {
      toast.success("Episode updated");
      setEditingEp(null);
      invalidateAll();
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  function openEditEp(ep: Episode) {
    setEditingEp(ep);
    setEpForm({
      accessMode: ep.accessMode,
      priceSource: ep.priceSource,
      customPrice: String(ep.customPrice ?? ""),
      unlockDurationHours: String(ep.unlockDurationHours),
      publicationStatus: ep.publicationStatus,
    });
  }

  return (
    <div className="max-w-3xl">
      <button
        type="button"
        onClick={() => navigate("/admin/content")}
        className="flex items-center gap-1.5 text-muted-foreground hover:text-foreground text-sm mb-6 transition-colors"
      >
        <ChevronLeft className="w-4 h-4" /> Back to Content
      </button>
      <h1 className="text-2xl font-bold text-foreground mb-1">
        {series.title}
      </h1>
      <p className="text-muted-foreground text-sm mb-4">
        {season.title} · {season.episodes.length} episodes
      </p>

      {series.seasons.length > 1 && (
        <div className="flex flex-wrap gap-2 mb-6">
          {series.seasons.map((s) => (
            <Link
              key={s.id}
              to={`/admin/series/${series.id}/seasons/${s.id}`}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                s.id === season.id
                  ? "bg-primary text-white"
                  : "bg-muted text-muted-foreground hover:text-foreground"
              }`}
            >
              {s.title}
            </Link>
          ))}
        </div>
      )}

      {/* Season defaults */}
      <div className="p-5 rounded-2xl border border-border bg-card mb-6">
        <h2 className="text-sm font-bold text-foreground mb-4">
          Season Default Settings
        </h2>
        <div className="grid sm:grid-cols-2 gap-4 mb-4">
          <div>
            <label className="text-xs text-muted-foreground block mb-1.5">
              Default Access
            </label>
            <div className="flex gap-2">
              {(["FREE", "LOCKED"] as const).map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() =>
                    setSeasonForm((f) => ({ ...f, defaultAccessMode: a }))
                  }
                  className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-medium transition-colors ${
                    seasonForm.defaultAccessMode === a
                      ? "bg-primary text-white"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  {a === "FREE" ? (
                    <Unlock className="w-3.5 h-3.5" />
                  ) : (
                    <Lock className="w-3.5 h-3.5" />
                  )}
                  {a}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="text-xs text-muted-foreground block mb-1.5">
              Default Unlock Duration (hours)
            </label>
            <input
              type="number"
              min="1"
              value={seasonForm.defaultUnlockDurationHours}
              onChange={(e) =>
                setSeasonForm((f) => ({
                  ...f,
                  defaultUnlockDurationHours: e.target.value,
                }))
              }
              className="w-full px-3 py-2 rounded-xl bg-muted border border-border text-sm text-foreground focus:outline-none"
            />
          </div>
          {seasonForm.defaultAccessMode === "LOCKED" && (
            <>
              <div>
                <label className="text-xs text-muted-foreground block mb-1.5">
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
                  className="w-full px-3 py-2 rounded-xl bg-muted border border-border text-sm text-foreground focus:outline-none"
                >
                  {activePresets[0] && (
                    <option value="PRESET_1">
                      {activePresets[0].name} (
                      {activePresets[0].amount.toLocaleString("vi-VN")} VND)
                    </option>
                  )}
                  {activePresets[1] && (
                    <option value="PRESET_2">
                      {activePresets[1].name} (
                      {activePresets[1].amount.toLocaleString("vi-VN")} VND)
                    </option>
                  )}
                  <option value="CUSTOM">Custom Price</option>
                </select>
              </div>
              {seasonForm.defaultPriceSource === "CUSTOM" && (
                <div>
                  <label className="text-xs text-muted-foreground block mb-1.5">
                    Default Custom Price (VND)
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={seasonForm.defaultCustomPrice}
                    onChange={(e) =>
                      setSeasonForm((f) => ({
                        ...f,
                        defaultCustomPrice: e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl bg-muted border border-border text-sm text-foreground focus:outline-none"
                  />
                </div>
              )}
            </>
          )}
        </div>
        <Button
          onClick={() => setApplyDialogOpen(true)}
          variant="secondary"
          size="sm"
        >
          Apply to Episodes
        </Button>
      </div>

      {/* Episode table */}
      <div className="rounded-2xl border border-border bg-card overflow-hidden mb-6">
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[600px]">
            <thead>
              <tr className="border-b border-border">
                {[
                  "#",
                  "Title",
                  "Status",
                  "Access",
                  "Price",
                  "Duration",
                  "Source",
                  "Actions",
                ].map((h) => (
                  <th
                    key={h}
                    className="px-4 py-3 text-left text-xs font-semibold text-muted-foreground"
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {season.episodes.map((ep) => (
                <tr
                  key={ep.id}
                  className="border-b border-border/50 hover:bg-muted/20"
                >
                  <td className="px-4 py-3 text-muted-foreground text-xs">
                    {ep.episodeNumber}
                  </td>
                  <td className="px-4 py-3 text-foreground font-medium text-xs max-w-[160px] truncate">
                    {ep.title}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold ${
                        ep.publicationStatus === "PUBLISHED"
                          ? "bg-emerald-900/40 text-emerald-400"
                          : "bg-amber-900/30 text-amber-400"
                      }`}
                    >
                      {ep.publicationStatus}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded-full ${
                        ep.accessMode === "FREE"
                          ? "bg-blue-900/30 text-blue-400"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {ep.accessMode}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-foreground text-xs">
                    {ep.accessMode === "LOCKED"
                      ? `${ep.resolvedPrice.toLocaleString("vi-VN")} VND`
                      : "—"}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground text-xs">
                    {ep.unlockDurationHours}h
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded-full ${
                        ep.settingSource === "SEASON"
                          ? "bg-muted text-muted-foreground"
                          : "bg-primary/15 text-primary"
                      }`}
                    >
                      {ep.settingSource}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => openEditEp(ep)}
                      className="w-7 h-7 rounded-lg bg-muted flex items-center justify-center hover:bg-muted/70 transition-colors"
                    >
                      <Edit className="w-3.5 h-3.5 text-foreground" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Apply dialog */}
      <Modal
        open={applyDialogOpen}
        onClose={() => setApplyDialogOpen(false)}
        title="Apply Season Defaults"
        size="sm"
      >
        <p className="text-muted-foreground text-sm mb-4">
          Choose how to apply the season default settings:
        </p>
        <div className="space-y-2 mb-6">
          {[
            {
              mode: "future" as const,
              label: "Apply only to future episodes",
              desc: "Save season defaults without changing overridden episodes.",
            },
            {
              mode: "inheriting" as const,
              label: "Update episodes inheriting season settings",
              desc: "Episodes with source = SEASON inherit the updated defaults.",
            },
            {
              mode: "all" as const,
              label: "Override all episodes",
              desc: "All episodes, including manually edited ones, reset to season defaults.",
              warning: true,
            },
          ].map(({ mode, label, desc, warning }) => (
            <button
              key={mode}
              type="button"
              onClick={() => setApplyConfirmMode(mode)}
              className={`w-full text-left p-3 rounded-xl border transition-colors ${
                applyConfirmMode === mode
                  ? "border-primary bg-primary/10"
                  : "border-border bg-muted hover:border-primary/40"
              }`}
            >
              <p className="text-foreground text-sm font-medium flex items-center gap-2">
                {warning && (
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                )}
                {label}
              </p>
              <p className="text-muted-foreground text-xs mt-0.5">{desc}</p>
            </button>
          ))}
        </div>
        <div className="flex gap-3">
          <Button
            fullWidth
            variant="ghost"
            onClick={() => setApplyDialogOpen(false)}
          >
            Cancel
          </Button>
          <Button
            fullWidth
            loading={seasonMutation.isPending}
            disabled={!applyConfirmMode}
            onClick={() =>
              applyConfirmMode && seasonMutation.mutate(applyConfirmMode)
            }
          >
            Apply
          </Button>
        </div>
      </Modal>

      {/* Episode edit modal */}
      <Modal
        open={!!editingEp}
        onClose={() => setEditingEp(null)}
        title={`Edit Episode ${editingEp?.episodeNumber}`}
        size="sm"
      >
        <div className="space-y-4 mb-6">
          <div>
            <label className="text-xs text-muted-foreground block mb-1.5">
              Publication Status
            </label>
            <div className="flex gap-2">
              {(["PUBLISHED", "HIDDEN"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() =>
                    setEpForm((f) => ({ ...f, publicationStatus: s }))
                  }
                  className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-medium transition-colors ${
                    epForm.publicationStatus === s
                      ? "bg-primary text-white"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  {s === "PUBLISHED" ? (
                    <Eye className="w-3.5 h-3.5" />
                  ) : (
                    <EyeOff className="w-3.5 h-3.5" />
                  )}
                  {s}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="text-xs text-muted-foreground block mb-1.5">
              Access Mode
            </label>
            <div className="flex gap-2">
              {(["FREE", "LOCKED"] as const).map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => setEpForm((f) => ({ ...f, accessMode: a }))}
                  className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-medium transition-colors ${
                    epForm.accessMode === a
                      ? "bg-primary text-white"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  {a === "FREE" ? (
                    <Unlock className="w-3.5 h-3.5" />
                  ) : (
                    <Lock className="w-3.5 h-3.5" />
                  )}
                  {a}
                </button>
              ))}
            </div>
          </div>
          {epForm.accessMode === "LOCKED" && (
            <>
              <div>
                <label className="text-xs text-muted-foreground block mb-1.5">
                  Price Source
                </label>
                <select
                  value={epForm.priceSource}
                  onChange={(e) =>
                    setEpForm((f) => ({
                      ...f,
                      priceSource: e.target.value as PriceSource,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl bg-muted border border-border text-sm text-foreground focus:outline-none"
                >
                  {activePresets[0] && (
                    <option value="PRESET_1">
                      {activePresets[0].name} (
                      {activePresets[0].amount.toLocaleString("vi-VN")} VND)
                    </option>
                  )}
                  {activePresets[1] && (
                    <option value="PRESET_2">
                      {activePresets[1].name} (
                      {activePresets[1].amount.toLocaleString("vi-VN")} VND)
                    </option>
                  )}
                  <option value="CUSTOM">Custom Price</option>
                </select>
              </div>
              {epForm.priceSource === "CUSTOM" && (
                <div>
                  <label className="text-xs text-muted-foreground block mb-1.5">
                    Custom Price (VND)
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={epForm.customPrice}
                    onChange={(e) =>
                      setEpForm((f) => ({ ...f, customPrice: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl bg-muted border border-border text-sm text-foreground focus:outline-none"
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
                  value={epForm.unlockDurationHours}
                  onChange={(e) =>
                    setEpForm((f) => ({
                      ...f,
                      unlockDurationHours: e.target.value,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl bg-muted border border-border text-sm text-foreground focus:outline-none"
                />
              </div>
            </>
          )}
        </div>
        <div className="flex gap-3">
          <Button fullWidth variant="ghost" onClick={() => setEditingEp(null)}>
            Cancel
          </Button>
          <Button
            fullWidth
            loading={episodeMutation.isPending}
            onClick={() => episodeMutation.mutate()}
          >
            <Save className="w-4 h-4" /> Save Episode
          </Button>
        </div>
      </Modal>
    </div>
  );
}

export default function AdminSeasonEditorPage() {
  const { seriesId, seasonId } = useParams<{
    seriesId: string;
    seasonId: string;
  }>();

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
        Loading season editor...
      </div>
    );
  }

  const series = contentQuery.data?.series.find((s) => s.id === seriesId);
  const season = series?.seasons.find((s) => s.id === seasonId);

  if (!series || !season) {
    return (
      <div className="text-center py-16">
        <p className="text-muted-foreground">Season not found.</p>
      </div>
    );
  }

  return (
    <SeasonEditorForm
      key={season.id}
      series={series}
      season={season}
      presets={pricingQuery.data?.presets ?? []}
    />
  );
}
