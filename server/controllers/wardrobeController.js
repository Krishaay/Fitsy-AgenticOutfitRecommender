import WardrobeItem from "../models/WardrobeItem.js";
import { cloudinary } from "../config/cloudinary.js";
import { runIngestion } from "../services/ingestionService.js";
import { deriveSeasonsFromRange } from "../config/seasonMap.js";

// ADD ITEM (Async Ingestion Flow)
export const addItem = async (req, res) => {
  try {
    const { notes } = req.body; // type, color, occasion are NO LONGER submitted by frontend

    if (!req.file) {
      return res.status(400).json({ message: "Image required" });
    }

    // 1. Synchronous Cloudinary Upload (must happen BEFORE document creation)
    const b64 = Buffer.from(req.file.buffer).toString("base64");
    const dataURI = "data:" + req.file.mimetype + ";base64," + b64;

    const result = await cloudinary.uploader.upload(dataURI, {
      folder: "fitsy",
    });

    // 2. Create MongoDB Document with pending status
    const item = await WardrobeItem.create({
      user: req.user._id,
      imageUrl: result.secure_url,
      notes: notes || null,
      available: false,
      ingestion_status: "pending",
    });

    // 3. Trigger Async Ingestion Job in background
    // We pass the raw buffer so ingestionService doesn't have to download it from Cloudinary
    runIngestion(item._id.toString(), req.file.buffer, req.file.mimetype);

    // 4. Return immediately to frontend
    res.status(202).json({
      message: "Image uploaded, ingestion started.",
      item,
    });
  } catch (error) {
    console.error("Upload error:", error);
    res.status(500).json({ message: "Upload failed" });
  }
};

// GET ITEM STATUS (Polling endpoint for frontend)
export const getItemStatus = async (req, res) => {
  try {
    const item = await WardrobeItem.findOne({ _id: req.params.id, user: req.user._id }).lean();
    if (!item) return res.status(404).json({ message: "Item not found" });
    res.json({ ingestion_status: item.ingestion_status, available: item.available });
  } catch (err) {
    res.status(500).json({ message: "Server error" });
  }
};

// GET ITEMS
export const getItems = async (req, res) => {
  try {
    const { role } = req.query; // changed from type to role

    let filter = {
      user: req.user._id
    };

    if (role) filter.role = role;

    const items = await WardrobeItem.find(filter).sort({ createdAt: -1 });
    res.json(items);

  } catch (error) {
    res.status(500).json({ message: "Failed to fetch items" });
  }
};

// UPDATE ITEM - lets the user correct the temperature range the AI guessed
export const updateItem = async (req, res) => {
  try {
    const range = req.body?.temperatureRange;
    const valid =
      Array.isArray(range) &&
      range.length === 2 &&
      range.every((t) => Number.isFinite(t) && t >= -40 && t <= 60) &&
      range[0] <= range[1];

    if (!valid) {
      return res.status(400).json({
        message: "Enter two temperatures from -40 to 60 °C, lowest first.",
      });
    }

    const item = await WardrobeItem.findOneAndUpdate(
      { _id: req.params.id, user: req.user._id, ingestion_status: "complete" },
      {
        "wearability.temperature_range": range,
        "wearability.seasons": deriveSeasonsFromRange(range),
      },
      { returnDocument: "after" }
    );

    if (!item) return res.status(404).json({ message: "Item not found" });
    res.json(item);
  } catch (error) {
    console.error("Update error:", error.message);
    res.status(500).json({ message: "Update failed" });
  }
};

// DELETE ITEM
export const deleteItem = async (req, res) => {
  try {
    const item = await WardrobeItem.findById(req.params.id);

    if (!item) {
      return res.status(404).json({ message: "Item not found" });
    }

    if (item.user.toString() !== req.user._id.toString()) {
      return res.status(401).json({ message: "Not authorized" });
    }

    await item.deleteOne();
    res.json({ message: "Item removed" });
  } catch (error) {
    res.status(500).json({ message: "Delete failed" });
  }
};