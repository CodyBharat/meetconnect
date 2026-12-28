import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { api } from "../services/api";

function PeerProfile() {
  const { id } = useParams();
  const { user } = useAuth();
  const [peer, setPeer] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const loadPeer = useCallback(() => {
    setLoading(true);
    setError("");
    api
      .get("/users/" + id)
      .then((res) => setPeer(res.data))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    loadPeer();
  }, [loadPeer]);

  const backLink = (
    <Link className="back-link" to="/peers">
      &larr; Back to Find Peers
    </Link>
  );

  if (loading) {
    return (
      <div>
        {backLink}
        <p className="muted">Loading profile...</p>
      </div>
    );
  }

  if (error || !peer) {
    return (
      <div>
        {backLink}
        <div className="empty-state">
          <p className="error" role="alert">
            {error || "Could not load this profile."}
          </p>
          <button className="btn" type="button" onClick={loadPeer}>
            Try Again
          </button>
        </div>
      </div>
    );
  }

  const isSelf = user && (peer.id === user.id || id === user.id);
  const skills = peer.skills || [];
  const interests = peer.interests || [];
  const availability = peer.availability || [];

  return (
    <div>
      {backLink}
      <div className="card">
        <div className="card-top">
          <h1>{peer.name}</h1>
          <span className="badge">{peer.matchScore}% match</span>
        </div>
        {peer.headline && <p>{peer.headline}</p>}
        {peer.bio && <p>{peer.bio}</p>}
        <p>
          <strong>Experience:</strong> {peer.experienceLevel}
        </p>
        <p>
          <strong>Rating:</strong>{" "}
          {peer.averageRating > 0
            ? peer.averageRating + " / 5"
            : "No rating yet"}{" "}
          | <strong>Total sessions:</strong> {peer.totalSessions}
        </p>
        <p>
          <strong>Skills:</strong>
        </p>
        {skills.length === 0 ? (
          <p className="muted">No skills added yet.</p>
        ) : (
          <p className="tags">
            {skills.map((item, index) => (
              <span className="tag" key={item + "-" + index}>
                {item}
              </span>
            ))}
          </p>
        )}
        <p>
          <strong>Interests:</strong>
        </p>
        {interests.length === 0 ? (
          <p className="muted">No interests added yet.</p>
        ) : (
          <p className="tags">
            {interests.map((item, index) => (
              <span className="tag" key={item + "-" + index}>
                {item}
              </span>
            ))}
          </p>
        )}
        <p>
          <strong>Availability:</strong>
        </p>
        {availability.length === 0 ? (
          <p className="muted">No availability added yet.</p>
        ) : (
          <ul>
            {availability.map((slot, index) => (
              <li key={index}>
                {slot.day}: {slot.startTime} - {slot.endTime}
              </li>
            ))}
          </ul>
        )}
        {isSelf ? (
          <div>
            <p className="demo-hint">This is your profile.</p>
            <Link className="btn" to="/profile">
              Edit Profile
            </Link>
          </div>
        ) : (
          <Link className="btn" to={"/schedule/" + peer.id}>
            Schedule Mock Interview
          </Link>
        )}
      </div>
    </div>
  );
}

export default PeerProfile;
