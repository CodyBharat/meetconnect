import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../services/api";

// Smallest value for the datetime-local input: right now.
// The input wants "YYYY-MM-DDTHH:mm" in local time.
function nowForInput() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return (
    now.getFullYear() +
    "-" +
    pad(now.getMonth() + 1) +
    "-" +
    pad(now.getDate()) +
    "T" +
    pad(now.getHours()) +
    ":" +
    pad(now.getMinutes())
  );
}

function ScheduleSession() {
  const { peerId } = useParams();
  const navigate = useNavigate();
  const [peer, setPeer] = useState(null);
  const [peerError, setPeerError] = useState("");
  const [peerLoading, setPeerLoading] = useState(true);
  const [topic, setTopic] = useState("DSA");
  const [dateTime, setDateTime] = useState("");
  const [message, setMessage] = useState("");
  const [meetingLink, setMeetingLink] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const sendingRef = useRef(false); // stops a double submit
  const errorRef = useRef(null);

  // Bring the error into view, so it is not missed above the form
  useEffect(() => {
    if (error && errorRef.current) {
      errorRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [error]);

  useEffect(() => {
    setPeerLoading(true);
    api
      .get("/users/" + peerId)
      .then((res) => setPeer(res.data))
      .catch((err) => setPeerError(err.message))
      .finally(() => setPeerLoading(false));
  }, [peerId]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (sendingRef.current) return;
    setError("");
    if (!peer) {
      setError("Peer details are not loaded yet. Please try again.");
      return;
    }
    if (!dateTime) {
      setError("Please select date and time");
      return;
    }
    if (new Date(dateTime) <= new Date()) {
      setError("Please select a future date and time");
      return;
    }
    sendingRef.current = true;
    setLoading(true);
    try {
      await api.post("/sessions", {
        peerId,
        topic,
        scheduledAt: new Date(dateTime).toISOString(),
        message: message.trim(),
        meetingLink: meetingLink.trim(),
      });
      navigate("/sessions");
    } catch (err) {
      setError(err.message);
    } finally {
      sendingRef.current = false;
      setLoading(false);
    }
  }

  const formDisabled = loading || peerLoading || !peer;
  const availability = peer && peer.availability ? peer.availability : [];

  return (
    <div>
      <Link className="back-link" to="/peers">
        &larr; Back to Find Peers
      </Link>
      <div className="form-box">
        <h1>Schedule Session</h1>
        {peerLoading && <p className="muted">Loading peer details...</p>}
        {peer && (
          <div>
            <p className="page-intro">With {peer.name}</p>
            <p>
              <strong>{peer.name}&rsquo;s availability:</strong>
            </p>
            {availability.length === 0 ? (
              <p className="muted">
                No availability added. Pick a time and write a message.
              </p>
            ) : (
              <ul>
                {availability.map((slot, index) => (
                  <li key={index}>
                    {slot.day}: {slot.startTime} - {slot.endTime}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {peerError && (
          <p className="error" role="alert">
            Could not load this peer. {peerError} Please go back and try
            again.
          </p>
        )}
        {/* Changing any field clears the old error, so no stale
            banner stays after the user fixes the problem */}
        {/* noValidate: the date/link checks run only when Send
            Request is pressed, not while fields are being changed.
            Changing any field above also clears the old error. */}
        <form onSubmit={handleSubmit} noValidate>
          <label htmlFor="schedule-topic">Topic</label>
          <select
            id="schedule-topic"
            value={topic}
            onChange={(e) => {
              setTopic(e.target.value);
              setError("");
            }}
            disabled={formDisabled}
          >
            <option value="DSA">DSA</option>
            <option value="React">React</option>
            <option value="HR">HR</option>
            <option value="System Design">System Design</option>
            <option value="JavaScript">JavaScript</option>
          </select>
          <label htmlFor="schedule-datetime">Date and time</label>
          <input
            id="schedule-datetime"
            type="datetime-local"
            min={nowForInput()}
            value={dateTime}
            onChange={(e) => {
              setDateTime(e.target.value);
              setError("");
            }}
            disabled={formDisabled}
          />
          <p className="hint">Choose a future date and time.</p>
          <label htmlFor="schedule-message">Message for peer</label>
          <textarea
            id="schedule-message"
            value={message}
            onChange={(e) => {
              setMessage(e.target.value);
              setError("");
            }}
            placeholder="Hi, I want to practice React questions"
            rows="3"
            maxLength={500}
            disabled={formDisabled}
          />
          <p className="hint">{message.length} / 500 characters</p>
          <label htmlFor="schedule-meeting-link">
            Meeting link (optional)
          </label>
          <input
            id="schedule-meeting-link"
            type="url"
            value={meetingLink}
            onChange={(e) => {
              setMeetingLink(e.target.value);
              setError("");
            }}
            placeholder="https://meet.google.com/..."
            maxLength={500}
            disabled={formDisabled}
          />
          <p className="hint">
            Add a Google Meet or Zoom link if you have one. You can also
            decide this later with your peer.
          </p>
          {/* Error sits just above the button the user just pressed */}
          {error && (
            <p className="error" role="alert" ref={errorRef}>
              {error}
            </p>
          )}
          <button className="btn btn-full" type="submit" disabled={formDisabled}>
            {loading ? "Sending request..." : "Send Request"}
          </button>
        </form>
      </div>
    </div>
  );
}

export default ScheduleSession;
