import express from "express";
import protect from "../middleware/authMiddleware.js";
import upload from "../middleware/uploadMiddleware.js";
import {
  addItem,
  getItems,
  deleteItem,
  getItemStatus,
} from "../controllers/wardrobeController.js";

const router = express.Router();

router.post("/", protect, upload.single("image"), addItem);
router.get("/", protect, getItems);
router.get("/:id/status", protect, getItemStatus);
router.delete("/:id", protect, deleteItem);

export default router;