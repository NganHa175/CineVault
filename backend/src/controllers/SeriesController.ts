import type { Request, Response } from "express";
import { SeriesService } from "../services/SeriesService";

function parsePositiveInt(raw: unknown): number | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 1 ? Math.trunc(n) : undefined;
}

export const SeriesController = {
  async list(req: Request, res: Response) {
    const result = await SeriesService.list({
      q: req.query.q?.toString(),
      genre: req.query.genre?.toString(),
      page: parsePositiveInt(req.query.page),
      limit: parsePositiveInt(req.query.limit),
    });
    res.json(result);
  },

  async episodeDetail(req: Request, res: Response) {
    const result = await SeriesService.episodeDetail(
      req.params.episodeId as string,
      req.user,
      req.hostname,
    );
    res.json(result);
  },

  async detail(req: Request, res: Response) {
    const result = await SeriesService.detail(
      req.params.id as string,
      req.user,
      req.hostname,
    );
    res.json(result);
  },
};
