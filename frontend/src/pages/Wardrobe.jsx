import { useEffect, useState, useCallback, useRef } from "react";
import { Link } from "react-router-dom";
import Layout from "../components/Layout";
import "./css/wardrobe.css";
import { apiFetch } from "../utils/apiFetch";
import { humanizeGarmentType, humanizeRole } from "../utils/garment";
import { gsap, useGSAP, useCardGrid, motionAllowed, DURATION, EASE } from "../utils/motion";

const CATEGORIES = ["top", "bottom", "shoes", "accessory", "outerwear", "one-piece"];

function TrashIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 7h16M10 11v6M14 11v6M5 7l1 13h12l1-13M9 7V4h6v3" />
    </svg>
  );
}

function SkeletonCard({ label, ...props }) {
  return (
    <div className="card wardrobe-card" aria-label={label} {...props}>
      <div className="card-image-wrap skeleton" />
      <div className="card-body">
        <div className="skeleton skeleton-line" />
        <span className="field-hint">{label}</span>
      </div>
    </div>
  );
}

function DeleteControl({ onDelete }) {
  const [confirming, setConfirming] = useState(false);

  if (!confirming) {
    return (
      <button type="button" className="delete-icon-btn" onClick={() => setConfirming(true)} title="Remove item" aria-label="Delete item">
        <TrashIcon />
      </button>
    );
  }

  return (
    <div className="delete-confirm">
      <span>Remove?</span>
      <button type="button" className="btn btn--small" onClick={onDelete}>Yes</button>
      <button type="button" className="btn btn--secondary btn--small" onClick={() => setConfirming(false)}>No</button>
    </div>
  );
}

// The temperature range decides when an item is suggested, so it can be corrected
function TemperatureRange({ item, onSave }) {
  const range = item.wearability?.temperature_range;
  const hasRange = range?.length === 2;
  const [draft, setDraft] = useState(null); // { min, max } while editing
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const name = humanizeGarmentType(item.garment_type);

  if (!draft) {
    return (
      <div className="card-temp">
        <span>{hasRange ? `${range[0]} to ${range[1]} °C` : "No range"}</span>
        <button
          type="button"
          className="card-temp-edit"
          aria-label={`Edit temperature range for ${name}`}
          onClick={() => {
            setError("");
            setDraft({ min: hasRange ? range[0] : "", max: hasRange ? range[1] : "" });
          }}
        >
          Edit
        </button>
      </div>
    );
  }

  const submit = async (e) => {
    e.preventDefault();
    const next = [Number(draft.min), Number(draft.max)];
    if (next[0] > next[1]) {
      setError("The lowest temperature goes first.");
      return;
    }
    setSaving(true);
    const message = await onSave(item._id, next);
    setSaving(false);
    if (message) setError(message);
    else setDraft(null);
  };

  const input = (key, label) => (
    <input
      className="input"
      type="number"
      min="-40"
      max="60"
      step="any"
      required
      aria-label={`${label} temperature in °C`}
      value={draft[key]}
      onChange={(e) => {
        setError("");
        setDraft({ ...draft, [key]: e.target.value });
      }}
    />
  );

  return (
    <form className="card-temp-form" onSubmit={submit}>
      <div className="card-temp-inputs">
        {input("min", "Lowest")}
        <span>to</span>
        {input("max", "Highest")}
        <span>°C</span>
      </div>
      {error && <p className="card-temp-error" role="alert">{error}</p>}
      <div className="card-temp-actions">
        <button type="submit" className="btn btn--small" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
        <button type="button" className="btn btn--secondary btn--small" onClick={() => setDraft(null)}>Cancel</button>
      </div>
    </form>
  );
}

function FailedCard({ item, onDelete }) {
  return (
    <div className="card wardrobe-card" data-id={item._id} data-state="failed">
      <div className="card-image-wrap card-image-wrap--failed">
        <p className="failed-reason">{item.ingestion_error || "Analysis failed"}</p>
      </div>
      <div className="card-body">
        <p className="card-type">Upload failed</p>
        <span className="field-hint">Delete it and upload the photo again.</span>
      </div>
      <DeleteControl onDelete={() => onDelete(item._id)} />
    </div>
  );
}

function WardrobeCard({ item, onDelete, onSaveRange }) {
  const colorHex = item.visual?.dominant_color?.hex || null;
  const colorName = item.visual?.dominant_color?.name || null;
  const displayType = humanizeGarmentType(item.garment_type);

  return (
    <div className="card wardrobe-card" data-id={item._id} data-state="ready">
      <div className="card-image-wrap">
        <img src={item.imageUrl} alt={displayType} loading="lazy" />
      </div>
      <div className="card-body">
        <p className="card-type" title={displayType}>{displayType}</p>
        <div className="card-meta">
          {colorHex && <span className="swatch" style={{ background: colorHex }} aria-hidden="true" />}
          <span className="card-color-name" title={colorName || ""}>{colorName || "—"}</span>
        </div>
        {!["shoes", "accessory"].includes(item.role) && <TemperatureRange item={item} onSave={onSaveRange} />}
      </div>
      <DeleteControl onDelete={() => onDelete(item._id)} />
    </div>
  );
}

// Put the highlight behind the selected tab, wherever the layout has placed it
function placeHighlight(tabs, animate) {
  const active = tabs.querySelector('[aria-pressed="true"]');
  const pill = tabs.querySelector(".tab-highlight");
  if (!active || !pill) return;
  gsap.to(pill, {
    x: active.offsetLeft,
    y: active.offsetTop,
    width: active.offsetWidth,
    height: active.offsetHeight,
    duration: animate && motionAllowed() ? DURATION : 0,
    ease: EASE,
    overwrite: true,
  });
}

