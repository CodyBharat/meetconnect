import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../services/api";
import { joinState } from "../utils/meetingTime";

// Join Now button for an accepted peer session.
// It opens 15 minutes before the session, says "Starting now" at the
// session time, and stays available for 60 minutes after, so a late
// user can still join. The clock is checked every 30 seconds, so the
// button appears by itself without reloading the page.
function JoinNowButton({ session, showLabel = true }) {
  const navigate = useNavigate();
  const [now, setNow] = useState(new Date());
  const [joining, setJoining] = useState(false);
  const [ended, setEnded] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  if (!session || session.status !== "accepted") return null;

  const state = joinState(session.scheduledAt, now);
  const meetingEnded = ended || !!session.meetingEndedAt;

  async function handleJoin() {
    if (joining) return;
    setJoining(true);
    setError("");
    try {
      // Ask the backend for the room code. It creates the room first
      // if this accepted session does not have one yet.
      const res = await api.post(
        "/sessions/" + session._id + "/meeting-room",
        {}
      );
      navigate("/meet/" + res.data.code);
    } catch (err) {
      if (/ended/i.test(err.message || "")) {
        setEnded(true);
        setError("");
        setJoining(false);
      } else if (session.meetingCode && !err.status) {
        // Room code is already known, open it directly
        navigate("/meet/" + session.meetingCode);
      } else {
        setError(err.message);
        setJoining(false);
      }
    }
  }

  return (
    <span className="join-now">
      {meetingEnded ? (
        <button className="btn btn-small" type="button" disabled>
          Meeting ended
        </button>
      ) : state.canJoin ? (
        <button
          className={
            joining ? "btn btn-small btn-join btn-joining" : "btn btn-small btn-join"
          }
          type="button"
          disabled={joining}
          onClick={handleJoin}
        >
          {joining ? "Joining..." : "Join Now"}
        </button>
      ) : state.state === "upcoming" ? (
        <button className="btn btn-small" type="button" disabled>
          Join opens 15 min before
        </button>
      ) : (
        <button className="btn btn-small" type="button" disabled>
          Join window closed
        </button>
      )}
      {showLabel && (
        <span
          className={
            state.canJoin && !meetingEnded
              ? "join-label join-label-live"
              : "join-label"
          }
          role="status"
        >
          {meetingEnded ? "This meeting has ended" : state.label}
        </span>
      )}
      {error && (
        <span className="error" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}

export default JoinNowButton;
