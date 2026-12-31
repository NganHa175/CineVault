import type { Dispatch, SetStateAction } from "react";
import { Eye, EyeOff } from "lucide-react";
import type { AccessMode, PricePreset, PriceSource, Season } from "@/types";
import { resolveSeasonPrice, type EpisodeFormState } from "./episodeUploadUtils";

interface EpisodeMetadataPricingSectionProps {
  epNumber: string;
  onChangeEpNumber: (value: string) => void;
  epForm: EpisodeFormState;
  setEpForm: Dispatch<SetStateAction<EpisodeFormState>>;
  activeSeason?: Season;
  presets: PricePreset[];
}

export default function EpisodeMetadataPricingSection({
  epNumber,
  onChangeEpNumber,
  epForm,
  setEpForm,
  activeSeason,
  presets,
}: EpisodeMetadataPricingSectionProps) {
  return (
    <>
      {/* 3. Episode Details */}
      <section className="rounded-2xl border border-border bg-card p-6">
        <h2 className="mb-4 font-bold text-foreground">3. Episode Details</h2>
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[120px_minmax(0,1fr)_140px]">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                Episode # *
              </label>
              <input
                type="number"
                min={1}
                value={epNumber}
                onChange={(e) => onChangeEpNumber(e.target.value)}
                className="w-full rounded-xl border border-border bg-input px-3.5 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                Episode Title *
              </label>
              <input
                type="text"
                value={epForm.title}
                onChange={(e) =>
                  setEpForm((f) => ({ ...f, title: e.target.value }))
                }
                placeholder="e.g., Pilot / The Beginning"
                className="w-full rounded-xl border border-border bg-input px-3.5 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                Duration (min) *
              </label>
              <input
                type="number"
                min={1}
                value={epForm.durationMinutes}
                onChange={(e) =>
                  setEpForm((f) => ({ ...f, durationMinutes: e.target.value }))
                }
                placeholder="45"
                className="w-full rounded-xl border border-border bg-input px-3.5 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
              Overview *
            </label>
            <textarea
              rows={3}
              value={epForm.overview}
              onChange={(e) =>
                setEpForm((f) => ({ ...f, overview: e.target.value }))
              }
              placeholder="Write a concise synopsis for this episode..."
              className="w-full rounded-xl border border-border bg-input px-3.5 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
            />
          </div>
        </div>
      </section>

      {/* 4. Access & Pricing */}
      <section className="rounded-2xl border border-border bg-card p-6">
        <h2 className="mb-4 font-bold text-foreground">
          4. Access, Pricing & Visibility
        </h2>

        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() =>
                setEpForm((f) => ({ ...f, settingSource: "SEASON" }))
              }
              className={`rounded-xl border p-3.5 text-left transition-colors ${
                epForm.settingSource === "SEASON"
                  ? "border-primary bg-primary/10"
                  : "border-border bg-muted/20 hover:bg-muted/40"
              }`}
            >
              <p className="text-sm font-semibold text-foreground">
                Inherit from Season
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {activeSeason
                  ? activeSeason.defaultAccessMode === "FREE"
                    ? `${activeSeason.title}: FREE`
                    : `${activeSeason.title}: LOCKED · ${resolveSeasonPrice(activeSeason, presets).toLocaleString("vi-VN")} VND / ${activeSeason.defaultUnlockDurationHours}h`
                  : "Uses the selected season's default pricing"}
              </p>
            </button>

            <button
              type="button"
              onClick={() =>
                setEpForm((f) => ({ ...f, settingSource: "OVERRIDE" }))
              }
              className={`rounded-xl border p-3.5 text-left transition-colors ${
                epForm.settingSource === "OVERRIDE"
                  ? "border-primary bg-primary/10"
                  : "border-border bg-muted/20 hover:bg-muted/40"
              }`}
            >
              <p className="text-sm font-semibold text-foreground">
                Override for this Episode
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Set custom Free/Locked access and price for this episode
              </p>
            </button>
          </div>

          {epForm.settingSource === "OVERRIDE" && (
            <div className="grid gap-4 rounded-xl border border-border bg-muted/20 p-4 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                  Access Mode
                </label>
                <select
                  value={epForm.accessMode}
                  onChange={(e) =>
                    setEpForm((f) => ({
                      ...f,
                      accessMode: e.target.value as AccessMode,
                    }))
                  }
                  className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                >
                  <option value="FREE">FREE</option>
                  <option value="LOCKED">LOCKED</option>
                </select>
              </div>

              {epForm.accessMode === "LOCKED" && (
                <>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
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

                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                      Unlock Duration (h)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={epForm.unlockDurationHours}
                      onChange={(e) =>
                        setEpForm((f) => ({
                          ...f,
                          unlockDurationHours: e.target.value,
                        }))
                      }
                      className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                    />
                  </div>

                  {epForm.priceSource === "CUSTOM" && (
                    <div className="sm:col-span-3">
                      <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                        Custom Price (VND)
                      </label>
                      <input
                        type="number"
                        min={1000}
                        step={1000}
                        value={epForm.customPrice}
                        onChange={(e) =>
                          setEpForm((f) => ({
                            ...f,
                            customPrice: e.target.value,
                          }))
                        }
                        placeholder="5000"
                        className="w-full rounded-xl border border-border bg-input px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                      />
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() =>
                setEpForm((f) => ({ ...f, publicationStatus: "PUBLISHED" }))
              }
              className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition-colors ${
                epForm.publicationStatus === "PUBLISHED"
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-400"
                  : "border-border bg-muted/20 text-muted-foreground hover:text-foreground"
              }`}
            >
              <Eye className="h-3.5 w-3.5" /> Published (Visible)
            </button>
            <button
              type="button"
              onClick={() =>
                setEpForm((f) => ({ ...f, publicationStatus: "HIDDEN" }))
              }
              className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition-colors ${
                epForm.publicationStatus === "HIDDEN"
                  ? "border-amber-500/40 bg-amber-500/15 text-amber-400"
                  : "border-border bg-muted/20 text-muted-foreground hover:text-foreground"
              }`}
            >
              <EyeOff className="h-3.5 w-3.5" /> Hidden (Draft)
            </button>
          </div>
        </div>
      </section>
    </>
  );
}
