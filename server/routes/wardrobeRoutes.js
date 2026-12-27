import express from "express";
import protect from "../middleware/authMiddleware.js";
import { uploadImage } from "../middleware/uploadMiddleware.js";
import {
  addItem,
  getItems,
  deleteItem,
  getItemStatus,
  updateItem,
} from "../controllers/wardrobeController.js";

const router = express.Router();

router.post("/", protect, uploadImage("image"), addItem);
router.get("/", protect, getItems);
router.get("/:id/status", protect, getItemStatus);
router.patch("/:id", protect, updateItem);
router.delete("/:id", protect, deleteItem);

export default router;