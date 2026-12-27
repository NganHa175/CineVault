import { Router } from "express";
import { MovieController } from "../controllers/MovieController";
import { optionalAuth, requireAuth } from "../middlewares/auth";

const router = Router();

router.get("/", optionalAuth, MovieController.list);
router.get("/leaderboard", optionalAuth, MovieController.leaderboard);
router.get("/recommendations", requireAuth, MovieController.recommendations);
router.get("/:id/similar", optionalAuth, MovieController.similar);
router.get("/:id", optionalAuth, MovieController.detail);

export default router;
