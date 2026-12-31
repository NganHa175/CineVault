// SessionEventService — in-memory Server-Sent Events (SSE) hub for instant forced logout
// and immediate media-stream active-user cache invalidation when an admin locks an account.
import type { Response } from "express";
import { buildAccountLockedPayload } from "../utils/httpError";

const HEARTBEAT_INTERVAL_MS = 25_000;

interface SseClient {
  res: Response;
  heartbeat: ReturnType<typeof setInterval>;
}

const clientsByUser = new Map<string, Set<SseClient>>();

const USER_ACTIVE_CACHE_TTL_MS = 15_000;
const userActiveCache = new Map<string, { active: boolean; cachedAt: number }>();

export function getCachedUserActive(userId: string): boolean | undefined {
  const cached = userActiveCache.get(userId);
  if (!cached) return undefined;
  if (Date.now() - cached.cachedAt >= USER_ACTIVE_CACHE_TTL_MS) {
    userActiveCache.delete(userId);
    return undefined;
  }
  return cached.active;
}

export function setCachedUserActive(userId: string, active: boolean): void {
  if (userActiveCache.size > 5000) {
    userActiveCache.clear();
  }
  userActiveCache.set(userId, { active, cachedAt: Date.now() });
}

export function invalidateUserActiveCache(userId: string): void {
  userActiveCache.delete(userId);
}

export const SessionEventService = {
  /** Registers an authenticated SSE response stream for a user and cleans up on disconnect. */
  subscribe(userId: string, res: Response): void {
    res.status(200);
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    const heartbeat = setInterval(() => {
      if (res.writableEnded || res.destroyed) return;
      try {
        res.write(": ping\n\n");
      } catch {
        // Disconnect cleanup runs via res close/error handlers
      }
    }, HEARTBEAT_INTERVAL_MS);
    heartbeat.unref();

    const client: SseClient = { res, heartbeat };
    let group = clientsByUser.get(userId);
    if (!group) {
      group = new Set();
      clientsByUser.set(userId, group);
    }
    group.add(client);

    const cleanup = () => {
      clearInterval(heartbeat);
      const set = clientsByUser.get(userId);
      if (set) {
        set.delete(client);
        if (set.size === 0) {
          clientsByUser.delete(userId);
        }
      }
    };

    res.on("close", cleanup);
    res.on("error", cleanup);

    if (!res.writableEnded && !res.destroyed) {
      res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
    }
  },

  /** Immediately pushes a forced-logout event to all active browser sessions of a banned user. */
  notifyAccountLocked(userId: string, banReason?: string | null): number {
    invalidateUserActiveCache(userId);
    const group = clientsByUser.get(userId);
    if (!group || group.size === 0) return 0;

    const payload = buildAccountLockedPayload(banReason);
    const frame = `event: force_logout\ndata: ${JSON.stringify(payload)}\n\n`;
    const clients = Array.from(group);
    clientsByUser.delete(userId);

    let notified = 0;
    for (const client of clients) {
      clearInterval(client.heartbeat);
      if (!client.res.writableEnded && !client.res.destroyed) {
        try {
          client.res.write(frame);
          client.res.end();
          notified += 1;
        } catch {
          // Ignore already-closed sockets
        }
      }
    }
    return notified;
  },

  /** Closes all active SSE streams (used on graceful shutdown / test teardown). */
  closeAll(): void {
    for (const group of clientsByUser.values()) {
      for (const client of group) {
        clearInterval(client.heartbeat);
        if (!client.res.writableEnded && !client.res.destroyed) {
          try {
            client.res.end();
          } catch {
            // Ignore closed socket
          }
        }
      }
    }
    clientsByUser.clear();
  },
};
