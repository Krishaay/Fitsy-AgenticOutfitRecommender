import mongoose from "mongoose";

const outfitHistorySchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    // Flexible list — supports one-piece (dress + shoes), outerwear, etc.
    // No rigid top/bottom/shoes slots.
    item_ids: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "WardrobeItem",
        required: true,
      },
    ],

    // role → item ObjectId map (e.g. { "top": "...", "shoes": "..." })
    // Stored as a plain object; role names match WardrobeItem.role enum.
    roles: {
      type: Map,
      of: mongoose.Schema.Types.ObjectId,
    },

    confidence_score: {
      type: Number,
      default: null,
    },

    occasion: {
      type: String,
      default: null,
    },

    explanation: {
      type: String,
      default: null,
    },

    isFavorite: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

export default mongoose.model("OutfitHistory", outfitHistorySchema);