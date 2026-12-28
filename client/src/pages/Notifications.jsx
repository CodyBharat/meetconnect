import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../services/api";

function Notifications() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [savingId, setSavingId] = useState("");

  const loadItems = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.get("/notifications");
      setItems(res.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  async function markRead(id) {
    setError("");
    setSavingId(id);
    try {
      await api.put("/notifications/" + id + "/read", {});
      // Update this list at once, and tell the header to refresh its count
      setItems((old) =>
        old.map((item) =>
          item._id === id ? { ...item, isRead: true } : item
        )
      );
      window.dispatchEvent(
        new CustomEvent("meetconnect-notifications-changed")
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingId("");
    }
  }

  return (
    <div>
      <h1>Notifications</h1>
      <p className="page-intro">
        Session requests, replies and updates appear here.
      </p>
      {error && !loading && items.length > 0 && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <p className="muted">Loading notifications...</p>
      ) : error && items.length === 0 ? (
        <div className="empty-state">
          <p className="error" role="alert">
            {error}
          </p>
          <button className="btn" type="button" onClick={loadItems}>
            Try Again
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="empty-state">
          <p>No notifications yet.</p>
          <div className="hero-buttons" style={{ justifyContent: "center" }}>
            <Link className="btn" to="/peers">
              Find a Peer
            </Link>
            <Link className="btn btn-outline" to="/sessions">
              My Sessions
            </Link>
          </div>
        </div>
      ) : (
        items.map((item) => (
          <div
            className={item.isRead ? "card" : "card card-unread"}
            key={item._id}
          >
            <p>{item.message}</p>
            <p className="muted">
              {new Date(item.createdAt).toLocaleString()}
              {item.isRead ? "" : " | New"}
            </p>
            {!item.isRead && (
              <button
                className="btn btn-small"
                type="button"
                onClick={() => markRead(item._id)}
                disabled={savingId === item._id}
              >
                {savingId === item._id ? "Saving..." : "Mark as Read"}
              </button>
            )}
          </div>
        ))
      )}
    </div>
  );
}

export default Notifications;
