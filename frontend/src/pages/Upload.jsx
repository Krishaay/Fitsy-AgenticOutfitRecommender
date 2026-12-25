import { useState, useEffect, useRef } from "react";
import Layout from "../components/Layout";
import "./css/upload.css";
import { apiFetch } from "../utils/apiFetch";
import { usePageEnter } from "../utils/motion";

export default function Upload() {
  const [isUploading, setIsUploading] = useState(false);
  const [success, setSuccess] = useState("");
  const [error, setError] = useState("");
  const [preview, setPreview] = useState(null);
  const [pollingId, setPollingId] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [image, setImage] = useState(null);
  const [notes, setNotes] = useState("");
  const pageRef = useRef(null);
  usePageEnter(pageRef);

  const selectImage = (file) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Please choose an image file.");
      return;
    }
    setError("");
    setImage(file);
    setPreview(URL.createObjectURL(file));
  };

  const clearImage = () => {
    setImage(null);
    setPreview(null);
  };

  // Free the preview's memory once it is replaced or the page closes
  useEffect(() => {
    if (!preview) return;
    return () => URL.revokeObjectURL(preview);
  }, [preview]);

  // Poll for ingestion status
  useEffect(() => {
    if (!pollingId) return;

    const interval = setInterval(async () => {
      try {
        const res = await apiFetch(`/api/wardrobe/${pollingId}/status`);
        const data = await res.json();

        if (data.ingestion_status === "complete") {
          setSuccess("Item analyzed and added to wardrobe ✓");
          setIsUploading(false);
          setPollingId(null);
          clearInterval(interval);
        } else if (data.ingestion_status === "failed") {
          setSuccess("");
          setError("Item analysis failed. Please try another image.");
          setIsUploading(false);
          setPollingId(null);
          clearInterval(interval);
        }
      } catch (err) {
        console.error("Polling error", err);
      }
    }, 2000);

    return () => clearInterval(interval);
  }, [pollingId]);

  useEffect(() => {
    if (success && !pollingId) {
      const timer = setTimeout(() => setSuccess(""), 5000);
      return () => clearTimeout(timer);
    }
  }, [success, pollingId]);

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (isUploading) return;

    if (!image) {
      setError("Please select an image.");
      return;
    }

    try {
      setIsUploading(true);
      setError("");
      setSuccess("");

      const body = new FormData();
      body.append("notes", notes);
      body.append("image", image);

      const response = await apiFetch("/api/wardrobe", { method: "POST", body });
      const data = await response.json();

      if (response.ok) {
        setSuccess("Image uploaded. AI is analyzing your garment...");
        setPollingId(data.item._id);
        clearImage();
        setNotes("");
      } else {
        setError(data.message || "Upload failed");
        setIsUploading(false);
      }
    } catch {
      setError("Upload failed. Please try again.");
      setIsUploading(false);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (!isUploading) selectImage(e.dataTransfer.files[0]);
  };

  return (
    <Layout>
      <div className="page upload-page" ref={pageRef}>
        <header className="page-header">
          <h1 className="page-title">Add to your wardrobe</h1>
          <p className="page-subtitle">Photograph one item at a time on a plain background.</p>
        </header>

        <form className="card upload-card" onSubmit={handleSubmit}>
          {error && <p className="alert alert--error" role="alert">{error}</p>}
          {success && <p className="alert alert--success" role="status">{success}</p>}

          <div className="dropzone-wrap">
            <label
              className={`dropzone ${isDragging ? "dropzone--active" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
            >
              {preview ? (
                <img src={preview} alt="Selected garment" />
              ) : (
                <span>Drop a photo here, or click to choose one</span>
              )}
              <input
                type="file"
                accept="image/*"
                className="visually-hidden"
                disabled={isUploading}
                onChange={(e) => {
                  selectImage(e.target.files[0]);
                  e.target.value = ""; // allow picking the same file again
                }}
              />
            </label>
            {preview && (
              <button type="button" className="remove-image-btn" onClick={clearImage} aria-label="Remove photo">
                ✕
              </button>
            )}
          </div>

          <label className="field">
            <span className="field-label">Notes (optional)</span>
            <input
              type="text"
              className="input"
              placeholder="Brand, size…"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              disabled={isUploading}
            />
          </label>

          {isUploading && <div className="progress-bar" aria-hidden="true" />}

          <button type="submit" className="btn" disabled={isUploading || !image}>
            {pollingId ? "Analyzing..." : isUploading ? "Uploading..." : "Add item"}
          </button>
        </form>
      </div>
    </Layout>
  );
}
