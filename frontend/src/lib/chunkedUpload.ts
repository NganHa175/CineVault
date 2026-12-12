import axios from "axios";
import { apiClient } from "@/services/apiClient";

export const CHUNK_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB per chunk
export const DEFAULT_CONCURRENCY = 3; // 3 parallel chunks (30 MB in flight)

export interface ChunkUploadProgress {
  uploadId: string;
  phase: "uploading" | "retrying" | "assembling";
  percent: number;
  uploadedBytes: number;
  totalBytes: number;
  completedChunks: number;
  totalChunks: number;
  speedMBps: number;
  etaSeconds: number | null;
  resumed: boolean;
  retryAttempt?: number;
  statusMessage?: string;
}

export class UploadAbortedError extends Error {
  reason: "paused" | "cancelled";
  uploadId?: string;
  constructor(reason: "paused" | "cancelled", uploadId?: string) {
    super(reason === "paused" ? "Upload paused" : "Upload cancelled");
    this.name = "UploadAbortedError";
    this.reason = reason;
    this.uploadId = uploadId;
  }
}

interface InitResponse {
  uploadId: string;
  chunkSize: number;
  totalChunks: number;
  uploadedChunks: number[];
  resumed: boolean;
}

export function buildFileFingerprint(file: File): string {
  return `${file.name}::${file.size}::${file.lastModified}`;
}

