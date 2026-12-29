import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { api } from "../services/api";
import JoinNowButton from "../components/JoinNowButton";
import {
  joinState,
  friendlyDateTime,
  isSessionExpired,
} from "../utils/meetingTime";

// Tell the header to refresh the unread notification count
function notifyHeader() {
  window.dispatchEvent(new CustomEvent("meetconnect-notifications-changed"));
}

function MySessions() {
  const { user } = useAuth();
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [newTimes, setNewTimes] = useState({});
  const [feedback, setFeedback] = useState({});
  // Id of the session whose action is running, so buttons cannot be
  // clicked twice. "feedback-<id>" while feedback is being sent.
  const [busyId, setBusyId] = useState("");
  // Sessions where feedback was just sent from this page
  const [feedbackSent, setFeedbackSent] = useState({});
  // Feedback error for each session, shown inside its own feedback box
  const [feedbackErrors, setFeedbackErrors] = useState({});

  const loadSessions = useCallback(async () => {
    try {
      const res = await api.get("/sessions");
      setSessions(res.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSessions();
    // Refresh every minute so Join Now and reminders appear on time
    const timer = setInterval(loadSessions, 60000);
    return () => clearInterval(timer);
  }, [loadSessions]);

  async function doAction(sessionId, path, body, successText, nextStatus) {
    if (busyId) return;
    setError("");
    setMessage("");
    setBusyId(sessionId);
    try {
      await api.put(path, body);
      // Update this card at once, so it moves to the right list
      // without waiting for a page reload
      if (nextStatus) {
        setSessions((old) =>
          old.map((item) =>
            item._id === sessionId ? { ...item, status: nextStatus } : item
          )
        );
      }
      setMessage(successText);
      await loadSessions();
      notifyHeader();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId("");
    }
  }

  function handleReschedule(session) {
    const value = newTimes[session._id];
    if (!value) {
      setError("Please select new date and time");
      setMessage("");
      return;
    }
    if (new Date(value) <= new Date()) {
      setError("Please select a future date and time for rescheduling");
      setMessage("");
      return;
    }
    doAction(
      session._id,
      "/sessions/" + session._id + "/reschedule",
      { scheduledAt: new Date(value).toISOString() },
      "Session rescheduled"
    );
  }

  async function sendFeedback(sessionId) {
    if (busyId) return;
    const data = feedback[sessionId] || {};
    setFeedbackErrors((old) => ({ ...old, [sessionId]: "" }));
    setMessage("");
    if (!data.rating) {
      setFeedbackErrors((old) => ({
        ...old,
        [sessionId]: "Please select a rating",
      }));
      return;
    }
    setBusyId("feedback-" + sessionId);
    try {
      await api.post("/sessions/" + sessionId + "/feedback", {
        rating: Number(data.rating),
        strengths: (data.strengths || "").trim(),
        improvements: (data.improvements || "").trim(),
        comments: (data.comments || "").trim(),
      });
      setFeedbackSent((old) => ({ ...old, [sessionId]: true }));
      setMessage("Feedback sent. Thank you!");
      notifyHeader();
    } catch (err) {
      setFeedbackErrors((old) => ({ ...old, [sessionId]: err.message }));
    } finally {
      setBusyId("");
    }
  }

  function updateFeedback(sessionId, field, value) {
    setFeedback((old) => ({
      ...old,
      [sessionId]: { ...old[sessionId], [field]: value },
    }));
  }

  if (loading) {
    return (
      <div>
        <h1>My Sessions</h1>
        <p className="muted">Loading sessions...</p>
      </div>
    );
  }

  // Stale sessions (request time passed, or accepted session past
  // its 60-minute late-join window) are not upcoming any more.
  const upcoming = sessions
    .filter(
      (s) =>
        (s.status === "requested" || s.status === "accepted") &&
        !isSessionExpired(s)
    )
    .sort((a, b) => {
      // Sessions that can be joined right now come first
      const aJoin =
        a.status === "accepted" &&
        !a.meetingEndedAt &&
        joinState(a.scheduledAt).canJoin
          ? 0
          : 1;
      const bJoin =
        b.status === "accepted" &&
        !b.meetingEndedAt &&
        joinState(b.scheduledAt).canJoin
          ? 0
          : 1;
      if (aJoin !== bJoin) return aJoin - bJoin;
      return new Date(a.scheduledAt) - new Date(b.scheduledAt);
    });
  const past = sessions.filter(
    (s) =>
      s.status === "completed" ||
      s.status === "declined" ||
      s.status === "cancelled" ||
      isSessionExpired(s)
  );

  function renderSession(session) {
    const requester = session.requester || {};
    const peer = session.peer || {};
    const iAmRequester = requester._id === user.id;
    const otherName = iAmRequester
      ? peer.name || "your peer"
      : requester.name || "your peer";
    const fb = feedback[session._id] || {};
    const busy = busyId !== "";
    // hasGivenFeedback comes from the backend; it may be missing on
    // older responses, so also remember feedback sent from this page.
    const alreadyGaveFeedback =
      session.hasGivenFeedback === true || feedbackSent[session._id];
    const isFuture = new Date(session.scheduledAt) > new Date();
    const expired = isSessionExpired(session);
    const live =
      session.status === "accepted" &&
      !expired &&
      !session.meetingEndedAt &&
      joinState(session.scheduledAt).canJoin;

    return (
      <div className={live ? "card card-reminder" : "card"} key={session._id}>
        <div className="card-top">
          <h3>
            {session.topic} with {otherName}
          </h3>
          <span className={"badge badge-" + session.status}>
            {expired ? "expired" : session.status}
          </span>
        </div>
        <p>
          {friendlyDateTime(session.scheduledAt)}
          {session.meetingCode
            ? " | Live room code: " + session.meetingCode
            : ""}
        </p>
        {expired ? (
          <p className="muted" role="status">
            {session.status === "requested"
              ? "This request expired because its time passed. " +
                "Reschedule it or cancel it."
              : "This session time has passed and the join window " +
                "is closed. Mark it completed if it happened, or " +
                "reschedule it."}
          </p>
        ) : (
          <JoinNowButton session={session} />
        )}
        <p className="muted">
          {iAmRequester ? "You sent this request" : "Request received"}
          {session.message ? " | " + session.message : ""}
        </p>
        {session.meetingLink && (
          <p>
            <a
              href={session.meetingLink}
              target="_blank"
              rel="noreferrer"
            >
              Join external meeting link
            </a>
          </p>
        )}

        <div className="actions">
          {session.status === "requested" && !expired && !iAmRequester && (
            <>
              <button
                className="btn btn-small"
                type="button"
                disabled={busy}
                onClick={() =>
                  doAction(
                    session._id,
                    "/sessions/" + session._id + "/respond",
                    { action: "accept" },
                    "Session accepted",
                    "accepted"
                  )
                }
              >
                Accept
              </button>
              <button
                className="btn btn-small btn-danger"
                type="button"
                disabled={busy}
                onClick={() =>
                  doAction(
                    session._id,
                    "/sessions/" + session._id + "/respond",
                    { action: "decline" },
                    "Session declined",
                    "declined"
                  )
                }
              >
                Decline
              </button>
            </>
          )}

          {session.status === "accepted" && (
            <button
              className="btn btn-small"
              type="button"
              disabled={busy || isFuture}
              onClick={() =>
                doAction(
                  session._id,
                  "/sessions/" + session._id + "/complete",
                  {},
                  "Session marked completed",
                  "completed"
                )
              }
            >
              Mark Completed
            </button>
          )}

          {(session.status === "requested" ||
            session.status === "accepted") && (
            <button
              className="btn btn-small btn-danger"
              type="button"
              disabled={busy}
              onClick={() =>
                doAction(
                  session._id,
                  "/sessions/" + session._id + "/cancel",
                  {},
                  "Session cancelled",
                  "cancelled"
                )
              }
            >
              Cancel
            </button>
          )}
        </div>

        {session.status === "accepted" && isFuture && (
          <p className="muted">
            You can mark this completed after the session time.
          </p>
        )}

        {session.status === "cancelled" && (
          <p className="muted">
            This session was cancelled, so it will not happen
            {isFuture ? ", even though its date is still in the future" : ""}
            .
          </p>
        )}

        {(session.status === "requested" ||
          session.status === "accepted") && (
          <div className="reschedule">
            <input
              type="datetime-local"
              aria-label={"New date and time for session with " + otherName}
              value={newTimes[session._id] || ""}
              onChange={(e) =>
                setNewTimes((old) => ({
                  ...old,
                  [session._id]: e.target.value,
                }))
              }
            />
            <button
              className="btn btn-small btn-outline"
              type="button"
              disabled={busy}
              onClick={() => handleReschedule(session)}
            >
              Reschedule
            </button>
          </div>
        )}

        {session.status === "completed" &&
          (alreadyGaveFeedback ? (
            <p className="feedback-sent" role="status">
              Feedback sent. Thank you for helping {otherName} improve.
            </p>
          ) : (
            <div className="feedback-box">
              <h4>Give feedback to {otherName}</h4>
              {feedbackErrors[session._id] && (
                <p className="error" role="alert">
                  {feedbackErrors[session._id]}
                </p>
              )}
              <label htmlFor={"rating-" + session._id}>Rating (1 to 5)</label>
              <select
                id={"rating-" + session._id}
                value={fb.rating || ""}
                onChange={(e) => {
                  updateFeedback(session._id, "rating", e.target.value);
                  setFeedbackErrors((old) => ({
                    ...old,
                    [session._id]: "",
                  }));
                }}
              >
                <option value="">Select rating</option>
                <option value="1">1</option>
                <option value="2">2</option>
                <option value="3">3</option>
                <option value="4">4</option>
                <option value="5">5</option>
              </select>
              <label htmlFor={"strengths-" + session._id}>Strengths</label>
              <input
                id={"strengths-" + session._id}
                value={fb.strengths || ""}
                onChange={(e) =>
                  updateFeedback(session._id, "strengths", e.target.value)
                }
                placeholder="What was good?"
              />
              <label htmlFor={"improvements-" + session._id}>
                Areas to improve
              </label>
              <input
                id={"improvements-" + session._id}
                value={fb.improvements || ""}
                onChange={(e) =>
                  updateFeedback(session._id, "improvements", e.target.value)
                }
                placeholder="What can be better?"
              />
              <label htmlFor={"comments-" + session._id}>Comments</label>
              <textarea
                id={"comments-" + session._id}
                value={fb.comments || ""}
                onChange={(e) =>
                  updateFeedback(session._id, "comments", e.target.value)
                }
                rows="2"
              />
              <button
                className="btn btn-small"
                type="button"
                disabled={busy}
                onClick={() => sendFeedback(session._id)}
                style={{ marginTop: "14px" }}
              >
                {busyId === "feedback-" + session._id
                  ? "Sending..."
                  : "Send Feedback"}
              </button>
            </div>
          ))}
      </div>
    );
  }

  return (
    <div>
      <h1>My Sessions</h1>
      <p className="page-intro">
        Accept requests, reschedule, and give feedback after a session.
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="success" role="status">
          {message}
        </p>
      )}

      <h2>Upcoming</h2>
      {upcoming.length === 0 ? (
        <div className="empty-state">
          <p>No upcoming sessions.</p>
          <Link className="btn" to="/peers">
            Find a Peer
          </Link>
        </div>
      ) : (
        upcoming.map(renderSession)
      )}

      <h2>History</h2>
      <p className="muted">
        Completed, declined, cancelled and expired sessions are shown
        here. A cancelled session stays in History even if its date was
        still in the future.
      </p>
      {past.length === 0 ? (
        <div className="empty-state">
          <p>No sessions in history yet. Completed sessions will appear here.</p>
        </div>
      ) : (
        past.map(renderSession)
      )}
    </div>
  );
}

export default MySessions;
