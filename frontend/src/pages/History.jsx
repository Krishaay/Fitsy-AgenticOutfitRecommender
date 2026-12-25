import { useEffect, useState } from "react";
import Layout from "../components/Layout";
import "./css/history.css";
import { apiFetch } from "../utils/apiFetch";

// ── Humanize helpers (same logic as Wardrobe/Home) ───────────────────────────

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
  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}

function humanizeOccasion(raw) {
  if (!raw) return "Occasion";
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

// ─────────────────────────────────────────────────────────────────────────────

export default function History() {
  const [outfits, setOutfits] = useState([]);
  const [occasionFilter, setOccasionFilter] = useState("");
  const [showFavorites, setShowFavorites] = useState(false);

  useEffect(() => {
    fetchHistory();
  }, [occasionFilter, showFavorites]);

  const fetchHistory = async () => {
    try {
      const queryParams = new URLSearchParams();
      if (occasionFilter) queryParams.append("occasion", occasionFilter);
      if (showFavorites) queryParams.append("favorite", "true");

      const response = await apiFetch(`/api/history?${queryParams.toString()}`);

      const data = await response.json();

      if (response.ok) {
        setOutfits(data);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const deleteOutfit = async (id) => {
    try {
        await apiFetch(`/api/history/${id}`, {
          method: "DELETE",
        });

        setOutfits(outfits.filter((o) => o._id !== id));
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <Layout>
      <div className="history-container">
        <h1 className="history-title">Outfit History</h1>

        <div className="history-filters">
          <button
            className="fav-filter-btn"
            onClick={() => setShowFavorites(!showFavorites)}
          >
            {showFavorites ? "Show All" : "Show Favorites"}
          </button>
          <select
            value={occasionFilter}
            onChange={(e) => setOccasionFilter(e.target.value)}
          >
            <option value="">All Occasions</option>
            <option value="casual">Casual</option>
            <option value="formal">Formal</option>
            <option value="party">Party</option>
            <option value="office">Office</option>
          </select>
        </div>

        <div className="history-grid">
          {outfits.length === 0 ? (
            <p className="history-empty">No outfits saved yet.</p>
          ) : (
            outfits.map((outfit) => (
              <div key={outfit._id} className="history-card">

                {/* Favorite button */}
                <button
                  className="fav-btn"
                  aria-label={outfit.isFavorite ? "Unfavorite" : "Favorite"}
                  onClick={async () => {
                    await apiFetch(`/api/history/favorite/${outfit._id}`, {
                      method: "PUT",
                    });
                    fetchHistory();
                  }}
                >
                  {outfit.isFavorite ? "❤️" : "🤍"}
                </button>

                {/* Images grid */}
                <div className="history-images">
                  {outfit.item_ids &&
                    outfit.item_ids.map((item) => (
                      <img
                        key={item._id}
                        src={item.imageUrl}
                        alt={humanizeGarmentType(item.garment_type)}
                        title={humanizeGarmentType(item.garment_type)}
                      />
                    ))}
                </div>

                {/* Info row */}
                <div className="history-info">
                  <h3>{humanizeOccasion(outfit.occasion)} Look</h3>
                  <p>{new Date(outfit.createdAt).toLocaleDateString()}</p>
                </div>

                <button
                  className="delete-btn"
                  onClick={() => deleteOutfit(outfit._id)}
                >
                  Delete
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </Layout>
  );
}