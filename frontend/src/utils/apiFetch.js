/**
 * src/utils/apiFetch.js
 *
 * Thin fetch wrapper used by authenticated API calls.
 * • Attaches Authorization: Bearer <token> from localStorage (unless skipAuth: true)
 * • Leaves Content-Type unset when body is FormData so browser sets multipart boundary
 * • Returns original Response object and never throws on non-2xx status
 * • On 401 or 403 with code: "EMAIL_NOT_VERIFIED", clears stored session and redirects to login with a message,
 *   unless already on login or signup pages.
 */

const API_BASE = (import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/+$/, "");

export function apiUrl(path) {
  if (path.startsWith("http://") || path.startsWith("https://")) {
    return path;
  }
  return `${API_BASE}${path.startsWith("/") ? path : `/${path}`}`;
}

function clearSession(reason = "") {
  localStorage.removeItem("token");
  localStorage.removeItem("user");
  const url = reason ? `/login?reason=${encodeURIComponent(reason)}` : "/login";
  window.location.href = url;
}

export async function apiFetch(path, opts = {}, { skipAuth = false } = {}) {
  const isFormData = typeof FormData !== "undefined" && opts.body instanceof FormData;
  const headers = { ...(opts.headers || {}) };

  if (!isFormData && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  if (!skipAuth) {
    const token = localStorage.getItem("token");
    if (token && !headers["Authorization"]) {
      headers["Authorization"] = `Bearer ${token}`;
    }
  }

  const res = await fetch(apiUrl(path), { ...opts, headers });

  const pathname = typeof window !== "undefined" ? window.location.pathname : "";
  const isAuthPage =
    pathname === "/login" ||
    pathname === "/register" ||
    pathname === "/" ||
    pathname === "/verify-email";

  if (!isAuthPage) {
    if (res.status === 401) {
      clearSession("Your session has expired. Please log in again.");
      return res;
    }

      if (res.status === 403) {
        try {
          const clone = res.clone();
          const body = await clone.json();
          if (body?.code === "EMAIL_NOT_VERIFIED") {
            clearSession("Please verify your email address before continuing.");
            return res;
          }
        } catch {
          // Not JSON or body read failure, ignore
        }
      }
    }

    return res;
  }
