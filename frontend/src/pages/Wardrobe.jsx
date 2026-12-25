import { useEffect, useState, useCallback } from "react";
import Layout from "../components/Layout";
import "./css/wardrobe.css";
import { apiFetch } from "../utils/apiFetch";

// ─── Helpers ────────────────────────────────────────────────────────────────

const GARMENT_OVERRIDES = {
  tshirt: "T-shirt",
  "t-shirt": "T-shirt",
  tee: "T-shirt",
  jeans: "Jeans",
  hoodie: "Hoodie",
  sweatshirt: "Sweatshirt",
  blazer: "Blazer",
  trousers: "Trousers",
  shorts: "Shorts",
  skirt: "Skirt",
  dress: "Dress",
  jumpsuit: "Jumpsuit",
  sneakers: "Sneakers",
  boots: "Boots",
  loafers: "Loafers",
  sandals: "Sandals",
  heels: "Heels",
  coat: "Coat",
  jacket: "Jacket",
  cardigan: "Cardigan",
  vest: "Vest",
  leggings: "Leggings",
  chinos: "Chinos",
  polo: "Polo",
  shirt: "Shirt",
  blouse: "Blouse",
  top: "Top",
  tank: "Tank top",
};

function humanizeGarmentType(raw) {
  if (!raw) return "Garment";
  const normalized = raw.toLowerCase().replace(/_/g, " ").trim();
  const key = normalized.replace(/\s+/g, "");
  if (GARMENT_OVERRIDES[key]) return GARMENT_OVERRIDES[key];
  if (GARMENT_OVERRIDES[normalized]) return GARMENT_OVERRIDES[normalized];
  // Sentence-case fallback
  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}

function humanizeRole(role) {
  if (!role) return "";
  const map = {
    top: "Top",
    bottom: "Bottom",
    shoes: "Shoes",
    accessory: "Accessory",
    outerwear: "Outerwear",
    "one-piece": "One-piece",
  };
  return map[role] || (role.charAt(0).toUpperCase() + role.slice(1));
}

// ─── Sub-components ──────────────────────────────────────────────────────────

function SkeletonCard() {
  return (
    <div className="wardrobe-card wardrobe-card--skeleton" aria-label="Analyzing…">
      <div className="card-image-wrap card-image-wrap--skeleton">
        <div className="skeleton-shimmer" />
      </div>
      <div className="card-body card-body--skeleton">
        <div className="skeleton-line skeleton-line--long" />
        <div className="skeleton-line skeleton-line--short" />
      </div>
    </div>
  );
}

function FailedCard({ item, onDelete }) {
  return (
    <div className="wardrobe-card wardrobe-card--failed" aria-label="Analysis failed">
      <div className="card-image-wrap card-image-wrap--failed">
        <span className="failed-icon">⚠</span>
        <p className="failed-reason">
          {item.ingestion_error || "Analysis failed"}
        </p>
      </div>
      <div className="card-body">
        <p className="card-type">Upload failed</p>
        <p className="card-note card-note--muted">No retry endpoint available.</p>
        <button
          className="delete-icon-btn delete-icon-btn--visible"
          onClick={() => onDelete(item._id)}
          title="Delete"
          aria-label="Delete failed item"
        >
          🗑
        </button>
      </div>
    </div>
  );
}

