import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../services/api";
import JoinNowButton from "../components/JoinNowButton";
import { joinState, friendlyDateTime } from "../utils/meetingTime";

function Notifications() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [savingId, setSavingId] = useState("");
  const [now, setNow] = useState(new Date());

  // Re-check the clock so a reminder stops offering Join Now
  // as soon as its join window closes, without a page reload.
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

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
        items.map((item) => {
          const session =
            item.relatedSession && typeof item.relatedSession === "object"
              ? {
                  ...item.relatedSession,
                  meetingCode:
                    item.relatedSession.meetingCode || item.meetingCode,
                }
              : null;
          const state = session ? joinState(session.scheduledAt, now) : null;
          const ended = !!(session && session.meetingEndedAt);
          const live =
            session &&
            session.status === "accepted" &&
            state.canJoin &&
            !ended;
          const closed =
            session &&
            session.status === "accepted" &&
            (ended || state.state === "closed");
          // The saved reminder text says "Tap Join Now". Once the
          // window has closed there is no Join button, so do not
          // keep telling the user to tap one.
          const message = closed
            ? item.message
                .replace(/\s*Tap Join Now to enter the live room\.?\s*$/, "")
                .replace(/\s*Join Now opens 15 minutes before the session\.?\s*$/, "")
            : item.message;
          return (
          <div
            className={
              live
                ? "card card-reminder"
                : item.isRead
                  ? "card"
                  : "card card-unread"
            }
            key={item._id}
          >
            <p>{message}</p>
            {session && session.scheduledAt && (
              <p className="muted">
                Session time: {friendlyDateTime(session.scheduledAt)}
              </p>
            )}
            <p className="muted">
              {new Date(item.createdAt).toLocaleString()}
              {item.isRead ? "" : " | New"}
            </p>
            <div className="notification-actions">
              {session && <JoinNowButton session={session} />}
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
          </div>
          );
        })
      )}
    </div>
  );
}

export default Notifications;
