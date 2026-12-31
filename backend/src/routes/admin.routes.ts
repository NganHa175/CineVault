import express, { Router } from "express";
import { AdminController } from "../controllers/AdminController";
import { requireAuth } from "../middlewares/auth";
import { requireAdmin } from "../middlewares/requireAdmin";
import {
  uploadEpisodeMedia,
  uploadEpisodeThumbnail,
  uploadMovieArtwork,
  uploadMovieMedia,
  uploadSeriesMedia,
  uploadSingleVideo,
} from "../middlewares/upload";

const router = Router();
const rawChunkParser = express.raw({
  type: "application/octet-stream",
  limit: "25mb",
});

router.use(requireAuth, requireAdmin);

router.get("/dashboard", AdminController.dashboard);
router.get("/content", AdminController.listContent);
router.post("/uploads/init", AdminController.initChunkUpload);
router.put(
  "/uploads/:uploadId/chunks/:chunkIndex",
  rawChunkParser,
  AdminController.uploadChunk,
);
router.get("/uploads/:uploadId/status", AdminController.chunkUploadStatus);
router.post("/uploads/:uploadId/complete", AdminController.completeChunkUpload);
router.delete("/uploads/:uploadId", AdminController.cancelChunkUpload);

router.post("/movies", AdminController.createMovie);
router.post("/movies/upload", uploadMovieMedia, AdminController.uploadMovie);
router.post("/movies/predict", AdminController.predictMovie);
router.get("/imdb/lookup", AdminController.lookupImdb);
router.post("/movies/:id/video", uploadSingleVideo, AdminController.uploadMovieVideo);
router.patch("/movies/:id", uploadMovieArtwork, AdminController.updateMovie);
router.post("/series/upload", uploadSeriesMedia, AdminController.uploadSeries);
router.post("/series/:seriesId/seasons", AdminController.createSeason);
router.patch("/series/:id", AdminController.updateSeries);
router.post(
  "/seasons/:seasonId/episodes/upload",
  uploadEpisodeMedia,
  AdminController.uploadEpisode,
);
router.patch("/seasons/:id", AdminController.updateSeason);
router.patch(
  "/episodes/:id",
  uploadEpisodeThumbnail,
  AdminController.updateEpisode,
);

router.get("/pricing", AdminController.getPricing);
router.post("/pricing/presets", AdminController.createPreset);
router.patch("/pricing/presets/:id", AdminController.updatePreset);
router.delete("/pricing/presets/:id", AdminController.deletePreset);

router.get("/users", AdminController.listUsers);
router.patch("/users/:id/status", AdminController.updateUserStatus);

router.get("/transactions", AdminController.listTransactions);
router.post("/transactions/adjust", AdminController.adjustWallet);
router.post("/transactions/:id/refund", AdminController.refundTransaction);

export default router;
