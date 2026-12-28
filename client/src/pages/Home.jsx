import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { api } from "../services/api";

function Home() {
  const { user } = useAuth();
  const [sessions, setSessions] = useState([]);
  const [sessionsError, setSessionsError] = useState("");
  const [sessionsLoading, setSessionsLoading] = useState(false);

  useEffect(() => {
    if (!user) return;
    setSessionsLoading(true);
    setSessionsError("");
    api
      .get("/sessions")
      .then((res) => {
        const now = new Date();
        // Upcoming = accepted or requested, and still in the future.
        // Soonest first, show only the first 3.
        const upcoming = res.data
          .filter(
            (s) =>
              (s.status === "accepted" || s.status === "requested") &&
              new Date(s.scheduledAt) > now
          )
          .sort(
            (a, b) => new Date(a.scheduledAt) - new Date(b.scheduledAt)
          )
          .slice(0, 3);
        setSessions(upcoming);
      })
      .catch((err) => setSessionsError(err.message))
      .finally(() => setSessionsLoading(false));
  }, [user]);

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
            <p className="error" role="alert">
              Could not load your sessions. {sessionsError}
            </p>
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
              return (
                <div className="card" key={session._id}>
                  <div className="card-top">
                    <p>
                      <strong>{session.topic}</strong> with {otherName}
                    </p>
                    <span className={"badge badge-" + session.status}>
                      {session.status}
                    </span>
                  </div>
                  <p className="muted">
                    {new Date(session.scheduledAt).toLocaleString()}
                  </p>
                </div>
              );
            })
          )}
        </section>
      )}
    </div>
  );
}

export default Home;
