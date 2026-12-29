import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { api } from "../services/api";
import JoinNowButton from "../components/JoinNowButton";
import {
  joinState,
  friendlyDateTime,
  isSessionExpired,
} from "../utils/meetingTime";
import { isOutsideAvailability } from "../utils/availability";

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
  const [outsideAcknowledged, setOutsideAcknowledged] = useState({});
  // Increased after every successful action. A list request that
  // started before the action must not overwrite the newer card
  // state when its older response arrives afterwards.
  const sessionsVersionRef = useRef(0);
  const feedbackBannerRef = useRef(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const loadSessions = useCallback(async () => {
    const versionAtStart = sessionsVersionRef.current;
    try {
      const res = await api.get("/sessions");
      if (versionAtStart === sessionsVersionRef.current) {
        setSessions(Array.isArray(res.data) ? res.data : []);
        setLoadFailed(false);
      }
    } catch (err) {
      if (versionAtStart === sessionsVersionRef.current) {
        setError(err.message);
        setLoadFailed(true);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  // Action success/error is at the top; bring it into view so a
  // card action far down the page never looks like nothing happened.
  useEffect(() => {
    if ((error || message) && feedbackBannerRef.current) {
      feedbackBannerRef.current.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }
  }, [error, message]);

  useEffect(() => {
    loadSessions();
    // Refresh every minute so Join Now and reminders appear on time
    const timer = setInterval(loadSessions, 60000);
    return () => clearInterval(timer);
  }, [loadSessions]);

  async function doAction(sessionId, path, body, successText, nextStatus) {
    if (busyId) return false;
    setError("");
    setMessage("");
    setBusyId(sessionId);
    try {
      const res = await api.put(path, body);
      const updated = (res && res.data) || {};
      // The PUT response is the newest truth. Merge its changed
      // fields into the existing populated card at once, so a
      // rescheduled date is correct immediately and does not wait
      // for (or get overwritten by) a list refetch.
      sessionsVersionRef.current += 1;
      setSessions((old) =>
        old.map((item) =>
          item._id === sessionId
            ? {
                ...item,
                ...(updated.scheduledAt
                  ? { scheduledAt: updated.scheduledAt }
                  : {}),
                ...(updated.meetingCode
                  ? { meetingCode: updated.meetingCode }
                  : {}),
                status: nextStatus || updated.status || item.status,
              }
            : item
        )
      );
      setMessage(successText);
      // A refresh failure after a successful action must not replace
      // the success message with a contradictory error banner.
      const versionBeforeRefresh = sessionsVersionRef.current;
      await loadSessions();
      if (sessionsVersionRef.current === versionBeforeRefresh) {
        setError("");
        setLoadFailed(false);
      }
      notifyHeader();
      return true;
    } catch (err) {
      setError(err.message);
      return false;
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
    const other =
      session.requester && session.requester._id === user.id
        ? session.peer
        : session.requester;
    if (
      isOutsideAvailability(other && other.availability, value) &&
      !outsideAcknowledged[session._id]
    ) {
      setError(
        "This time is outside " +
          ((other && other.name) || "your peer") +
          "'s availability. Please tick the confirmation in the warning box below on this session card, or choose a time inside availability."
      );
      setMessage("");
      return;
    }
    doAction(
      session._id,
      "/sessions/" + session._id + "/reschedule",
      { scheduledAt: new Date(value).toISOString() },
      "Session rescheduled"
    ).then((done) => {
      if (!done) return;
      // Clear the used input and acknowledgement only after the
      // server confirms, so the card shows the new saved time.
      setNewTimes((old) => ({ ...old, [session._id]: "" }));
      setOutsideAcknowledged((old) => ({ ...old, [session._id]: false }));
    });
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
    const otherAvailability =
      (iAmRequester ? peer.availability : requester.availability) || [];
    const outsideAvailability = isOutsideAvailability(
      otherAvailability,
      newTimes[session._id]
    );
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
          {session.meetingCode &&
          !expired &&
          (session.status === "requested" || session.status === "accepted")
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
        {session.meetingLink &&
          !expired &&
          (session.status === "requested" ||
            session.status === "accepted") && (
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
              min={new Date().toISOString().slice(0, 16)}
              disabled={busy}
              aria-label={"New date and time for session with " + otherName}
              value={newTimes[session._id] || ""}
              onChange={(e) => {
                setNewTimes((old) => ({
                  ...old,
                  [session._id]: e.target.value,
                }));
                setOutsideAcknowledged((old) => ({
                  ...old,
                  [session._id]: false,
                }));
                setError("");
              }}
            />
            <button
              className="btn btn-small btn-outline"
              type="button"
              disabled={busy}
              onClick={() => handleReschedule(session)}
            >
              Reschedule
            </button>
            {outsideAvailability && (
              <div className="warning" role="alert">
                <p>
                  <strong>Outside {otherName}&rsquo;s availability.</strong>{" "}
                  This 45-minute session does not fit their availability.
                  You can still reschedule, but they may ask for another time.
                </p>
                <label className="acknowledge">
                  <input
                    type="checkbox"
                    checked={!!outsideAcknowledged[session._id]}
                    onChange={(e) => {
                      setOutsideAcknowledged((old) => ({
                        ...old,
                        [session._id]: e.target.checked,
                      }));
                      setError("");
                    }}
                    disabled={busy}
                  />
                  I understand and still want to reschedule.
                </label>
              </div>
            )}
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
                disabled={busy}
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
                maxLength={500}
                disabled={busy}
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
                maxLength={500}
                disabled={busy}
              />
              <label htmlFor={"comments-" + session._id}>Comments</label>
              <textarea
                id={"comments-" + session._id}
                value={fb.comments || ""}
                onChange={(e) =>
                  updateFeedback(session._id, "comments", e.target.value)
                }
                rows="2"
                maxLength={1000}
                disabled={busy}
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
        <p className="error" role="alert" ref={feedbackBannerRef}>
          {error}
        </p>
      )}
      {message && (
        <p className="success" role="status" ref={feedbackBannerRef}>
          {message}
        </p>
      )}
      {loadFailed && sessions.length === 0 && (
        <div className="empty-state">
          <p>Your sessions could not be loaded.</p>
          <button className="btn" type="button" onClick={loadSessions}>
            Try Again
          </button>
        </div>
      )}

      <h2>Upcoming</h2>
      {loadFailed && sessions.length === 0 ? null : upcoming.length === 0 ? (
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
      {loadFailed && sessions.length === 0 ? null : past.length === 0 ? (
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
