// All API calls go through this small helper.
// Local .env (VITE_API_URL) wins for local testing. Without it, the
// deployed Azure backend is used, so the Azure frontend works as-is.
const API_URL =
  import.meta.env.VITE_API_URL ||
  "https://meetconnect-api-bharat-b7gea4ajbvgydqhj.indiasouthcentral-01.azurewebsites.net/api";

// Socket.io connects to backend root, without the /api part
export const SOCKET_URL = API_URL.replace(/\/api\/?$/, "");

async function request(path, options = {}) {
  const token = localStorage.getItem("meetconnect_token");
  const headers = { "Content-Type": "application/json" };
  if (token) {
    headers.Authorization = "Bearer " + token;
  }

  let response;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    response = await fetch(API_URL + path, {
      ...options,
      headers,
      signal: controller.signal,
      // Always read fresh data (for example the notification count),
      // never a cached response from before a change.
      cache: "no-store",
    });
  } catch (err) {
    // fetch failed before any response came back (server off, no network).
    // Show a friendly message instead of the browser's "Failed to fetch".
    throw new Error(
      "Cannot connect to server. Please check the backend is running and try again."
    );
  } finally {
    clearTimeout(timer);
  }

  let data;
  try {
    data = await response.json();
  } catch (err) {
    // Server replied, but the reply was not JSON.
    throw new Error("Something went wrong. Please try again.");
  }

  if (!response.ok) {
    const error = new Error(data.message || "Something went wrong");
    error.status = response.status;
    throw error;
  }
  return data;
}

export const api = {
  get: (path) => request(path),
  post: (path, body) =>
    request(path, { method: "POST", body: JSON.stringify(body) }),
  put: (path, body) =>
    request(path, { method: "PUT", body: JSON.stringify(body || {}) }),
};
