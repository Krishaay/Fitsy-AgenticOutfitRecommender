import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import Layout from "../components/Layout";
import "./css/home.css";
import { apiFetch } from "../utils/apiFetch";

// ─── Helpers (shared with Wardrobe logic) ───────────────────────────────────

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

// Role display order for the result
const ROLE_ORDER = ["outerwear", "top", "bottom", "shoes", "accessory", "one-piece"];

function sortByRole(items) {
  return [...items].sort((a, b) => {
    const ai = ROLE_ORDER.indexOf(a.role);
    const bi = ROLE_ORDER.indexOf(b.role);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });
}

// Weather string → payload value mapping (keeps controller compat)
// Controller reads weather as a string; it pattern-matches "hot"/"cold" or a numeric.
function tempToWeatherString(tempC) {
  if (tempC >= 27) return `Hot (${tempC}°C)`;
  if (tempC <= 10) return `Cold (${tempC}°C)`;
  return `Mild (${tempC}°C)`;
}

// ─── Outfit item mini-card ──────────────────────────────────────────────────

function OutfitMiniCard({ item }) {
  const colorHex  = item.visual?.dominant_color?.hex || null;
  const colorName = item.visual?.dominant_color?.name || null;
  const typeLabel = humanizeGarmentType(item.garment_type);

  return (
    <div className="outfit-item">
      <div className="outfit-item-image-wrap">
        <img src={item.imageUrl} alt={typeLabel} />
      </div>
      <p className="outfit-item-type">{typeLabel}</p>
      <div className="outfit-item-meta">
        {colorHex && (
          <span
            className="outfit-color-swatch"
            style={{ background: colorHex }}
            title={colorName || colorHex}
            aria-label={`Color: ${colorName || colorHex}`}
          />
        )}
        <span className="outfit-color-name">{colorName || "—"}</span>
      </div>
    </div>
  );
}

// ─── Main page ───────────────────────────────────────────────────────────────

const OCCASION_CHIPS = ["Casual", "Work", "Date night", "Party", "Gym"];

const WEATHER_PRESETS = [
  { label: "Hot",  value: 30 },
  { label: "Mild", value: 20 },
  { label: "Cold", value: 5  },
];

