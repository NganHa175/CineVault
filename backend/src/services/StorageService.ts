// StorageService — S3-compatible Object Storage layer (RustFS / MinIO / AWS S3 / Cloudflare R2)
// Supports streaming multipart uploads up to 25GB+ with constant memory and HTTP 206 Range streaming.
import fs from "node:fs";
import path from "node:path";
import type { Readable } from "node:stream";
import type { Request, Response } from "express";
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import { env } from "../config/env";

const PART_SIZE_BYTES = 16 * 1024 * 1024; // 16 MB S3 multipart chunk size
const UPLOAD_CONCURRENCY = 3;

let s3Client: S3Client | null = null;
let bucketEnsured = false;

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

  /** Ensure target S3 bucket exists (idempotent). */
  async ensureBucket(): Promise<void> {
    if (!this.isS3Enabled() || bucketEnsured) return;
    const client = getClient();
    try {
      await client.send(new HeadBucketCommand({ Bucket: env.S3_BUCKET }));
      bucketEnsured = true;
    } catch (err) {
      if (isNotFoundError(err)) {
        await client.send(new CreateBucketCommand({ Bucket: env.S3_BUCKET }));
        bucketEnsured = true;
        return;
      }
      throw err;
    }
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
    await getClient().send(
      new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: objectKey }),
    );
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

    const cacheControl = objectKey.startsWith("videos/")
      ? "private, no-store"
      : "public, max-age=86400";

    try {
      if (req.method === "HEAD") {
        const head = await client.send(
          new HeadObjectCommand({ Bucket: env.S3_BUCKET, Key: objectKey }),
        );
        res.status(200);
        res.setHeader("Accept-Ranges", "bytes");
        res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
        res.setHeader("Cache-Control", cacheControl);
        res.setHeader(
          "Content-Type",
          head.ContentType || getMimeTypeForFilename(objectKey),
        );
        if (head.ContentLength != null) {
          res.setHeader("Content-Length", String(head.ContentLength));
        }
        if (head.ETag) res.setHeader("ETag", head.ETag);
        res.end();
        return true;
      }

      const command = new GetObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: objectKey,
        ...(rangeHeader ? { Range: rangeHeader } : {}),
      });
      const data = await client.send(command);

      const isPartial = Boolean(rangeHeader && data.ContentRange);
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

      const bodyStream = data.Body as Readable | undefined;
      if (!bodyStream) {
        res.end();
        return true;
      }

      const cleanup = () => {
        if (!bodyStream.destroyed) {
          bodyStream.destroy();
        }
      };
      res.on("close", cleanup);
      bodyStream.on("error", () => {
        cleanup();
        if (!res.headersSent) {
          res.status(502).end();
        } else {
          res.end();
        }
      });

      bodyStream.pipe(res);
      return true;
    } catch (err) {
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
