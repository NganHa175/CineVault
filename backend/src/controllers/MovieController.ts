import type { Request, Response } from "express";
import { MovieService } from "../services/MovieService";
import { RecommendationService } from "../services/RecommendationService";

export const MovieController = {
  // GET /api/movies
  async list(req: Request, res: Response) {
    const result = await MovieService.list({
      q: req.query.q?.toString(),
      genre: req.query.genre?.toString(),
      sort: req.query.sort?.toString(),
      page: req.query.page ? Number(req.query.page) : undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
      featured:
        req.query.featured === "true"
          ? true
          : req.query.featured === "false"
            ? false
            : undefined,
    });
    res.json(result);
  },

  // GET /api/movies/recommendations
  async recommendations(req: Request, res: Response) {
    const limit = req.query.limit ? Number(req.query.limit) : 10;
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
    const limit = req.query.limit ? Number(req.query.limit) : 8;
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
    );
    res.json(result);
  },
};