export default function Home() {
  const [occasion, setOccasion]     = useState("");
  const [tempC,    setTempC]        = useState("");       // numeric string
  const [outfit,   setOutfit]       = useState(null);
  const [loading,  setLoading]      = useState(false);
  const [errorMsg, setErrorMsg]     = useState(null);   // { kind, text, retryAfter? }
  const [retryCountdown, setRetryCountdown] = useState(0);

  // 503 countdown timer
  useEffect(() => {
    if (retryCountdown <= 0) return;
    const t = setTimeout(() => setRetryCountdown((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [retryCountdown]);

  const isDisabled = loading || retryCountdown > 0;

  // Form validation
  const parsedTemp = parseFloat(tempC);
  const tempInRange = tempC !== "" && isFinite(parsedTemp) && parsedTemp >= -30 && parsedTemp <= 50;
  const isFormValid = occasion.trim() !== "" && tempInRange;
  // Human-readable hint explaining why the button is disabled
  const disableHint = !isDisabled
    ? occasion.trim() === "" && tempC === ""
      ? "Enter an occasion and a temperature to continue."
      : occasion.trim() === ""
      ? "Enter an occasion to continue."
      : tempC === ""
      ? "Enter a temperature (°C) to continue."
      : !tempInRange
      ? "Temperature must be between -30 and 50°C."
      : null
    : null;

  const handleGenerate = async () => {
    if (isDisabled) return;

    setLoading(true);
    setErrorMsg(null);
    setOutfit(null);

    // Build weather string compat with controller mapping
    const weatherStr = tempC !== "" ? tempToWeatherString(Number(tempC)) : "";

    try {
      const response = await apiFetch("/api/recommend", {
        method: "POST",
        body: JSON.stringify({
          occasion,
          weather: weatherStr,
          temperature: tempC !== "" ? parsedTemp : undefined,
        }),
      });

      const data = await response.json();

      if (response.ok) {
        setOutfit(data);
      } else if (response.status === 400 && data.code === "NO_VALID_OUTFIT") {
        setErrorMsg({
          kind: "no-outfit",
          text: data.explanation || data.reason || "We couldn't find a matching outfit for that request.",
        });
      } else if (response.status === 503) {
        const ra = data.retryAfter || parseInt(response.headers.get("Retry-After") || "30", 10);
        setRetryCountdown(ra);
        setErrorMsg({
          kind: "service-busy",
          text: `Service is busy — try again in`,
          retryAfter: ra,
        });
      } else if (data.code === "QUOTA_EXHAUSTED") {
        setErrorMsg({
          kind: "quota",
          text: "Daily styling quota reached. Please come back tomorrow.",
        });
      } else if (data.code === "AGENT_TIMEOUT") {
        setErrorMsg({
          kind: "timeout",
          text: "The stylist took too long to respond. Please try again.",
        });
      } else {
        setErrorMsg({
          kind: "generic",
          text: data.reason || data.message || "Something went wrong. Please try again.",
        });
      }
    } catch {
      setErrorMsg({
        kind: "generic",
        text: "Could not reach the server. Check your connection and try again.",
      });
    } finally {
      setLoading(false);
    }
  };

  // Wardrobe empty-state hint detection (client-side)
  // We rely on the NO_VALID_OUTFIT error for missing-role detection;
  // additional client-side check is purely a UX hint.
  const showEmptyHint =
    errorMsg?.kind === "no-outfit" &&
    (errorMsg.text.toLowerCase().includes("top") ||
      errorMsg.text.toLowerCase().includes("bottom") ||
      errorMsg.text.toLowerCase().includes("shoes") ||
      errorMsg.text.toLowerCase().includes("wardrobe") ||
      errorMsg.text.toLowerCase().includes("no item"));

  return (
    <Layout>
      <div className="home-container">
        <h1 className="home-title">Curate Your Perfect Look</h1>
        <p className="home-subtitle">Intelligent styling powered by your wardrobe.</p>

        {/* ── Controls ─────────────────────────────────────── */}
        <div className="controls">

          {/* Occasion free-text + chips */}
          <div className="control-group">
            <label className="control-label" htmlFor="occasion-input">Occasion</label>
            <input
              id="occasion-input"
              type="text"
              className="control-input"
              placeholder="Casual outdoor party…"
              value={occasion}
              onChange={(e) => setOccasion(e.target.value)}
              disabled={isDisabled}
            />
            <div className="chip-row" role="group" aria-label="Occasion shortcuts">
              {OCCASION_CHIPS.map((chip) => (
                <button
                  key={chip}
                  className={`chip ${occasion === chip ? "chip--active" : ""}`}
                  onClick={() => setOccasion(chip)}
                  disabled={isDisabled}
                  type="button"
                  aria-pressed={occasion === chip}
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>

          {/* Temperature + preset chips */}
          <div className="control-group">
            <label className="control-label" htmlFor="temp-input">Temperature (°C)</label>
            <div className="temp-input-row">
              <input
                id="temp-input"
                type="number"
                className="control-input control-input--temp"
                placeholder="e.g. 22"
                value={tempC}
                min="-20"
                max="50"
                onChange={(e) => setTempC(e.target.value)}
                disabled={isDisabled}
              />
              <span className="temp-unit">°C</span>
            </div>
            <div className="chip-row" role="group" aria-label="Weather presets">
              {WEATHER_PRESETS.map(({ label, value }) => (
                <button
                  key={label}
                  className={`chip ${Number(tempC) === value ? "chip--active" : ""}`}
                  onClick={() => setTempC(String(value))}
                  disabled={isDisabled}
                  type="button"
                  aria-pressed={Number(tempC) === value}
                >
                  {label} · {value}°
                </button>
              ))}
            </div>
          </div>

          {/* Generate button */}
          <button
            id="generate-btn"
            className={`generate-btn ${loading ? "generate-btn--loading" : ""}`}
            onClick={handleGenerate}
            disabled={isDisabled || !isFormValid}
            aria-busy={loading}
            title={disableHint || undefined}
          >
            {loading ? "Styling your outfit…" : retryCountdown > 0 ? `Retry in ${retryCountdown}s` : "Generate Outfit"}
          </button>

        </div>

        {/* Inline form hint */}
        {disableHint && !isDisabled && (
          <p className="form-hint" role="status">{disableHint}</p>
        )}

        {/* ── Loading note ─────────────────────────────────── */}
        {loading && (
          <p className="loading-note" role="status">
            This can take up to 20 seconds while our AI stylist works its magic ✨
          </p>
        )}

        {/* ── Featured Outfit result ────────────────────────── */}
        <div className="featured-outfit">
          <h2>Featured Outfit</h2>

          <div className={`outfit-card ${!outfit && !errorMsg && !loading ? "outfit-card--empty" : ""}`}>
            {/* Error states */}
            {errorMsg && !loading && (
              <div className={`outfit-message outfit-message--${errorMsg.kind}`} role="alert">
                {errorMsg.kind === "no-outfit" && (
                  <>
                    <span className="outfit-message-icon">👗</span>
                    <p>{errorMsg.text}</p>
                    {showEmptyHint && (
                      <p className="outfit-message-hint">
                        Your wardrobe may be missing a required piece.{" "}
                        <Link to="/upload" className="outfit-message-link">Upload items →</Link>
                      </p>
                    )}
                  </>
                )}
                {errorMsg.kind === "service-busy" && (
                  <>
                    <span className="outfit-message-icon">⏳</span>
                    <p>
                      {errorMsg.text}{" "}
                      <strong>{retryCountdown}s</strong>.
                    </p>
                  </>
                )}
                {errorMsg.kind === "quota" && (
                  <>
                    <span className="outfit-message-icon">📊</span>
                    <p>{errorMsg.text}</p>
                  </>
                )}
                {errorMsg.kind === "timeout" && (
                  <>
                    <span className="outfit-message-icon">⌛</span>
                    <p>{errorMsg.text}</p>
                    <button className="outfit-retry-btn" onClick={handleGenerate}>Try again</button>
                  </>
                )}
                {errorMsg.kind === "generic" && (
                  <>
                    <span className="outfit-message-icon">⚠️</span>
                    <p>{errorMsg.text}</p>
                    <button className="outfit-retry-btn" onClick={handleGenerate}>Try again</button>
                  </>
                )}
              </div>
            )}

            {/* Success: outfit result */}
            {outfit && !loading && (
              <>
                <div className="outfit-grid">
                  {sortByRole(outfit.outfit.items).map((item) => (
                    <OutfitMiniCard key={item._id} item={item} />
                  ))}
                </div>

                <div className="outfit-meta">
                  <p>{outfit.explanation}</p>
                </div>
              </>
            )}

            {/* Idle empty state */}
            {!outfit && !errorMsg && !loading && (
              <p className="outfit-idle-hint">
                Set your occasion and temperature above, then generate your look.
              </p>
            )}
          </div>
        </div>
      </div>
    </Layout>
  );
}