export default function Wardrobe() {
  const [activeCategory, setActiveCategory] = useState("top");
  // Items remember which category they belong to, so a tab switch shows loading
  const [result, setResult] = useState({ category: null, items: [], failed: false });
  const [deleteError, setDeleteError] = useState("");

  const tabsRef = useRef(null);
  const gridRef = useRef(null);
  const placed = useRef(false);

  useGSAP(() => {
    placeHighlight(tabsRef.current, placed.current);
    placed.current = true;
  }, { dependencies: [activeCategory] });

  // Re-measure when the window or the fonts change the tab sizes
  useEffect(() => {
    const tabs = tabsRef.current;
    const observer = new ResizeObserver(() => placeHighlight(tabs, false));
    observer.observe(tabs);
    tabs.querySelectorAll("button").forEach((button) => observer.observe(button));
    return () => observer.disconnect();
  }, []);

  const removeCard = useCardGrid(gridRef, result.category === activeCategory, result);

  const loadItems = useCallback(async (category) => {
    try {
      const response = await apiFetch(`/api/wardrobe?role=${category}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.message);
      return { category, items: data, failed: false };
    } catch (err) {
      console.error("Failed to fetch wardrobe", err);
      return { category, items: [], failed: true };
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadItems(activeCategory).then((next) => {
      if (!cancelled) setResult(next);
    });
    return () => {
      cancelled = true;
    };
  }, [activeCategory, loadItems]);

  const loading = result.category !== activeCategory;
  const items = loading ? [] : result.items;

  // Poll for any pending items until they resolve
  useEffect(() => {
    const pending = result.items.filter((i) => i.ingestion_status === "pending");
    if (pending.length === 0 || result.category !== activeCategory) return;

    let cancelled = false;
    const interval = setInterval(async () => {
      for (const item of pending) {
        try {
          const res = await apiFetch(`/api/wardrobe/${item._id}/status`);
          const { ingestion_status } = await res.json();
          if (ingestion_status === "complete" || ingestion_status === "failed") {
            const next = await loadItems(activeCategory);
            if (!cancelled) setResult(next);
            return;
          }
        } catch {
          // ignore transient polling errors
        }
      }
    }, 2500);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [result, activeCategory, loadItems]);

  const deleteItem = async (id) => {
    setDeleteError("");
    try {
      const res = await apiFetch(`/api/wardrobe/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      await removeCard(id);
      setResult((prev) => ({ ...prev, items: prev.items.filter((item) => item._id !== id) }));
    } catch (err) {
      console.error("Delete failed", err);
      setDeleteError("Couldn't delete that item. Please try again.");
    }
  };

  // Returns an error message, or nothing when the change was saved
  const saveRange = async (id, temperatureRange) => {
    const failed = "Couldn't save. Please try again.";
    try {
      const res = await apiFetch(`/api/wardrobe/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ temperatureRange }),
      });
      if (!res.ok) return (await res.json().catch(() => ({}))).message || failed;
      const updated = await res.json();
      setResult((prev) => ({ ...prev, items: prev.items.map((i) => (i._id === id ? updated : i)) }));
    } catch (err) {
      console.error("Update failed", err);
      return failed;
    }
  };

  const pendingItems = items.filter((i) => i.ingestion_status === "pending");
  const failedItems = items.filter((i) => i.ingestion_status === "failed");
  const availableItems = items.filter((i) => i.ingestion_status === "complete" && i.available);
  const isEmpty = pendingItems.length + failedItems.length + availableItems.length === 0;

  return (
    <Layout>
      <div className="page">
        <header className="page-header">
          <h1 className="page-title">Your wardrobe</h1>
        </header>

        <div className="category-tabs" role="group" aria-label="Category" ref={tabsRef}>
          <span className="tab-highlight" aria-hidden="true" />
          {CATEGORIES.map((category) => (
            <button
              key={category}
              type="button"
              aria-pressed={activeCategory === category}
              className={`chip ${activeCategory === category ? "chip--active" : ""}`}
              onClick={() => setActiveCategory(category)}
            >
              {humanizeRole(category)}
            </button>
          ))}
        </div>

        {deleteError && <p className="alert alert--error wardrobe-alert" role="alert">{deleteError}</p>}

        <div className="wardrobe-grid" ref={gridRef}>
          {loading ? (
            [0, 1, 2, 3].map((n) => <SkeletonCard key={n} label="Loading…" />)
          ) : result.failed ? (
            <p className="empty-state">Couldn't load your wardrobe. Refresh to try again.</p>
          ) : isEmpty ? (
            <div className="empty-state">
              <p>No {humanizeRole(activeCategory).toLowerCase()} items yet.</p>
              <Link to="/upload" className="btn">Upload an item</Link>
            </div>
          ) : (
            <>
              {pendingItems.map((item) => <SkeletonCard key={item._id} label="Analyzing…" data-id={item._id} data-state="pending" />)}
              {failedItems.map((item) => <FailedCard key={item._id} item={item} onDelete={deleteItem} />)}
              {availableItems.map((item) => <WardrobeCard key={item._id} item={item} onDelete={deleteItem} onSaveRange={saveRange} />)}
            </>
          )}
        </div>
      </div>
    </Layout>
  );
}
