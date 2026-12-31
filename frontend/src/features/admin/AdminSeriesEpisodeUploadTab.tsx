import { useEffect, useRef, useState } from "react";
import { Plus, Tv } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import Button from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import {
  buildFileFingerprint,
  cancelChunkUploadSession,
  UploadAbortedError,
  uploadVideoInChunks,
  type ChunkUploadProgress,
} from "@/lib/chunkedUpload";
import { resolveMediaUrl } from "@/lib/mediaUrl";
import { getErrorMessage } from "@/services/apiClient";
import { getContentOverview, uploadEpisodeApi } from "@/services/adminService";
import type { AccessMode, PricePreset } from "@/types";
import CreateSeriesModal from "./episode-upload/CreateSeriesModal";
import EpisodeMediaSection from "./episode-upload/EpisodeMediaSection";
import EpisodeMetadataPricingSection from "./episode-upload/EpisodeMetadataPricingSection";
import EpisodePreviewSidebar from "./episode-upload/EpisodePreviewSidebar";
import EpisodeUploadProgressBanner from "./episode-upload/EpisodeUploadProgressBanner";
import InlineNewSeasonForm from "./episode-upload/InlineNewSeasonForm";
import {
  nextEpisodeNumberFor,
  readVideoDurationMinutes,
  resolveSeasonPrice,
  type EpisodeFormState,
} from "./episode-upload/episodeUploadUtils";

interface AdminSeriesEpisodeUploadTabProps {
  presets: PricePreset[];
}