export function formatEta(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) return "";
  const s = Math.ceil(seconds);
  if (s < 60) return `~${s}s left`;
  const mins = Math.floor(s / 60);
  const remS = s % 60;
  if (mins < 60) return `~${mins}m ${remS}s left`;
  const hrs = Math.floor(mins / 60);
  const remM = mins % 60;
  return `~${hrs}h ${remM}m left`;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("Aborted"));
      return;
    }
    const id = window.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(id);
      reject(new Error("Aborted"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function waitForOnline(signal?: AbortSignal): Promise<void> {
  if (typeof navigator === "undefined" || navigator.onLine) {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      window.removeEventListener("online", onOnline);
      signal?.removeEventListener("abort", onAbort);
    };
    const onOnline = () => {
      cleanup();
      resolve();
    };
    const onAbort = () => {
      cleanup();
      reject(new Error("Aborted"));
    };
    window.addEventListener("online", onOnline);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function isAbortErr(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  if (axios.isCancel(err)) return true;
  if (axios.isAxiosError(err) && err.code === "ERR_CANCELED") return true;
  return false;
}

function isRetryableNetworkErr(err: unknown): boolean {
  if (!axios.isAxiosError(err)) return true;
  if (!err.response) return true; // network dropped / ECONNRESET / offline
  const status = err.response.status;
  return status >= 500 || status === 408 || status === 429;
}

export async function cancelChunkUploadSession(uploadId: string): Promise<void> {
  await apiClient.delete(`/admin/uploads/${uploadId}`);
}

export async function uploadVideoInChunks(
  file: File,
  options: {
    signal?: AbortSignal;
    abortReasonRef?: { current: "paused" | "cancelled" };
    concurrency?: number;
    onProgress?: (progress: ChunkUploadProgress) => void;
    onSessionReady?: (uploadId: string) => void;
  } = {},
): Promise<{ uploadId: string; playbackUrl: string; faststarted?: boolean }> {
  const {
    signal,
    abortReasonRef,
    concurrency = DEFAULT_CONCURRENCY,
    onProgress,
    onSessionReady,
  } = options;

  const initRes = await apiClient.post<InitResponse>(
    "/admin/uploads/init",
    {
      fingerprint: buildFileFingerprint(file),
      fileName: file.name,
      fileSize: file.size,
      chunkSize: CHUNK_SIZE_BYTES,
    },
    { signal },
  );

  const { uploadId, chunkSize, totalChunks, uploadedChunks, resumed } =
    initRes.data;
  onSessionReady?.(uploadId);

  const doneSet = new Set<number>(uploadedChunks);
  const calcChunkLength = (idx: number) => {
    const start = idx * chunkSize;
    return Math.min(chunkSize, file.size - start);
  };

  let completedBytes = 0;
  for (const idx of doneSet) {
    completedBytes += calcChunkLength(idx);
  }

  const inFlightBytesByChunk = new Map<number, number>();
  const startedAt = performance.now();
  let newlySentBytes = 0;

  const emitProgress = (
    phase: ChunkUploadProgress["phase"],
    extra?: { retryAttempt?: number; statusMessage?: string },
  ) => {
    let inFlightTotal = 0;
    for (const bytes of inFlightBytesByChunk.values()) {
      inFlightTotal += bytes;
    }

    const totalUploaded = Math.min(file.size, completedBytes + inFlightTotal);
    const elapsedSec = Math.max(0.25, (performance.now() - startedAt) / 1000);
    const bytesPerSec = (newlySentBytes + inFlightTotal) / elapsedSec;
    const speedMBps = bytesPerSec / (1024 * 1024);
    const remainingBytes = Math.max(0, file.size - totalUploaded);
    const etaSeconds =
      phase === "uploading" && bytesPerSec > 1024
        ? remainingBytes / bytesPerSec
        : null;

    const rawPct = file.size > 0 ? (totalUploaded / file.size) * 100 : 100;
    const percent =
      phase === "assembling"
        ? 99
        : Math.min(98, Math.max(1, Math.round(rawPct)));

    onProgress?.({
      uploadId,
      phase,
      percent,
      uploadedBytes: totalUploaded,
      totalBytes: file.size,
      completedChunks: doneSet.size,
      totalChunks,
      speedMBps: Number(speedMBps.toFixed(1)),
      etaSeconds,
      resumed,
      ...extra,
    });
  };

  emitProgress("uploading");

  const pendingIndices: number[] = [];
  for (let i = 0; i < totalChunks; i++) {
    if (!doneSet.has(i)) pendingIndices.push(i);
  }

  const MAX_RETRIES = 6;
  const BACKOFF_MS = [1000, 2000, 4000, 8000, 12000, 15000];

  // Linked internal controller so if one worker hits a fatal error, sibling workers stop immediately
  const poolController = new AbortController();
  const forwardAbort = () => poolController.abort();
  signal?.addEventListener("abort", forwardAbort, { once: true });
  if (signal?.aborted) poolController.abort();

  let cursor = 0;
  let fatalError: unknown = null;

  async function uploadSingleChunk(chunkIndex: number): Promise<void> {
    const start = chunkIndex * chunkSize;
    const end = Math.min(file.size, start + chunkSize);
    const chunkBlob = file.slice(start, end);

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      if (poolController.signal.aborted) {
        if (signal?.aborted) {
          throw new UploadAbortedError(
            abortReasonRef?.current ?? "paused",
            uploadId,
          );
        }
        return;
      }

      try {
        if (attempt > 0) {
          inFlightBytesByChunk.delete(chunkIndex);
          emitProgress("retrying", {
            retryAttempt: attempt,
            statusMessage:
              typeof navigator !== "undefined" && !navigator.onLine
                ? "Network offline — waiting to reconnect..."
                : `Connection lost on chunk ${chunkIndex + 1}/${totalChunks}. Retrying (${attempt}/${MAX_RETRIES})...`,
          });
          await waitForOnline(poolController.signal);
          await sleep(
            BACKOFF_MS[Math.min(attempt - 1, BACKOFF_MS.length - 1)]!,
            poolController.signal,
          );
        }

        await apiClient.put(
          `/admin/uploads/${uploadId}/chunks/${chunkIndex}`,
          chunkBlob,
          {
            timeout: 0,
            signal: poolController.signal,
            headers: { "Content-Type": "application/octet-stream" },
            onUploadProgress: (evt) => {
              inFlightBytesByChunk.set(
                chunkIndex,
                Math.min(chunkBlob.size, evt.loaded),
              );
              emitProgress("uploading");
            },
          },
        );

        inFlightBytesByChunk.delete(chunkIndex);
        doneSet.add(chunkIndex);
        completedBytes += chunkBlob.size;
        newlySentBytes += chunkBlob.size;
        emitProgress("uploading");
        return;
      } catch (err) {
        inFlightBytesByChunk.delete(chunkIndex);
        if (isAbortErr(err, signal)) {
          throw new UploadAbortedError(
            abortReasonRef?.current ?? "paused",
            uploadId,
          );
        }
        if (poolController.signal.aborted) {
          return;
        }
        if (!isRetryableNetworkErr(err) || attempt === MAX_RETRIES) {
          throw err;
        }
      }
    }

    throw new Error(
      `Failed to upload chunk ${chunkIndex + 1} after ${MAX_RETRIES} retries`,
    );
  }

  async function worker() {
    while (cursor < pendingIndices.length) {
      if (fatalError || poolController.signal.aborted) return;
      const chunkIndex = pendingIndices[cursor++]!;
      try {
        await uploadSingleChunk(chunkIndex);
      } catch (err) {
        if (!fatalError) {
          fatalError = err;
          poolController.abort();
        }
        return;
      }
    }
  }

  try {
    const workerCount = Math.min(
      Math.max(1, concurrency),
      Math.max(1, pendingIndices.length),
    );
    if (pendingIndices.length > 0) {
      await Promise.all(Array.from({ length: workerCount }, () => worker()));
    }
  } finally {
    signal?.removeEventListener("abort", forwardAbort);
  }

  if (fatalError) {
    throw fatalError;
  }
  if (signal?.aborted) {
    throw new UploadAbortedError(
      abortReasonRef?.current ?? "paused",
      uploadId,
    );
  }

  emitProgress("assembling", {
    statusMessage: "Finalizing video & verifying 100% file integrity...",
  });

  const completeRes = await apiClient.post<{
    playbackUrl: string;
    faststarted?: boolean;
  }>(`/admin/uploads/${uploadId}/complete`, {}, { timeout: 0 });

  return {
    uploadId,
    playbackUrl: completeRes.data.playbackUrl,
    faststarted: completeRes.data.faststarted,
  };
}
