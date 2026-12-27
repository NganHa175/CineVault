import type { Request, Response } from "express";
import { MovieService } from "../services/MovieService";
import { RecommendationService } from "../services/RecommendationService";

function parsePositiveInt(raw: unknown): number | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 1 ? Math.trunc(n) : undefined;
}

export const MovieController = {
  // GET /api/movies
  async list(req: Request, res: Response) {
    const result = await MovieService.list({
      q: req.query.q?.toString(),
      genre: req.query.genre?.toString(),
      sort: req.query.sort?.toString(),
      page: parsePositiveInt(req.query.page),
      limit: parsePositiveInt(req.query.limit),
      featured:
        req.query.featured === "true"
          ? true
          : req.query.featured === "false"
            ? false
            : undefined,
    });
    res.json(result);
  },

  // GET /api/movies/leaderboard?period=day|week|month|year|all&limit=20
  async leaderboard(req: Request, res: Response) {
    const rawPeriod = req.query.period?.toString().toLowerCase();
    const period =
      rawPeriod === "day" ||
      rawPeriod === "week" ||
      rawPeriod === "month" ||
      rawPeriod === "year" ||
      rawPeriod === "all"
        ? rawPeriod
        : "week";
    const limit = parsePositiveInt(req.query.limit) ?? 20;
    const result = await MovieService.leaderboard(period, limit);
    res.json(result);
  },

  // GET /api/movies/recommendations
  async recommendations(req: Request, res: Response) {
    const limit = parsePositiveInt(req.query.limit) ?? 10;
    const recommendations = await RecommendationService.getPersonalizedForUser(
      req.user!.userId,
      limit,
    );
    res.json({
      movies: recommendations.map((r) => r.movie),
      recommendations,
    });
  },

  // GET /api/movies/:id/similar
  async similar(req: Request, res: Response) {
    const limit = parsePositiveInt(req.query.limit) ?? 8;
    const similar = await RecommendationService.getSimilarMovies(
      req.params.id as string,
      limit,
    );
    res.json({
      movies: similar.map((s) => s.movie),
      similar,
    });
  },

  // GET /api/movies/:id
  async detail(req: Request, res: Response) {
    const result = await MovieService.detail(
      req.params.id as string,
      req.user,
      req.hostname,
    );
    res.json(result);
  },
};
