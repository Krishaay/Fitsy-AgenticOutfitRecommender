import { useEffect, useState, useCallback, useRef } from "react";
import { Link } from "react-router-dom";
import Layout from "../components/Layout";
import "./css/history.css";
import { apiFetch } from "../utils/apiFetch";
import { OCCASIONS, humanizeGarmentType, humanizeOccasion, sortByRole } from "../utils/garment";
import { usePageEnter, useCardGrid } from "../utils/motion";

function OutfitCard({ outfit, onToggleFavorite, onDelete }) {
  const [confirming, setConfirming] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const items = sortByRole(outfit.item_ids || []);

  return (
    <article className="card history-card" data-id={outfit._id} data-state="ready">
      <div className="history-images">
        {items.map((item) => (
          <img
            key={item._id}
            src={item.imageUrl}
            alt={humanizeGarmentType(item.garment_type)}
            title={humanizeGarmentType(item.garment_type)}
            loading="lazy"
          />
        ))}
      </div>

      <button
        type="button"
        className="fav-btn"
        aria-label="Favorite"
        aria-pressed={Boolean(outfit.isFavorite)}
        onClick={() => onToggleFavorite(outfit._id)}
      >
        {outfit.isFavorite ? "♥" : "♡"}
      </button>

      <div className="history-body">
        <div className="history-info">
          <h2>{humanizeOccasion(outfit.occasion)} look</h2>
          <time dateTime={outfit.createdAt}>{new Date(outfit.createdAt).toLocaleDateString()}</time>
        </div>

        {outfit.explanation && (
          <>
            <p className={`history-explanation ${expanded ? "" : "history-explanation--clamped"}`}>
              {outfit.explanation}
            </p>
            {outfit.explanation.length > 140 && (
              <button type="button" className="link-btn" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                {expanded ? "Show less" : "Read more"}
              </button>
            )}
          </>
        )}

        <div className="history-actions">
          {confirming ? (
            <>
              <span className="field-hint">Delete this outfit?</span>
              <button type="button" className="btn btn--small" onClick={() => onDelete(outfit._id)}>Yes</button>
              <button type="button" className="btn btn--secondary btn--small" onClick={() => setConfirming(false)}>No</button>
            </>
          ) : (
            <button type="button" className="btn btn--secondary btn--small" onClick={() => setConfirming(true)}>Delete</button>
          )}
        </div>
      </div>
    </article>
  );
}

export default function History() {
  const [occasionFilter, setOccasionFilter] = useState("");
  const [showFavorites, setShowFavorites] = useState(false);
  // Results remember their filters, so changing a filter shows loading
  const [result, setResult] = useState({ query: null, outfits: [], failed: false });
  const [actionError, setActionError] = useState("");

  const params = new URLSearchParams();
  if (occasionFilter) params.append("occasion", occasionFilter);
  if (showFavorites) params.append("favorite", "true");
  const query = params.toString();

  const headerRef = useRef(null);
  const gridRef = useRef(null);
  usePageEnter(headerRef);
  const removeCard = useCardGrid(gridRef, result.query === query, result);

  const loadHistory = useCallback(async (search) => {
    try {
      const response = await apiFetch(`/api/history?${search}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.message);
      return { query: search, outfits: data, failed: false };
    } catch (err) {
      console.error(err);
      return { query: search, outfits: [], failed: true };
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadHistory(query).then((next) => {
      if (!cancelled) setResult(next);
    });
    return () => {
      cancelled = true;
    };
  }, [query, loadHistory]);

  const request = async (path, method, message) => {
    setActionError("");
    try {
      const res = await apiFetch(path, { method });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return true;
    } catch (err) {
      console.error(err);
      setActionError(message);
      return false;
    }
  };

  const dropOutfit = async (id) => {
    await removeCard(id);
    setResult((prev) => ({ ...prev, outfits: prev.outfits.filter((o) => o._id !== id) }));
  };

  const toggleFavorite = async (id) => {
    const ok = await request(`/api/history/favorite/${id}`, "PUT", "Couldn't update that favorite. Please try again.");
    if (!ok) return;
    // Unfavorited while showing only favorites: the card leaves the grid
    if (showFavorites) await dropOutfit(id);
    else setResult(await loadHistory(query));
  };

  const deleteOutfit = async (id) => {
    const ok = await request(`/api/history/${id}`, "DELETE", "Couldn't delete that outfit. Please try again.");
    if (ok) await dropOutfit(id);
  };

  const loading = result.query !== query;
  const filtered = query !== "";

  return (
    <Layout>
      <div className="page">
        <header className="page-header history-header" ref={headerRef}>
          <h1 className="page-title">Outfit history</h1>

          <div className="history-filters">
            <button
              type="button"
              className={`chip ${showFavorites ? "chip--active" : ""}`}
              aria-pressed={showFavorites}
              onClick={() => setShowFavorites(!showFavorites)}
            >
              Favorites only
            </button>
            <select
              className="input"
              aria-label="Occasion"
              value={occasionFilter}
              onChange={(e) => setOccasionFilter(e.target.value)}
            >
              <option value="">All occasions</option>
              {OCCASIONS.map((occasion) => (
                <option key={occasion} value={occasion}>{occasion}</option>
              ))}
            </select>
          </div>
        </header>

        {actionError && <p className="alert alert--error history-alert" role="alert">{actionError}</p>}

        <div className="history-grid" ref={gridRef}>
          {loading ? (
            [0, 1, 2].map((n) => <div key={n} className="skeleton history-skeleton" aria-label="Loading…" />)
          ) : result.failed ? (
            <p className="empty-state">Couldn't load your history. Refresh to try again.</p>
          ) : result.outfits.length === 0 ? (
            <div className="empty-state">
              <p>{filtered ? "No outfits match these filters." : "No outfits saved yet."}</p>
              {!filtered && <Link to="/home" className="btn">Generate an outfit</Link>}
            </div>
          ) : (
            result.outfits.map((outfit) => (
              <OutfitCard key={outfit._id} outfit={outfit} onToggleFavorite={toggleFavorite} onDelete={deleteOutfit} />
            ))
          )}
        </div>
      </div>
    </Layout>
  );
}