export default function AdminSeriesEpisodeUploadTab({
  presets,
}: AdminSeriesEpisodeUploadTabProps) {
  const queryClient = useQueryClient();
  const { data: contentOverview, isLoading: loadingSeries } = useQuery({
    queryKey: ["admin", "content"],
    queryFn: getContentOverview,
  });

  const seriesList = contentOverview?.series ?? [];

  // Target Series & Season selection (fall back to first available automatically)
  const [selectedSeriesId, setSelectedSeriesId] = useState<string>("");
  const [selectedSeasonId, setSelectedSeasonId] = useState<string>("");

  const activeSeries =
    seriesList.find((s) => s.id === selectedSeriesId) ?? seriesList[0];
  const seasons = activeSeries?.seasons ?? [];
  const activeSeason =
    seasons.find((sn) => sn.id === selectedSeasonId) ?? seasons[0];

  // Episode files + previews
  const videoInputRef = useRef<HTMLInputElement>(null);
  const thumbInputRef = useRef<HTMLInputElement>(null);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [thumbFile, setThumbFile] = useState<File | null>(null);
  const [thumbPreviewUrl, setThumbPreviewUrl] = useState<string>("");
  const thumbPreviewRef = useRef<string>("");

  // Episode form
  const [epNumberOverride, setEpNumberOverride] = useState<string | null>(null);
  const [epForm, setEpForm] = useState<EpisodeFormState>({
    title: "",
    overview: "",
    durationMinutes: "",
    publicationStatus: "PUBLISHED",
    settingSource: "SEASON",
    accessMode: "FREE",
    priceSource: "PRESET_1",
    customPrice: "",
    unlockDurationHours: "24",
  });

  const effectiveEpisodeNumber =
    epNumberOverride ?? nextEpisodeNumberFor(activeSeason);

  // Chunked video upload state
  const [isUploading, setIsUploading] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const latestProgressRef = useRef(0);
  const [chunkStatus, setChunkStatus] = useState<ChunkUploadProgress | null>(
    null,
  );
  const activeUploadIdRef = useRef<string | null>(null);
  const completedVideoRef = useRef<{
    fingerprint: string;
    playbackUrl: string;
  } | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const abortReasonRef = useRef<"paused" | "cancelled">("paused");

  // Modals / inline creation panels
  const [newSeasonOpen, setNewSeasonOpen] = useState(false);
  const [newSeriesOpen, setNewSeriesOpen] = useState(false);

  useEffect(() => {
    thumbPreviewRef.current = thumbPreviewUrl;
  }, [thumbPreviewUrl]);

  useEffect(() => {
    return () => {
      abortReasonRef.current = "paused";
      abortControllerRef.current?.abort();
      if (thumbPreviewRef.current) {
        URL.revokeObjectURL(thumbPreviewRef.current);
      }
    };
  }, []);

  function handleSelectVideo(file: File | null) {
    setVideoFile(file);
    completedVideoRef.current = null;
    if (file) {
      void readVideoDurationMinutes(file).then((mins) => {
        if (mins) {
          setEpForm((cur) =>
            cur.durationMinutes ? cur : { ...cur, durationMinutes: String(mins) },
          );
        }
      });
    }
  }

  function handleSelectThumbnail(file: File | null) {
    setThumbFile(file);
    setThumbPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return file ? URL.createObjectURL(file) : "";
    });
  }

  function openNewSeasonPanel() {
    if (!activeSeries) {
      toast.info("Create a series first before adding a season");
      setNewSeriesOpen(true);
      return;
    }
    setNewSeasonOpen(true);
  }

  function resolvedEpisodePrice(): number {
    if (epForm.settingSource === "SEASON") {
      return resolveSeasonPrice(activeSeason, presets);
    }
    if (epForm.accessMode === "FREE") return 0;
    if (epForm.priceSource === "PRESET_1") return presets[0]?.amount ?? 0;
    if (epForm.priceSource === "PRESET_2") return presets[1]?.amount ?? 0;
    return Number(epForm.customPrice) || 0;
  }

  const effectiveAccessMode: AccessMode =
    epForm.settingSource === "SEASON"
      ? (activeSeason?.defaultAccessMode ?? "FREE")
      : epForm.accessMode;

  const effectiveUnlockHours =
    epForm.settingSource === "SEASON"
      ? (activeSeason?.defaultUnlockDurationHours ?? 48)
      : Number(epForm.unlockDurationHours) || 24;

  function validateEpisode(): string | null {
    if (!activeSeries) return "Select or create a series first";
    if (!activeSeason) return "Select or create a season first";
    if (!videoFile) return "Select an episode video file";
    const epNum = Number(effectiveEpisodeNumber);
    if (!Number.isInteger(epNum) || epNum < 1) {
      return "Enter a valid episode number";
    }
    if (!epForm.title.trim()) return "Enter an episode title";
    if (!epForm.overview.trim()) return "Enter an episode overview";
    if (!epForm.durationMinutes || Number(epForm.durationMinutes) <= 0) {
      return "Enter a valid duration in minutes";
    }
    if (
      epForm.settingSource === "OVERRIDE" &&
      epForm.accessMode === "LOCKED" &&
      resolvedEpisodePrice() <= 0
    ) {
      return "Set a valid price for this locked episode";
    }
    return null;
  }

  function handlePauseUpload() {
    abortReasonRef.current = "paused";
    abortControllerRef.current?.abort();
  }

  async function handleCancelUpload() {
    abortReasonRef.current = "cancelled";
    abortControllerRef.current?.abort();
    const id = activeUploadIdRef.current;
    activeUploadIdRef.current = null;
    completedVideoRef.current = null;
    setIsUploading(false);
    setIsPaused(false);
    latestProgressRef.current = 0;
    setUploadProgress(0);
    setChunkStatus(null);
    if (id) {
      await cancelChunkUploadSession(id).catch(() => undefined);
    }
    toast.info("Episode upload cancelled and temporary chunks cleared");
  }

  async function handleUploadEpisode() {
    const errMsg = validateEpisode();
    if (errMsg) {
      toast.error(errMsg);
      return;
    }

    const targetSeason = activeSeason!;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    abortReasonRef.current = "paused";
    setIsUploading(true);
    setIsPaused(false);
    setUploadProgress((prev) => Math.max(prev, 1));

    try {
      const file = videoFile!;
      const fingerprint = buildFileFingerprint(file);
      let playbackUrl: string;

      if (completedVideoRef.current?.fingerprint === fingerprint) {
        playbackUrl = completedVideoRef.current.playbackUrl;
        setUploadProgress(99);
      } else {
        const res = await uploadVideoInChunks(file, {
          signal: controller.signal,
          abortReasonRef,
          onSessionReady: (id) => {
            activeUploadIdRef.current = id;
          },
          onProgress: (info) => {
            latestProgressRef.current = info.percent;
            setChunkStatus(info);
            setUploadProgress(info.percent);
          },
        });
        playbackUrl = res.playbackUrl;
        completedVideoRef.current = { fingerprint, playbackUrl };
        activeUploadIdRef.current = null;
      }

      const formData = new FormData();
      formData.append("playbackUrl", playbackUrl);
      if (thumbFile) formData.append("thumbnail", thumbFile);
      formData.append("episodeNumber", String(Number(effectiveEpisodeNumber)));
      formData.append("title", epForm.title.trim());
      formData.append("overview", epForm.overview.trim());
      formData.append(
        "durationMinutes",
        String(Number(epForm.durationMinutes)),
      );
      formData.append("publicationStatus", epForm.publicationStatus);
      formData.append("settingSource", epForm.settingSource);
      if (epForm.settingSource === "OVERRIDE") {
        formData.append("accessMode", epForm.accessMode);
        formData.append("priceSource", epForm.priceSource);
        if (epForm.priceSource === "CUSTOM") {
          formData.append(
            "customPrice",
            String(Number(epForm.customPrice) || 0),
          );
        }
        formData.append(
          "unlockDurationHours",
          String(Number(epForm.unlockDurationHours) || 24),
        );
      }

      const uploadedEp = await uploadEpisodeApi(targetSeason.id, formData);

      await queryClient.invalidateQueries({ queryKey: ["admin"] });
      void queryClient.invalidateQueries({ queryKey: ["series"] });

      toast.success(
        `S${targetSeason.seasonNumber} E${uploadedEp.episodeNumber} "${uploadedEp.title}" uploaded!`,
      );

      // Reset form cleanly so admin can immediately upload the next episode in the same season
      setIsUploading(false);
      setIsPaused(false);
      latestProgressRef.current = 0;
      setUploadProgress(0);
      setChunkStatus(null);
      completedVideoRef.current = null;
      setVideoFile(null);
      handleSelectThumbnail(null);
      setEpNumberOverride(null);
      setEpForm((cur) => ({
        ...cur,
        title: "",
        overview: "",
        durationMinutes: "",
      }));
      if (videoInputRef.current) videoInputRef.current.value = "";
      if (thumbInputRef.current) thumbInputRef.current.value = "";
    } catch (err) {
      if (err instanceof UploadAbortedError && err.reason === "paused") {
        setIsUploading(false);
        setIsPaused(true);
        toast.info("Upload paused — click Resume to continue");
        return;
      }
      if (err instanceof UploadAbortedError && err.reason === "cancelled") {
        return;
      }
      setIsUploading(false);
      setIsPaused(true);
      toast.error(
        `${getErrorMessage(err, "Upload interrupted")} — click Resume Upload to continue from ${latestProgressRef.current}%`,
      );
    }
  }

  const previewImage =
    thumbPreviewUrl ||
    resolveMediaUrl(activeSeries?.backdropUrl ?? activeSeries?.posterUrl) ||
    "";

  return (
    <>
      {(isUploading || isPaused) && (
        <EpisodeUploadProgressBanner
          isUploading={isUploading}
          isPaused={isPaused}
          uploadProgress={uploadProgress}
          chunkStatus={chunkStatus}
          onPause={handlePauseUpload}
          onResume={() => void handleUploadEpisode()}
          onCancel={() => void handleCancelUpload()}
        />
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          {/* 1. Target Series & Season */}
          <section className="rounded-2xl border border-border bg-card p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Tv className="h-4 w-4 text-primary" />
                <h2 className="font-bold text-foreground">
                  1. Series & Season
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setNewSeriesOpen(true)}
                  disabled={isUploading}
                >
                  <Plus className="h-3.5 w-3.5" /> New Series
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={openNewSeasonPanel}
                  disabled={isUploading || !activeSeries}
                >
                  <Plus className="h-3.5 w-3.5" /> New Season
                </Button>
              </div>
            </div>

            {loadingSeries ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Skeleton className="h-3.5 w-24 rounded-md" />
                  <Skeleton className="h-10 w-full rounded-xl" />
                </div>
                <div className="space-y-2">
                  <Skeleton className="h-3.5 w-24 rounded-md" />
                  <Skeleton className="h-10 w-full rounded-xl" />
                </div>
              </div>
            ) : seriesList.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border bg-muted/20 p-6 text-center">
                <p className="text-sm font-medium text-foreground">
                  No TV series yet
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Create your first series to start adding seasons and episodes.
                </p>
                <Button
                  size="sm"
                  className="mt-3"
                  onClick={() => setNewSeriesOpen(true)}
                >
                  <Plus className="h-4 w-4" /> Create Series
                </Button>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                    Select Series *
                  </label>
                  <select
                    value={activeSeries?.id ?? ""}
                    disabled={isUploading}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedSeriesId(nextId);
                      const nextSeries = seriesList.find(
                        (s) => s.id === nextId,
                      );
                      setSelectedSeasonId(nextSeries?.seasons[0]?.id ?? "");
                      setEpNumberOverride(null);
                    }}
                    className="w-full rounded-xl border border-border bg-input px-3.5 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
                  >
                    {seriesList.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title} ({s.seasons.length} season
                        {s.seasons.length !== 1 ? "s" : ""})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                    Select Season *
                  </label>
                  {seasons.length === 0 ? (
                    <button
                      type="button"
                      onClick={openNewSeasonPanel}
                      className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-primary/50 bg-primary/5 px-3.5 py-2.5 text-sm font-semibold text-primary hover:bg-primary/10"
                    >
                      <Plus className="h-4 w-4" /> Add Season 1
                    </button>
                  ) : (
                    <select
                      value={activeSeason?.id ?? ""}
                      disabled={isUploading}
                      onChange={(e) => {
                        setSelectedSeasonId(e.target.value);
                        setEpNumberOverride(null);
                      }}
                      className="w-full rounded-xl border border-border bg-input px-3.5 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
                    >
                      {seasons.map((sn) => (
                        <option key={sn.id} value={sn.id}>
                          S{sn.seasonNumber} — {sn.title} ({sn.episodes.length}{" "}
                          ep)
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
            )}

            {newSeasonOpen && activeSeries && (
              <InlineNewSeasonForm
                key={activeSeries.id}
                series={activeSeries}
                presets={presets}
                onCancel={() => setNewSeasonOpen(false)}
                onCreated={(created) => {
                  setSelectedSeriesId(activeSeries.id);
                  setSelectedSeasonId(created.id);
                  setEpNumberOverride(null);
                  setNewSeasonOpen(false);
                }}
              />
            )}
          </section>

          <EpisodeMediaSection
            videoInputRef={videoInputRef}
            thumbInputRef={thumbInputRef}
            videoFile={videoFile}
            thumbFile={thumbFile}
            isUploading={isUploading}
            onSelectVideo={handleSelectVideo}
            onSelectThumbnail={handleSelectThumbnail}
          />

          <EpisodeMetadataPricingSection
            epNumber={effectiveEpisodeNumber}
            onChangeEpNumber={setEpNumberOverride}
            epForm={epForm}
            setEpForm={setEpForm}
            activeSeason={activeSeason}
            presets={presets}
          />
        </div>

        <EpisodePreviewSidebar
          previewImage={previewImage}
          activeSeries={activeSeries}
          activeSeason={activeSeason}
          episodeNumber={effectiveEpisodeNumber}
          title={epForm.title}
          durationMinutes={epForm.durationMinutes}
          effectiveAccessMode={effectiveAccessMode}
          resolvedPrice={resolvedEpisodePrice()}
          effectiveUnlockHours={effectiveUnlockHours}
          settingSource={epForm.settingSource}
          isUploading={isUploading}
          isPaused={isPaused}
          onUpload={() => void handleUploadEpisode()}
        />
      </div>

      <CreateSeriesModal
        open={newSeriesOpen}
        presets={presets}
        onClose={() => setNewSeriesOpen(false)}
        onCreated={(created) => {
          setSelectedSeriesId(created.id);
          if (created.seasons[0]) {
            setSelectedSeasonId(created.seasons[0].id);
          }
          setEpNumberOverride(null);
          setNewSeriesOpen(false);
        }}
      />
    </>
  );
}
