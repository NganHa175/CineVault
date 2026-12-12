import axios from "axios";
import { apiClient } from "@/services/apiClient";

export const CHUNK_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB per chunk

export interface ChunkUploadProgress {
  uploadId: string;
  phase: "uploading" | "retrying" | "assembling";
  percent: number;
  uploadedBytes: number;
  totalBytes: number;
  completedChunks: number;
  totalChunks: number;
  speedMBps: number;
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

function buildFingerprint(file: File): string {
  return `${file.name}::${file.size}::${file.lastModified}`;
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
    onProgress?: (progress: ChunkUploadProgress) => void;
    onSessionReady?: (uploadId: string) => void;
  } = {},
): Promise<{ uploadId: string; playbackUrl: string }> {
  const { signal, abortReasonRef, onProgress, onSessionReady } = options;

  const initRes = await apiClient.post<InitResponse>(
    "/admin/uploads/init",
    {
      fingerprint: buildFingerprint(file),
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

  const startedAt = performance.now();
  let newlySentBytes = 0;

  const emitProgress = (
    phase: ChunkUploadProgress["phase"],
    inFlightBytes = 0,
    extra?: { retryAttempt?: number; statusMessage?: string },
  ) => {
    const totalUploaded = Math.min(file.size, completedBytes + inFlightBytes);
    const elapsedSec = Math.max(0.2, (performance.now() - startedAt) / 1000);
    const speedMBps = (newlySentBytes + inFlightBytes) / (1024 * 1024) / elapsedSec;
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
      resumed,
      ...extra,
    });
  };

  emitProgress("uploading");

  const MAX_RETRIES = 6;
  const BACKOFF_MS = [1000, 2000, 4000, 8000, 12000, 15000];

  for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
    if (doneSet.has(chunkIndex)) continue;

    if (signal?.aborted) {
      throw new UploadAbortedError(
        abortReasonRef?.current ?? "paused",
        uploadId,
      );
    }

    const start = chunkIndex * chunkSize;
    const end = Math.min(file.size, start + chunkSize);
    const chunkBlob = file.slice(start, end);

    let uploaded = false;
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        if (attempt > 0) {
          emitProgress("retrying", 0, {
            retryAttempt: attempt,
            statusMessage:
              typeof navigator !== "undefined" && !navigator.onLine
                ? "Network offline — waiting to reconnect..."
                : `Connection lost on chunk ${chunkIndex + 1}/${totalChunks}. Retrying (${attempt}/${MAX_RETRIES})...`,
          });
          await waitForOnline(signal);
          await sleep(BACKOFF_MS[Math.min(attempt - 1, BACKOFF_MS.length - 1)]!, signal);
        }

        await apiClient.put(
          `/admin/uploads/${uploadId}/chunks/${chunkIndex}`,
          chunkBlob,
          {
            timeout: 0,
            signal,
            headers: { "Content-Type": "application/octet-stream" },
            onUploadProgress: (evt) => {
              emitProgress("uploading", evt.loaded);
            },
          },
        );

        doneSet.add(chunkIndex);
        completedBytes += chunkBlob.size;
        newlySentBytes += chunkBlob.size;
        emitProgress("uploading", 0);
        uploaded = true;
        break;
      } catch (err) {
        if (isAbortErr(err, signal)) {
          throw new UploadAbortedError(
            abortReasonRef?.current ?? "paused",
            uploadId,
          );
        }
        if (!isRetryableNetworkErr(err) || attempt === MAX_RETRIES) {
          throw err;
        }
      }
    }

    if (!uploaded) {
      throw new Error(
        `Failed to upload chunk ${chunkIndex + 1} after ${MAX_RETRIES} retries`,
      );
    }
  }

  emitProgress("assembling", 0, {
    statusMessage: "Assembling video & verifying 100% file integrity...",
  });

  const completeRes = await apiClient.post<{ playbackUrl: string }>(
    `/admin/uploads/${uploadId}/complete`,
    {},
    { timeout: 0 },
  );

  return { uploadId, playbackUrl: completeRes.data.playbackUrl };
}
