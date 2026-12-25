import { useState, useEffect } from "react";
import Layout from "../components/Layout";
import "./css/upload.css";
import { apiFetch, apiUrl } from "../utils/apiFetch";

export default function Upload() {
  const [isUploading, setIsUploading] = useState(false);
  const [success, setSuccess] = useState("");
  const [error, setError] = useState("");
  const [preview, setPreview] = useState(null);
  const [pollingId, setPollingId] = useState(null);

  const [formData, setFormData] = useState({
    notes: "",
    image: null,
  });

  const handleChange = (e) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value,
    });
  };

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

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (isUploading) return;

    const { notes, image } = formData;

    if (!image) {
      setError("Please select an image.");
      return;
    }

    try {
      setIsUploading(true);
      setError("");
      setSuccess("");

      const formDataToSend = new FormData();
      formDataToSend.append("notes", notes);
      formDataToSend.append("image", image);

      const response = await apiFetch("/api/wardrobe", {
        method: "POST",
        body: formDataToSend,
    });

    const data = await response.json();

    if (response.ok) {
      setSuccess("Image uploaded. AI is analyzing your garment...");
      setPollingId(data.item._id);

      setPreview(null);
      setFormData({
        notes: "",
        image: null,
      });

      const fileInput = document.getElementById("image-upload");
      if (fileInput) fileInput.value = "";
    } else {
      setError(data.message || "Upload failed");
      setIsUploading(false);
    }

  } catch (error) {
    setError("Upload failed. Please try again.");
    setIsUploading(false);
  }
};

useEffect(() => {
  if (success && !pollingId) {
    const timer = setTimeout(() => {
      setSuccess("");
    }, 5000);
    return () => clearTimeout(timer);
  }
}, [success, pollingId]);


return (
  <Layout>
    <div className="upload-container">
      <h1 className="upload-title">Add to Your Wardrobe</h1>

      {error && <p className="upload-error">{error}</p>}
      {success && <p className="upload-success">{success}</p>}

      <div className="upload-content">

        <div className="image-upload">
          <label className="image-placeholder">
            {preview ? (
              <div className="preview-wrapper">
                <img src={preview} alt="preview" className="preview-image" />
                <button
                  type="button"
                  className="remove-image-btn"
                  onClick={(e) => {
                    e.preventDefault();
                    setPreview(null);
                    setFormData({ ...formData, image: null });
                  }}
                >
                  ✕
                </button>
              </div>
            ) : (
              "Click to Upload Image"
            )}

            <input
              type="file"
              id="image-upload"
              accept="image/*"
              hidden
              onChange={(e) => {
                const file = e.target.files[0];
                if (file) {
                  setPreview(URL.createObjectURL(file));
                  setFormData({ ...formData, image: file });
                }
              }}
            />
          </label>
        </div>

        <form className="upload-form" onSubmit={handleSubmit}>
          <input
            type="text"
            name="notes"
            className="upload-notes-input"
            placeholder="Optional notes (e.g. brand, size)"
            value={formData.notes}
            onChange={handleChange}
            disabled={isUploading}
          />

          <button type="submit" className="upload-submit-btn" disabled={isUploading || pollingId}>
            {pollingId ? "AI Analyzing..." : isUploading ? "Uploading..." : "Add Item"}
          </button>
          {pollingId && <p style={{ marginTop: '10px', fontSize: '14px', color: '#666' }}>This may take a few seconds...</p>}
        </form>

      </div>
    </div>
  </Layout>
);
}