function WardrobeCard({ item, onDelete }) {
  const [confirmDelete, setConfirmDelete] = useState(false);

  const handleDeleteClick = () => {
    if (confirmDelete) {
      onDelete(item._id);
    } else {
      setConfirmDelete(true);
    }
  };

  const cancelDelete = () => setConfirmDelete(false);

  const colorHex = item.visual?.dominant_color?.hex || null;
  const colorName = item.visual?.dominant_color?.name || null;
  const displayType = humanizeGarmentType(item.garment_type);
  const displayRole = humanizeRole(item.role);

  return (
    <div className="wardrobe-card">
      {/* Image tile */}
      <div className="card-image-wrap">
        <img
          src={item.imageUrl}
          alt={displayType}
          className="card-image"
          loading="lazy"
        />
        {/* Delete button — top-right corner */}
        {confirmDelete ? (
          <div className="delete-confirm-overlay">
            <span className="delete-confirm-text">Remove?</span>
            <button
              className="delete-confirm-yes"
              onClick={handleDeleteClick}
              aria-label="Confirm delete"
            >
              Yes
            </button>
            <button
              className="delete-confirm-no"
              onClick={cancelDelete}
              aria-label="Cancel delete"
            >
              No
            </button>
          </div>
        ) : (
          <button
            className="delete-icon-btn"
            onClick={handleDeleteClick}
            title="Remove item"
            aria-label="Delete item"
          >
            🗑
          </button>
        )}
      </div>

      {/* Text block */}
      <div className="card-body">
        {/* Line 1: humanized garment type */}
        <p className="card-type" title={displayType}>{displayType}</p>

        {/* Line 2: swatch + color name + role */}
        <div className="card-meta">
          {colorHex && (
            <span
              className="color-swatch"
              style={{ background: colorHex }}
              title={colorName || colorHex}
              aria-label={`Color: ${colorName || colorHex}`}
            />
          )}
          <span className="card-color-name" title={colorName || ""}>
            {colorName || "—"}
          </span>
          {displayRole && (
            <span className="card-role-pill">{displayRole}</span>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Main page ───────────────────────────────────────────────────────────────

const ROLE_ORDER = ["top", "bottom", "shoes", "outerwear", "accessory", "one-piece"];

export default function Wardrobe() {
  const [allItems, setAllItems] = useState([]);
  const [activeCategory, setActiveCategory] = useState("top");

  const categories = ["top", "bottom", "shoes", "accessory", "outerwear", "one-piece"];

  // Fetch all items for the active role (including pending/failed so we can show states)
  const fetchItems = useCallback(async () => {
    try {
      const response = await apiFetch(`/api/wardrobe?role=${activeCategory}`);
      const data = await response.json();
      if (response.ok) {
        setAllItems(data); // keep all statuses; render handles each
      } else {
        console.error(data.message);
      }
    } catch {
      console.error("Failed to fetch wardrobe");
    }
  }, [activeCategory]);

  useEffect(() => {
    fetchItems();
  }, [fetchItems]);

  // Poll for any pending items until they resolve
  useEffect(() => {
    const hasPending = allItems.some((i) => i.ingestion_status === "pending");
    if (!hasPending) return;

    const interval = setInterval(async () => {
      const pending = allItems.filter((i) => i.ingestion_status === "pending");
      for (const item of pending) {
        try {
          const res = await apiFetch(`/api/wardrobe/${item._id}/status`);
          const statusData = await res.json();
          if (
            statusData.ingestion_status === "complete" ||
            statusData.ingestion_status === "failed"
          ) {
            // Refresh full list once any item settles
            fetchItems();
            return;
          }
        } catch {
          // ignore transient polling errors
        }
      }
    }, 2500);

    return () => clearInterval(interval);
  }, [allItems, fetchItems]);

  const deleteItem = async (id) => {
    try {
      await apiFetch(`/api/wardrobe/${id}`, { method: "DELETE" });
      setAllItems((prev) => prev.filter((item) => item._id !== id));
    } catch {
      console.error("Delete failed");
    }
  };

  // Partition items by ingestion state
  const availableItems = allItems.filter((i) => i.ingestion_status === "complete" && i.available);
  const pendingItems   = allItems.filter((i) => i.ingestion_status === "pending");
  const failedItems    = allItems.filter((i) => i.ingestion_status === "failed");
  const totalVisible   = availableItems.length + pendingItems.length + failedItems.length;

  return (
    <Layout>
      <div className="wardrobe-container">
        <h1 className="wardrobe-title">Your Wardrobe</h1>

        {/* Category tabs */}
        <div className="category-tabs" role="tablist">
          {categories.map((category) => (
            <button
              key={category}
              role="tab"
              aria-selected={activeCategory === category}
              className={`tab-btn ${activeCategory === category ? "active" : ""}`}
              onClick={() => setActiveCategory(category)}
            >
              {humanizeRole(category)}
            </button>
          ))}
        </div>

        {/* Grid */}
        <div className="wardrobe-grid">
          {totalVisible === 0 ? (
            <p className="empty-state">
              No {humanizeRole(activeCategory).toLowerCase()} items yet.
            </p>
          ) : (
            <>
              {/* Pending skeleton tiles */}
              {pendingItems.map((item) => (
                <SkeletonCard key={item._id} />
              ))}

              {/* Failed tiles */}
              {failedItems.map((item) => (
                <FailedCard key={item._id} item={item} onDelete={deleteItem} />
              ))}

              {/* Available items */}
              {availableItems.map((item) => (
                <WardrobeCard key={item._id} item={item} onDelete={deleteItem} />
              ))}
            </>
          )}
        </div>
      </div>
    </Layout>
  );
}