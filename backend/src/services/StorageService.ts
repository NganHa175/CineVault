// StorageService — S3-compatible Object Storage layer (RustFS / MinIO / AWS S3 / Cloudflare R2)
// Supports streaming multipart uploads up to 25GB+ with constant memory and HTTP 206 Range streaming.
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { pipeline, type Readable } from "node:stream";
import type { Request, Response } from "express";
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutBucketCorsCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { NodeHttpHandler } from "@smithy/node-http-handler";
import { env } from "../config/env";

const PART_SIZE_BYTES = 16 * 1024 * 1024; // 16 MB S3 multipart chunk size
const UPLOAD_CONCURRENCY = 3;
// Adaptive chunking for open-ended video Range requests ("bytes=X-"):
// - The very first request (start = 0) stays small so the moov atom / first frames
//   arrive quickly (fast time-to-first-frame with faststart MP4).
// - Later sequential reads use larger chunks so high-bitrate (1080p/4K) playback
//   needs far fewer S3 round-trips (each round-trip = extra TTFB + possible stall).
const INITIAL_RANGE_CHUNK_BYTES = 2 * 1024 * 1024; // 2 MB
const SEQUENTIAL_RANGE_CHUNK_BYTES = 16 * 1024 * 1024; // 16 MB

function resolveOpenRangeChunkBytes(start: number): number {
  return start === 0 ? INITIAL_RANGE_CHUNK_BYTES : SEQUENTIAL_RANGE_CHUNK_BYTES;
}

let s3Client: S3Client | null = null;
let presignS3Client: S3Client | null = null;
let bucketEnsured = false;

function isLoopbackHost(hostname: string | undefined): boolean {
  if (!hostname) return false;
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  return h === "localhost" || h === "127.0.0.1" || h === "::1";
}

function getPresignClient(): S3Client {
  if (!presignS3Client) {
    const endpoint = env.S3_PUBLIC_ENDPOINT || env.S3_ENDPOINT;
    presignS3Client = new S3Client({
      region: env.S3_REGION,
      ...(endpoint ? { endpoint } : {}),
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY,
        secretAccessKey: env.S3_SECRET_KEY,
      },
    });
  }
  return presignS3Client;
}

interface CachedObjectMeta {
  size: number;
  contentType: string;
  etag?: string | undefined;
  cachedAt: number;
}
const objectMetaCache = new Map<string, CachedObjectMeta>();
const META_CACHE_TTL_MS = 5 * 60 * 1000;
const META_CACHE_MAX_ENTRIES = 1000;
// De-duplicate concurrent HEAD requests for the same object (many viewers / parallel Range requests)
const inflightMetaRequests = new Map<string, Promise<CachedObjectMeta | null>>();

function rememberObjectMeta(objectKey: string, meta: CachedObjectMeta) {
  // Map preserves insertion order -> delete + set moves the key to the "most recent" end (LRU)
  objectMetaCache.delete(objectKey);
  objectMetaCache.set(objectKey, meta);
  while (objectMetaCache.size > META_CACHE_MAX_ENTRIES) {
    const oldestKey = objectMetaCache.keys().next().value;
    if (oldestKey === undefined) break;
    objectMetaCache.delete(oldestKey);
  }
}

async function getObjectMeta(
  client: S3Client,
  objectKey: string,
): Promise<CachedObjectMeta | null> {
  const cached = objectMetaCache.get(objectKey);
  if (cached && Date.now() - cached.cachedAt < META_CACHE_TTL_MS) {
    return cached;
  }
  const inflight = inflightMetaRequests.get(objectKey);
  if (inflight) return inflight;

  const request = (async () => {
    try {
      const head = await client.send(
        new HeadObjectCommand({ Bucket: env.S3_BUCKET, Key: objectKey }),
      );
      const meta: CachedObjectMeta = {
        size: head.ContentLength ?? 0,
        contentType: head.ContentType || getMimeTypeForFilename(objectKey),
        etag: head.ETag,
        cachedAt: Date.now(),
      };
      rememberObjectMeta(objectKey, meta);
      return meta;
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    } finally {
      inflightMetaRequests.delete(objectKey);
    }
  })();
  inflightMetaRequests.set(objectKey, request);
  return request;
}

function getClient(): S3Client {
  if (!s3Client) {
    s3Client = new S3Client({
      region: env.S3_REGION,
      ...(env.S3_ENDPOINT ? { endpoint: env.S3_ENDPOINT } : {}),
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY,
        secretAccessKey: env.S3_SECRET_KEY,
      },
      requestHandler: new NodeHttpHandler({
        httpAgent: new http.Agent({
          keepAlive: true,
          maxSockets: 256,
          maxFreeSockets: 32,
          keepAliveMsecs: 15_000,
        }),
        httpsAgent: new https.Agent({
          keepAlive: true,
          maxSockets: 256,
          maxFreeSockets: 32,
        }),
        connectionTimeout: 5_000,
        requestTimeout: 120_000,
      }),
    });
  }
  return s3Client;
}

