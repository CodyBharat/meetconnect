import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../services/api";
import {
  joinState,
  friendlyDateTime,
  isInstantMeetingExpired,
} from "../utils/meetingTime";

// Dashboard for live meetings: create instant/scheduled, join by code,
// and see meetings I created before. Upcoming scheduled meetings come
// first, with a reminder highlight when it is time to join.
function Meetings() {
  const navigate = useNavigate();
  const [title, setTitle] = useState("Mock interview practice");
  const [when, setWhen] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [mine, setMine] = useState([]);
  const [loadingMine, setLoadingMine] = useState(true);
  const [mineError, setMineError] = useState("");
  const [createMessage, setCreateMessage] = useState("");
  const [createMessageOk, setCreateMessageOk] = useState(false);
  const [joinMessage, setJoinMessage] = useState("");
  const [listMessage, setListMessage] = useState("");
  const createMessageRef = useRef(null);
  const joinMessageRef = useRef(null);
  const listMessageRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [now, setNow] = useState(new Date());

  const loadMine = useCallback(() => {
    setLoadingMine(true);
    setMineError("");
    api.get("/meetings/mine")
      .then((res) => setMine(Array.isArray(res.data) ? res.data : []))
      .catch((error) => {
        setMine([]);
        setMineError(error.message);
      })
      .finally(() => setLoadingMine(false));
  }, []);

  useEffect(loadMine, [loadMine]);

  // Keep validation/success beside its own form and scroll it into
  // view, instead of showing every message at the top of the page.
  useEffect(() => {
    if (createMessage && createMessageRef.current) {
      createMessageRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [createMessage]);
  useEffect(() => {
    if (joinMessage && joinMessageRef.current) {
      joinMessageRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [joinMessage]);
  useEffect(() => {
    if (listMessage && listMessageRef.current) {
      listMessageRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [listMessage]);

  // Check the clock every 30 seconds so reminder labels stay correct
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  async function createMeeting(scheduled) {
    if (busyRef.current) return;
    setCreateMessage("");
    setCreateMessageOk(false);
    if (!title.trim()) return setCreateMessage("Please give the meeting a title.");
    if (scheduled && !when) return setCreateMessage("Please choose date and time for scheduled meeting.");
    if (scheduled && new Date(when) <= new Date()) {
      return setCreateMessage("Please choose a future date and time for scheduled meeting.");
    }
    busyRef.current = true;
    setBusy(true);
    try {
      const res = await api.post("/meetings", {
        title: title.trim(),
        scheduledAt: scheduled ? new Date(when).toISOString() : null,
      });
      if (scheduled) {
        // Stay here and show the plan clearly, with date, time and code
        setCreateMessageOk(true);
        setCreateMessage(
          "Meeting scheduled for " +
            friendlyDateTime(res.data.scheduledAt) +
            ". Code: " +
            res.data.code +
            ". Join Now will be highlighted here 15 minutes before."
        );
        setWhen("");
        setTitle(""); // clear the form for the next meeting
        loadMine();
      } else {
        navigate("/meet/" + res.data.code);
      }
    } catch (error) {
      setCreateMessage(error.message);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function joinMeeting(event) {
    event.preventDefault();
    const code = joinCode.trim().toUpperCase().replace(/\s+/g, "");
    if (!code) return setJoinMessage("Please enter meeting code.");
    navigate("/meet/" + code);
  }

  async function copyLink(code) {
    const link = window.location.origin + "/meet/" + code;
    try {
      if (!navigator.clipboard) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(link);
      setListMessage("Meeting link copied: " + link);
    } catch (error) {
      setListMessage("Copy this meeting link: " + link);
    }
  }

  // Upcoming scheduled meetings first (soonest on top), then the rest
  const sortedMine = [...mine].sort((a, b) => {
    const aTime = a.scheduledAt ? new Date(a.scheduledAt).getTime() : null;
    const bTime = b.scheduledAt ? new Date(b.scheduledAt).getTime() : null;
    const aUpcoming = aTime && !a.endedAt && aTime > now.getTime() - 60 * 60000;
    const bUpcoming = bTime && !b.endedAt && bTime > now.getTime() - 60 * 60000;
    if (aUpcoming && bUpcoming) return aTime - bTime;
    if (aUpcoming) return -1;
    if (bUpcoming) return 1;
    return new Date(b.createdAt) - new Date(a.createdAt);
  });

  return (
    <div>
      <h1>Live Meetings</h1>
      <p className="muted">
        Create a live room for video, chat, screen sharing and coding together,
        or join with a meeting code. Guests can join by link with only their name.
      </p>
      <div className="grid-2">
        <section className="card">
          <h2>Create meeting</h2>
          <label htmlFor="meeting-title">Meeting title</label>
          <input id="meeting-title" value={title} maxLength="100" disabled={busy}
            onChange={(e) => { setTitle(e.target.value); setCreateMessage(""); }} />
          <label htmlFor="meeting-when">Schedule for later (optional)</label>
          <input id="meeting-when" type="datetime-local" value={when} disabled={busy}
            min={new Date().toISOString().slice(0, 16)}
            onChange={(e) => { setWhen(e.target.value); setCreateMessage(""); }} />
          <div className="button-row">
            <button className="btn" disabled={busy} onClick={() => createMeeting(false)}>
              {busy ? "Please wait..." : "Start instant meeting"}
            </button>
            <button className="btn btn-outline" disabled={busy} onClick={() => createMeeting(true)}>
              Schedule meeting
            </button>
          </div>
          {createMessage && (
            <p
              className={createMessageOk ? "success" : "alert"}
              role={createMessageOk ? "status" : "alert"}
              ref={createMessageRef}
            >
              {createMessage}
            </p>
          )}
        </section>

        <section className="card">
          <h2>Join meeting</h2>
          <form onSubmit={joinMeeting}>
            <label htmlFor="join-code">Meeting code</label>
            <input id="join-code" value={joinCode} placeholder="Example: K7P-4QX"
              onChange={(e) => { setJoinCode(e.target.value); setJoinMessage(""); }} />
            <button className="btn" type="submit">Join live room</button>
            {joinMessage && (
              <p className="alert" role="alert" ref={joinMessageRef}>
                {joinMessage}
              </p>
            )}
          </form>
          <p className="hint">You can also open a shared meeting link directly.</p>
        </section>
      </div>

      <h2>My meetings</h2>
      {listMessage && (
        <p className="success" role="status" ref={listMessageRef}>
          {listMessage}
        </p>
      )}
      {loadingMine ? (
        <p className="muted" role="status">Loading your meetings...</p>
      ) : mineError ? (
        <div className="empty-state">
          <p className="error" role="alert">Could not load your meetings. {mineError}</p>
          <button className="btn" type="button" onClick={loadMine}>Try Again</button>
        </div>
      ) : mine.length === 0 ? (
        <p className="muted">No meetings created yet.</p>
      ) : (
        <div className="card-list">
          {sortedMine.map((meeting) => {
            const state = meeting.scheduledAt
              ? joinState(meeting.scheduledAt, now)
              : null;
            const expired = isInstantMeetingExpired(meeting, now);
            const live = state && state.canJoin && !meeting.endedAt && !expired;
            const closed =
              !!meeting.endedAt || expired || (state && state.state === "closed");
            const tooEarly = !closed && state && state.state === "upcoming";
            return (
            <article
              className={live ? "card card-reminder" : "card"}
              key={meeting.id}
            >
              <div className="card-top">
                <h3>{meeting.title}</h3>
                <span className="badge">{meeting.endedAt ? "Ended" : expired ? "Expired" : closed ? "Closed" : meeting.isLocked ? "Locked" : state && state.state === "upcoming" ? "Scheduled" : "Open"}</span>
              </div>
              <p>Code: <strong>{meeting.code}</strong></p>
              <p className="muted">
                {meeting.scheduledAt
                  ? "Scheduled: " + friendlyDateTime(meeting.scheduledAt)
                  : "Created: " + friendlyDateTime(meeting.createdAt)}
              </p>
              {expired && !meeting.endedAt && (
                <p className="join-label" role="status">
                  This instant meeting link expired after 2 hours.
                  Create a new meeting to meet again.
                </p>
              )}
              {state && !meeting.endedAt && !expired && (
                <p
                  className={live ? "join-label join-label-live" : "join-label"}
                  role="status"
                >
                  {state.label}
                </p>
              )}
              <div className="button-row">
                {closed || tooEarly ? (
                  <button className="btn btn-small" type="button" disabled>
                    {meeting.endedAt
                      ? "Meeting ended"
                      : expired
                        ? "Meeting expired"
                        : tooEarly
                          ? "Join opens 15 minutes before"
                          : "Join window closed"}
                  </button>
                ) : (
                  <Link className="btn btn-small btn-join" to={"/meet/" + meeting.code}>
                    {live ? "Join Now" : "Join"}
                  </Link>
                )}
                <button
                  className="btn btn-small btn-outline"
                  onClick={() => copyLink(meeting.code)}
                  disabled={closed}
                >
                  Copy link
                </button>
              </div>
            </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default Meetings;
