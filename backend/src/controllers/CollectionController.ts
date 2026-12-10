import type { Request, Response } from "express";
import { z } from "zod";
import { CollectionService } from "../services/CollectionService";
import { parse } from "../utils/validate";

const toggleFavoriteSchema = z.object({
  contentType: z.enum(["MOVIE", "SERIES"]),
  contentId: z.string().trim().min(1),
});

const upsertHistorySchema = z.object({
  contentType: z.enum(["MOVIE", "EPISODE"]),
  contentId: z.string().trim().min(1),
  progressSeconds: z.number().min(0),
  totalSeconds: z.number().min(0),
});

export const CollectionController = {
  async listFavorites(req: Request, res: Response) {
    const result = await CollectionService.listFavorites(req.user!.userId);
    res.json(result);
  },

  async toggleFavorite(req: Request, res: Response) {
    const data = parse(toggleFavoriteSchema, req.body);
    const result = await CollectionService.toggleFavorite(req.user!.userId, data);
    res.json(result);
  },

  async removeFavorite(req: Request, res: Response) {
    await CollectionService.removeFavorite(
      req.user!.userId,
      req.params.id as string,
    );
    res.json({ message: "Removed from favorites" });
  },

  async listHistory(req: Request, res: Response) {
    const result = await CollectionService.listHistory(req.user!.userId);
    res.json(result);
  },

  async upsertHistory(req: Request, res: Response) {
    const data = parse(upsertHistorySchema, req.body);
    await CollectionService.upsertHistory(req.user!.userId, data);
    res.json({ message: "Watch progress saved" });
  },

  async removeHistoryItem(req: Request, res: Response) {
    await CollectionService.removeHistoryItem(
      req.user!.userId,
      req.params.id as string,
    );
    res.json({ message: "History item removed" });
  },

  async clearHistory(req: Request, res: Response) {
    await CollectionService.clearHistory(req.user!.userId);
    res.json({ message: "Watch history cleared" });
  },
};
