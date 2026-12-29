import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { api } from "../services/api";
import JoinNowButton from "../components/JoinNowButton";
import {
  joinState,
  friendlyDateTime,
  JOIN_LATE_MINUTES,
} from "../utils/meetingTime";

function Home() {
  const { user } = useAuth();
  const [sessions, setSessions] = useState([]);
  const [sessionsError, setSessionsError] = useState("");
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [meetings, setMeetings] = useState([]);
  const [meetingsError, setMeetingsError] = useState("");
  const [meetingsLoading, setMeetingsLoading] = useState(false);
  const [now, setNow] = useState(new Date());

  // Re-check the clock so Join labels change on time by themselves.
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  const loadSessions = useCallback(() => {
    api
      .get("/sessions")
      .then((res) => {
        const now = new Date();
        // Show future sessions AND accepted sessions that started up
        // to 60 minutes ago, so Join Now is still visible if the user
        // is late. Sessions that can be joined right now come first.
        const windowStart = new Date(
          now.getTime() - JOIN_LATE_MINUTES * 60 * 1000
        );
        const upcoming = res.data
          .filter(
            (s) =>
              // Accepted: keep the 60-minute late-join window.
              // Requested: only while its time is still future,
              // otherwise it is expired, not upcoming.
              (s.status === "accepted" &&
                new Date(s.scheduledAt) > windowStart) ||
              (s.status === "requested" && new Date(s.scheduledAt) > now)
          )
          .sort((a, b) => {
            const aJoin =
              a.status === "accepted" && joinState(a.scheduledAt, now).canJoin
                ? 0
                : 1;
            const bJoin =
              b.status === "accepted" && joinState(b.scheduledAt, now).canJoin
                ? 0
                : 1;
            if (aJoin !== bJoin) return aJoin - bJoin;
            return new Date(a.scheduledAt) - new Date(b.scheduledAt);
          })
          .slice(0, 3);
        setSessions(upcoming);
        setSessionsError("");
      })
      .catch((err) => setSessionsError(err.message))
      .finally(() => setSessionsLoading(false));
  }, []);

  useEffect(() => {
    if (!user) {
      setSessions([]);
      setSessionsError("");
      return;
    }
    setSessionsLoading(true);
    loadSessions();
    // Refresh every minute so a session starting now appears as a reminder
    const timer = setInterval(loadSessions, 60000);
    return () => clearInterval(timer);
  }, [user, loadSessions]);

  // My scheduled live meetings, soonest first
  const loadMeetings = useCallback(() => {
    setMeetingsLoading(true);
    api
      .get("/meetings/mine")
      .then((res) => {
        const now = new Date();
        const windowStart = new Date(
          now.getTime() - JOIN_LATE_MINUTES * 60 * 1000
        );
        const scheduled = (Array.isArray(res.data) ? res.data : [])
          .filter(
            (m) =>
              m.scheduledAt &&
              !m.endedAt &&
              new Date(m.scheduledAt) > windowStart
          )
          .sort(
            (a, b) => new Date(a.scheduledAt) - new Date(b.scheduledAt)
          )
          .slice(0, 3);
        setMeetings(scheduled);
        setMeetingsError("");
      })
      .catch((err) => setMeetingsError(err.message))
      .finally(() => setMeetingsLoading(false));
  }, []);

  useEffect(() => {
    if (!user) {
      setMeetings([]);
      setMeetingsError("");
      return;
    }
    loadMeetings();
    const timer = setInterval(loadMeetings, 60000);
    return () => clearInterval(timer);
  }, [user, loadMeetings]);

  return (
    <div>
      <section className="hero">
        <div>
          <h1>Practice mock interviews with a peer</h1>
          <p>
            MeetConnect helps students find a partner with matching skills,
            schedule a mock interview, and get feedback after the session.
          </p>
          {user ? (
          <div className="hero-buttons">
            <Link className="btn" to="/peers">
              Find a Peer
            </Link>
            <Link className="btn btn-outline" to="/sessions">
              My Sessions
            </Link>
          </div>
        ) : (
          <div className="hero-buttons">
            <Link className="btn" to="/register">
              Create Account
            </Link>
            <Link className="btn btn-outline" to="/login">
              Login
            </Link>
          </div>
          )}
        </div>
        <div className="hero-panel">
          <h2>Practice topics</h2>
          <p>
            Choose a topic, find a peer with a good match score, and
            practice at a time that suits both of you.
          </p>
          <ul className="topic-list">
            <li>DSA</li>
            <li>React</li>
            <li>JavaScript</li>
            <li>HR Round</li>
            <li>System Design</li>
          </ul>
        </div>
      </section>

      <section>
        <h2>How it works</h2>
        <div className="steps">
          <div className="card">
            <h3>1. Make your profile</h3>
            <p>Add your skills, interests and available time.</p>
          </div>
          <div className="card">
            <h3>2. Find a peer</h3>
            <p>See match score and schedule a mock interview.</p>
          </div>
          <div className="card">
            <h3>3. Practice and get feedback</h3>
            <p>Complete the session and share honest feedback.</p>
          </div>
        </div>
      </section>

      <section>
        <div className="card">
          <h3>AI Interview Coach</h3>
          <p>
            No peer free right now? Practice with the AI coach. Get a
            practice question, ask a doubt, or check your answer.
          </p>
          {user ? (
            <Link className="btn btn-outline" to="/ai-coach">
              Try AI Coach
            </Link>
          ) : (
            <Link
              className="btn btn-outline"
              to="/login"
              state={{ from: "/ai-coach" }}
            >
              Try AI Coach
            </Link>
          )}
        </div>
      </section>

      {user && (
        <section>
          <h2>Your upcoming sessions</h2>
          {sessionsLoading ? (
            <p className="muted">Loading your sessions...</p>
          ) : sessionsError ? (
            <div className="empty-state">
              <p className="error" role="alert">
                Could not load your sessions. {sessionsError}
              </p>
              <button className="btn" type="button" onClick={loadSessions}>
                Try Again
              </button>
            </div>
          ) : sessions.length === 0 ? (
            <div className="empty-state">
              <p>No upcoming sessions yet. Find a peer and schedule one.</p>
              <Link className="btn" to="/peers">
                Find a Peer
              </Link>
            </div>
          ) : (
            sessions.map((session) => {
              const requester = session.requester || {};
              const peer = session.peer || {};
              const otherName =
                requester._id === user.id
                  ? peer.name || "your peer"
                  : requester.name || "your peer";
              const state = joinState(session.scheduledAt, now);
              const live =
                session.status === "accepted" &&
                state.canJoin &&
                !session.meetingEndedAt;
              return (
                <div
                  className={live ? "card card-reminder" : "card"}
                  key={session._id}
                >
                  <div className="card-top">
                    <p>
                      <strong>{session.topic}</strong> with {otherName}
                    </p>
                    <span className={"badge badge-" + session.status}>
                      {session.status}
                    </span>
                  </div>
                  <p className="muted">
                    {friendlyDateTime(session.scheduledAt)}
                    {session.meetingCode
                      ? " | Live room code: " + session.meetingCode
                      : ""}
                  </p>
                  <JoinNowButton session={session} />
                </div>
              );
            })
          )}
        </section>
      )}

      {user && (meetingsLoading || meetingsError || meetings.length > 0) && (
        <section>
          <h2>Your scheduled live meetings</h2>
          {meetingsLoading && meetings.length === 0 ? (
            <p className="muted">Loading your live meetings...</p>
          ) : meetingsError && meetings.length === 0 ? (
            <div className="empty-state">
              <p className="error" role="alert">
                Could not load your live meetings. {meetingsError}
              </p>
              <button className="btn" type="button" onClick={loadMeetings}>
                Try Again
              </button>
            </div>
          ) : null}
          {meetings.map((meeting) => {
            const state = joinState(meeting.scheduledAt, now);
            return (
              <div
                className={state.canJoin ? "card card-reminder" : "card"}
                key={meeting.id}
              >
                <div className="card-top">
                  <p>
                    <strong>{meeting.title}</strong>
                  </p>
                  <span className="badge">{meeting.code}</span>
                </div>
                <p className="muted">
                  Scheduled: {friendlyDateTime(meeting.scheduledAt)}
                </p>
                {state.state !== "closed" && (
                  <p
                    className={
                      state.canJoin ? "join-label join-label-live" : "join-label"
                    }
                    role="status"
                  >
                    {state.label}
                  </p>
                )}
                {state.state === "closed" ? (
                  <button className="btn btn-small" type="button" disabled>
                    Join window closed
                  </button>
                ) : state.state === "upcoming" ? (
                  <button className="btn btn-small" type="button" disabled>
                    Join opens 15 minutes before
                  </button>
                ) : (
                  <Link className="btn btn-small btn-join" to={"/meet/" + meeting.code}>
                    Join Now
                  </Link>
                )}
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}

export default Home;
