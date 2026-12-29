import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { api } from "../services/api";
import { isOutsideAvailability } from "../utils/availability";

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
  const { user } = useAuth();
  const [peer, setPeer] = useState(null);
  const [peerError, setPeerError] = useState("");
  const [peerLoading, setPeerLoading] = useState(true);
  const [topic, setTopic] = useState("DSA");
  const [dateTime, setDateTime] = useState("");
  const [message, setMessage] = useState("");
  const [meetingLink, setMeetingLink] = useState("");
  const [error, setError] = useState("");
  const [outsideAcknowledged, setOutsideAcknowledged] = useState(false);
  const [loading, setLoading] = useState(false);
  const sendingRef = useRef(false); // stops a double submit
  const errorRef = useRef(null);

  // Bring the error into view, so it is not missed above the form
  useEffect(() => {
    if (error && errorRef.current) {
      errorRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [error]);

  const loadPeer = () => {
    setPeerLoading(true);
    setPeerError("");
    setPeer(null);
    api
      .get("/users/" + peerId)
      .then((res) => setPeer(res.data))
      .catch((err) => setPeerError(err.message))
      .finally(() => setPeerLoading(false));
  };

  useEffect(loadPeer, [peerId]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (sendingRef.current) return;
    // Lock the form first and take a snapshot of the values.
    // Changing a field while the request is being sent must not
    // change what is submitted.
    sendingRef.current = true;
    setLoading(true);
    const submitted = {
      topic,
      dateTime,
      message: message.trim(),
      meetingLink: meetingLink.trim(),
    };
    setError("");
    if (!peer) {
      setError("Peer details are not loaded yet. Please try again.");
      sendingRef.current = false;
      setLoading(false);
      return;
    }
    if (user && peer.id === user.id) {
      setError("You cannot schedule a session with yourself.");
      sendingRef.current = false;
      setLoading(false);
      return;
    }
    if (!submitted.dateTime) {
      setError("Please select date and time");
      sendingRef.current = false;
      setLoading(false);
      return;
    }
    if (new Date(submitted.dateTime) <= new Date()) {
      setError("Please select a future date and time");
      sendingRef.current = false;
      setLoading(false);
      return;
    }
    if (outsideAvailability && !outsideAcknowledged) {
      setError(
        "This time is outside " + peer.name + "'s availability. " +
          "Please tick the confirmation above, or choose a time inside availability."
      );
      sendingRef.current = false;
      setLoading(false);
      return;
    }
    if (submitted.meetingLink) {
      let linkOk = submitted.meetingLink.length <= 500;
      try {
        const parsed = new URL(submitted.meetingLink);
        linkOk =
          linkOk &&
          (parsed.protocol === "http:" || parsed.protocol === "https:") &&
          parsed.hostname.length > 0;
      } catch (err) {
        linkOk = false;
      }
      if (!linkOk) {
        setError(
          "Meeting link should be a valid http or https link, " +
            "for example https://meet.google.com/abc-defg-hij"
        );
        sendingRef.current = false;
        setLoading(false);
        return;
      }
    }
    try {
      await api.post("/sessions", {
        peerId,
        topic: submitted.topic,
        scheduledAt: new Date(submitted.dateTime).toISOString(),
        message: submitted.message,
        meetingLink: submitted.meetingLink,
      });
      navigate("/sessions");
    } catch (err) {
      setError(err.message);
    } finally {
      sendingRef.current = false;
      setLoading(false);
    }
  }

  const formDisabled =
    loading || peerLoading || !peer || (user && peer && peer.id === user.id);
  const availability = peer && peer.availability ? peer.availability : [];
  const outsideAvailability = isOutsideAvailability(availability, dateTime);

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
          <div className="empty-state">
            <p className="error" role="alert">
              Could not load this peer. {peerError}
            </p>
            <button className="btn" type="button" onClick={loadPeer}>
              Try Again
            </button>
          </div>
        )}
        {peer && user && peer.id === user.id && (
          <p className="warning" role="alert">
            This is your own profile. Please choose another peer to
            schedule a mock interview.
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
              setOutsideAcknowledged(false);
              setError("");
            }}
            disabled={formDisabled}
          />
          <p className="hint">Choose a future date and time.</p>
          {outsideAvailability && peer && (
            <div className="warning" role="alert">
              <p>
                <strong>Outside {peer.name}&rsquo;s availability.</strong>{" "}
                This 45-minute session does not fit the availability shown
                above. You can still send the request, but {peer.name} may
                decline or ask for another time.
              </p>
              <label className="acknowledge">
                <input
                  type="checkbox"
                  checked={outsideAcknowledged}
                  onChange={(e) => {
                    setOutsideAcknowledged(e.target.checked);
                    setError("");
                  }}
                  disabled={formDisabled}
                />
                I understand and still want to send this request.
              </label>
            </div>
          )}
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