export function getMimeTypeForFilename(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  switch (ext) {
    case ".mp4":
    case ".m4v":
      return "video/mp4";
    case ".mkv":
      return "video/x-matroska";
    case ".webm":
      return "video/webm";
    case ".mov":
      return "video/quicktime";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".png":
      return "image/png";
    case ".webp":
      return "image/webp";
    case ".gif":
      return "image/gif";
    default:
      return "application/octet-stream";
  }
}

function isNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as {
    name?: string;
    Code?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    e.$metadata?.httpStatusCode === 404 ||
    e.name === "NoSuchKey" ||
    e.name === "NotFound" ||
    e.Code === "NoSuchKey" ||
    e.Code === "NotFound"
  );
}

function isRangeNotSatisfiableError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as {
    name?: string;
    Code?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    e.$metadata?.httpStatusCode === 416 ||
    e.name === "InvalidRange" ||
    e.Code === "InvalidRange"
  );
}

export const StorageService = {
  isS3Enabled(): boolean {
    return env.STORAGE_DRIVER === "s3";
  },

  getBucket(): string {
    return env.S3_BUCKET;
  },

  getEndpoint(): string {
    return env.S3_ENDPOINT;
  },

  /** Ensure target S3 bucket exists and has CORS enabled (idempotent). */
  async ensureBucket(): Promise<void> {
    if (!this.isS3Enabled() || bucketEnsured) return;
    const client = getClient();
    try {
      await client.send(new HeadBucketCommand({ Bucket: env.S3_BUCKET }));
    } catch (err) {
      if (isNotFoundError(err)) {
        await client.send(new CreateBucketCommand({ Bucket: env.S3_BUCKET }));
      } else {
        throw err;
      }
    }

    // Best-effort CORS setup so direct browser Pre-signed URLs & future HLS/subtitles work cleanly
    await client
      .send(
        new PutBucketCorsCommand({
          Bucket: env.S3_BUCKET,
          CORSConfiguration: {
            CORSRules: [
              {
                AllowedHeaders: ["*"],
                AllowedMethods: ["GET", "HEAD"],
                AllowedOrigins: ["*"],
                ExposeHeaders: [
                  "Accept-Ranges",
                  "Content-Length",
                  "Content-Range",
                  "Content-Type",
                  "ETag",
                ],
                MaxAgeSeconds: 3600,
              },
            ],
          },
        }),
      )
      .catch(() => undefined);

    bucketEnsured = true;
  },

  /**
   * Stream a local file into S3-compatible object storage via multipart upload.
   * Safe for 10GB-25GB videos (constant memory footprint).
   */
  async uploadFile(
    localPath: string,
    objectKey: string,
    contentType?: string,
  ): Promise<void> {
    if (!this.isS3Enabled()) return;
    await this.ensureBucket();

    const resolvedContentType =
      contentType ?? getMimeTypeForFilename(objectKey);
    const stream = fs.createReadStream(localPath);

    const uploader = new Upload({
      client: getClient(),
      params: {
        Bucket: env.S3_BUCKET,
        Key: objectKey,
        Body: stream,
        ContentType: resolvedContentType,
      },
      queueSize: UPLOAD_CONCURRENCY,
      partSize: PART_SIZE_BYTES,
      leavePartsOnError: false,
    });

    await uploader.done();
    objectMetaCache.delete(objectKey);
  },

  async objectExists(objectKey: string): Promise<boolean> {
    if (!this.isS3Enabled()) return false;
    try {
      await getClient().send(
        new HeadObjectCommand({ Bucket: env.S3_BUCKET, Key: objectKey }),
      );
      return true;
    } catch (err) {
      if (isNotFoundError(err)) return false;
      throw err;
    }
  },

  async deleteObject(objectKey: string): Promise<void> {
    if (!this.isS3Enabled()) return;
    objectMetaCache.delete(objectKey);
    await getClient().send(
      new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: objectKey }),
    );
  },

  /**
   * Decides whether the browser can stream directly from S3/RustFS/R2 via Pre-signed URL
   * (zero video bytes through Node.js — scales to 10,000+ concurrent viewers).
   * In "auto" mode, automatically falls back to Express proxy if a remote client (e.g. Cloudflare Tunnel)
   * cannot reach a localhost-only S3 endpoint.
   */
  shouldUsePresignedUrl(reqHostname?: string): boolean {
    if (!this.isS3Enabled()) return false;
    if (env.STREAM_MODE === "proxy") return false;
    if (env.STREAM_MODE === "presigned") return true;

    const effectiveEndpoint = env.S3_PUBLIC_ENDPOINT || env.S3_ENDPOINT;
    if (!effectiveEndpoint) return false;

    try {
      const s3Host = new URL(effectiveEndpoint).hostname;
      if (!isLoopbackHost(s3Host)) {
        // Public S3 / Cloudflare R2 / CDN endpoint — always stream directly
        return true;
      }
      // Localhost RustFS/MinIO — use direct Pre-signed URL when viewer is also local
      return isLoopbackHost(reqHostname);
    } catch {
      return false;
    }
  },

  /**
   * Generates a short-lived S3 SigV4 Pre-signed GET URL so browsers stream HTTP 206 chunks
   * straight from Object Storage / CDN without passing media payload through Node.js.
   * Returns null if the object is not in S3 (allowing transparent local-disk fallback).
   */
  async getPresignedGetUrl(
    objectKey: string,
    expiresInSeconds = env.MEDIA_TOKEN_TTL_SECONDS,
  ): Promise<string | null> {
    if (!this.isS3Enabled()) return null;
    const meta = await getObjectMeta(getClient(), objectKey);
    if (!meta) return null;

    const command = new GetObjectCommand({
      Bucket: env.S3_BUCKET,
      Key: objectKey,
    });
    return getSignedUrl(getPresignClient(), command, {
      expiresIn: expiresInSeconds,
    });
  },

  /**
   * Stream an object from S3/RustFS/MinIO to Express with full HTTP 206 Range support.
   * Returns true if handled, false if object was not found in S3 (allows local fallback).
   */
  async streamToResponse(
    objectKey: string,
    req: Request,
    res: Response,
  ): Promise<boolean> {
    if (!this.isS3Enabled()) return false;

    const client = getClient();
    const rangeHeader =
      typeof req.headers.range === "string" ? req.headers.range : undefined;

    // Use "private, max-age=3600" for videos: blocks shared proxy/CDN caching while
    // allowing the viewer's own browser media buffer to cache Range segments smoothly.
    const cacheControl = objectKey.startsWith("videos/")
      ? "private, max-age=3600"
      : "public, max-age=86400";

    try {
      if (req.method === "HEAD") {
        const meta = await getObjectMeta(client, objectKey);
        if (!meta) return false;
        res.status(200);
        res.setHeader("Accept-Ranges", "bytes");
        res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
        res.setHeader("Cache-Control", cacheControl);
        res.setHeader("Content-Type", meta.contentType);
        res.setHeader("Content-Length", String(meta.size));
        if (meta.etag) res.setHeader("ETag", meta.etag);
        res.end();
        return true;
      }

      // Cap open-ended video Range requests ("bytes=start-") to adaptive chunks so S3 streams
      // finish quickly without holding multi-GB backpressured sockets open.
      let effectiveRange = rangeHeader;
      if (objectKey.startsWith("videos/") && rangeHeader) {
        const openRangeMatch = /^bytes=(\d+)-$/i.exec(rangeHeader.trim());
        if (openRangeMatch?.[1]) {
          const meta = await getObjectMeta(client, objectKey);
          if (!meta) return false;
          if (meta.size > 0) {
            const start = Number(openRangeMatch[1]);
            if (start >= meta.size) {
              res.status(416);
              res.setHeader("Content-Range", `bytes */${meta.size}`);
              res.end();
              return true;
            }
            const end = Math.min(
              meta.size - 1,
              start + resolveOpenRangeChunkBytes(start) - 1,
            );
            effectiveRange = `bytes=${start}-${end}`;
          }
        }
      }

      const abortController = new AbortController();
      const abortUpstream = () => {
        if (!abortController.signal.aborted) {
          abortController.abort();
        }
      };
      req.on("aborted", abortUpstream);
      res.on("close", () => {
        if (!res.writableEnded) {
          abortUpstream();
        }
      });

      const command = new GetObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: objectKey,
        ...(effectiveRange ? { Range: effectiveRange } : {}),
      });
      const data = await client.send(command, {
        abortSignal: abortController.signal,
      });

      const bodyStream = data.Body as Readable | undefined;
      if (abortController.signal.aborted || res.destroyed) {
        if (bodyStream && !bodyStream.destroyed) bodyStream.destroy();
        return true;
      }

      const isPartial = Boolean(effectiveRange && data.ContentRange);
      res.status(isPartial ? 206 : 200);
      res.setHeader("Accept-Ranges", "bytes");
      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
      res.setHeader("Cache-Control", cacheControl);
      res.setHeader(
        "Content-Type",
        data.ContentType || getMimeTypeForFilename(objectKey),
      );
      if (data.ContentLength != null) {
        res.setHeader("Content-Length", String(data.ContentLength));
      }
      if (data.ContentRange) {
        res.setHeader("Content-Range", data.ContentRange);
      }
      if (data.ETag) {
        res.setHeader("ETag", data.ETag);
      }

      if (!bodyStream) {
        res.end();
        return true;
      }

      abortController.signal.addEventListener(
        "abort",
        () => {
          if (!bodyStream.destroyed) {
            bodyStream.destroy();
          }
        },
        { once: true },
      );

      pipeline(bodyStream, res, () => {
        // Stream completed or client aborted (normal during HTML5 video scrubbing)
      });
      return true;
    } catch (err) {
      if (
        err instanceof Error &&
        (err.name === "AbortError" || err.name === "CanceledError")
      ) {
        return true;
      }
      if (isNotFoundError(err)) {
        return false;
      }
      if (isRangeNotSatisfiableError(err)) {
        res.status(416).end();
        return true;
      }
      throw err;
    }
  },
};
