import { useState, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import Layout from "../components/Layout";
import "./css/home.css";
import { apiFetch } from "../utils/apiFetch";
import { OCCASIONS, humanizeGarmentType, sortByRole } from "../utils/garment";
import { gsap, useGSAP, usePageEnter, enter, motionAllowed } from "../utils/motion";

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
            className="swatch"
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

  const pageRef = useRef(null);

  usePageEnter(pageRef);

  // Placeholder cards pulse in a wave while the outfit is generated
  useGSAP(() => {
    if (!loading || !motionAllowed()) return;
    gsap.fromTo(
      ".outfit-loading .outfit-item",
      { y: 0, opacity: 0.45 },
      { y: -10, opacity: 1, duration: 0.6, ease: "sine.inOut", stagger: { each: 0.18, repeat: -1, yoyo: true } }
    );
  }, { scope: pageRef, dependencies: [loading], revertOnUpdate: true });

  // Outfit pieces deal in like cards, then the explanation follows
  useGSAP(() => {
    if (!outfit || loading || !motionAllowed()) return;
    const pieces = gsap.utils.toArray(".outfit-card .outfit-item");
    enter(
      pieces,
      { x: -30, y: -40, scale: 0.85, rotation: (i) => (i % 2 ? 8 : -8) },
      { duration: 0.6, ease: "back.out(1.4)", stagger: 0.14 }
    );
    enter(".outfit-explanation", { y: 14 }, { delay: 0.3 + pieces.length * 0.14 });
  }, { scope: pageRef, dependencies: [outfit, loading] });

  useGSAP(() => {
    if (!errorMsg || loading || !motionAllowed()) return;
    enter(".outfit-message", { x: -28 });
  }, { scope: pageRef, dependencies: [errorMsg, loading] });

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
          missingPiece: data.missingPiece,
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

  // The server says whether a top, bottom or shoes are actually missing
  const showEmptyHint = errorMsg?.kind === "no-outfit" && errorMsg.missingPiece;

  return (
    <Layout>
      <div className="page home-page" ref={pageRef}>
        <header className="page-header">
          <h1 className="page-title">Curate your perfect look</h1>
          <p className="page-subtitle">Intelligent styling powered by your wardrobe.</p>
        </header>

        <form
          className="card controls"
          onSubmit={(e) => {
            e.preventDefault();
            if (isFormValid) handleGenerate();
          }}
        >
          <div className="field">
            <label className="field-label" htmlFor="occasion-input">Occasion</label>
            <input
              id="occasion-input"
              type="text"
              className="input"
              placeholder="Casual outdoor party…"
              value={occasion}
              onChange={(e) => setOccasion(e.target.value)}
              disabled={isDisabled}
            />
            <div className="chip-row" role="group" aria-label="Occasion shortcuts">
              {OCCASIONS.map((chip) => (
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

          <div className="field">
            <label className="field-label" htmlFor="temp-input">Temperature (°C)</label>
            <input
              id="temp-input"
              type="number"
              className="input"
              placeholder="e.g. 22"
              value={tempC}
              min="-30"
              max="50"
              step="any"
              onChange={(e) => setTempC(e.target.value)}
              disabled={isDisabled}
            />
            <div className="chip-row" role="group" aria-label="Weather presets">
              {WEATHER_PRESETS.map(({ label, value }) => (
                <button
                  key={label}
                  className={`chip ${tempC !== "" && Number(tempC) === value ? "chip--active" : ""}`}
                  onClick={() => setTempC(String(value))}
                  disabled={isDisabled}
                  type="button"
                  aria-pressed={tempC !== "" && Number(tempC) === value}
                >
                  {label} · {value}°
                </button>
              ))}
            </div>
          </div>

          <div className="controls-footer">
            <p className="field-hint" role="status">
              {loading ? "This can take up to 20 seconds." : disableHint}
            </p>
            <button id="generate-btn" type="submit" className="btn" disabled={isDisabled || !isFormValid} aria-busy={loading}>
              {loading ? "Styling your outfit…" : retryCountdown > 0 ? `Retry in ${retryCountdown}s` : "Generate outfit"}
            </button>
          </div>
        </form>

        <section className="featured-outfit" aria-live="polite">
          <h2>Your outfit</h2>

          {loading && (
            <div className="outfit-grid outfit-loading" aria-label="Loading outfit">
              {[0, 1, 2].map((n) => (
                <div key={n} className="outfit-item">
                  <div className="outfit-item-image-wrap skeleton" />
                </div>
              ))}
            </div>
          )}

          {errorMsg && !loading && (
            <div className="card outfit-message" role="alert">
              {errorMsg.kind === "service-busy" ? (
                <p>{errorMsg.text} <strong>{retryCountdown}s</strong>.</p>
              ) : (
                <p>{errorMsg.text}</p>
              )}
              {showEmptyHint && (
                <p className="field-hint">
                  Your wardrobe may be missing a required piece.{" "}
                  <Link to="/upload">Upload items →</Link>
                </p>
              )}
              {(errorMsg.kind === "timeout" || errorMsg.kind === "generic") && (
                <button type="button" className="btn btn--secondary btn--small" onClick={handleGenerate}>Try again</button>
              )}
            </div>
          )}

          {outfit && !loading && (
            <div className="card outfit-card">
              <div className="outfit-grid">
                {sortByRole(outfit.outfit.items).map((item) => (
                  <OutfitMiniCard key={item._id} item={item} />
                ))}
              </div>
              <p className="outfit-explanation">{outfit.explanation}</p>
            </div>
          )}

          {!outfit && !errorMsg && !loading && (
            <p className="empty-state">
              Set your occasion and temperature above, then generate your look.
            </p>
          )}
        </section>
      </div>
    </Layout>
  );
}
