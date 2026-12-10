import { Router } from "express";
import { CollectionController } from "../controllers/CollectionController";
import { requireAuth } from "../middlewares/auth";

const router = Router();

router.use(requireAuth);

router.get("/favorites", CollectionController.listFavorites);
router.post("/favorites/toggle", CollectionController.toggleFavorite);
router.delete("/favorites/:id", CollectionController.removeFavorite);

router.get("/history", CollectionController.listHistory);
router.put("/history", CollectionController.upsertHistory);
router.delete("/history/:id", CollectionController.removeHistoryItem);
router.delete("/history", CollectionController.clearHistory);

export default router;
