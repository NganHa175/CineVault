import { Router } from "express";
import { AdminController } from "../controllers/AdminController";
import { requireAuth } from "../middlewares/auth";
import { requireAdmin } from "../middlewares/requireAdmin";
import { uploadMovieMedia, uploadSingleVideo } from "../middlewares/upload";

const router = Router();

router.use(requireAuth, requireAdmin);

router.get("/dashboard", AdminController.dashboard);
router.get("/content", AdminController.listContent);
router.post("/movies", AdminController.createMovie);
router.post("/movies/upload", uploadMovieMedia, AdminController.uploadMovie);
router.post("/movies/predict", AdminController.predictMovie);
router.post("/movies/:id/video", uploadSingleVideo, AdminController.uploadMovieVideo);
router.patch("/movies/:id", AdminController.updateMovie);
router.patch("/series/:id", AdminController.updateSeries);
router.patch("/seasons/:id", AdminController.updateSeason);
router.patch("/episodes/:id", AdminController.updateEpisode);

router.get("/pricing", AdminController.getPricing);
router.post("/pricing/presets", AdminController.createPreset);
router.patch("/pricing/presets/:id", AdminController.updatePreset);
router.delete("/pricing/presets/:id", AdminController.deletePreset);

router.get("/users", AdminController.listUsers);
router.patch("/users/:id/status", AdminController.updateUserStatus);

router.get("/transactions", AdminController.listTransactions);
router.post("/transactions/adjust", AdminController.adjustWallet);

export default router;
