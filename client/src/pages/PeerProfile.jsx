import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { api } from "../services/api";
import { uniqueTags } from "../utils/tags";

function PeerProfile() {
  const { id } = useParams();
  // Search/filter carried over from Find Peers, for chip highlighting
  const [searchParams] = useSearchParams();
  const matchedSearch = (searchParams.get("search") || "").trim();
  const matchedSkill = (searchParams.get("skill") || "").trim();
  const matchedInterest = (searchParams.get("interest") || "").trim();
  const { user } = useAuth();
  const [peer, setPeer] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const requestVersionRef = useRef(0);

  const loadPeer = useCallback(() => {
    const version = requestVersionRef.current + 1;
    requestVersionRef.current = version;
    setLoading(true);
    setError("");
    setPeer(null);
    api
      .get("/users/" + id)
      .then((res) => {
        if (version === requestVersionRef.current) setPeer(res.data);
      })
      .catch((err) => {
        if (version === requestVersionRef.current) setError(err.message);
      })
      .finally(() => {
        if (version === requestVersionRef.current) setLoading(false);
      });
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

  // A chip is highlighted when it equals the skill/interest filter,
  // or when it contains the search text from Find Peers
  function isMatched(item, filterValue) {
    const text = String(item || "").toLowerCase();
    if (filterValue && text === filterValue.toLowerCase()) return true;
    if (matchedSearch && text.includes(matchedSearch.toLowerCase())) {
      return true;
    }
    return false;
  }
  const hasMatchFilter = matchedSearch || matchedSkill || matchedInterest;
  // No repeated tags, even if old saved data has a repeat. A word
  // already shown as a skill is not shown again as an interest.
  const skills = uniqueTags(peer.skills);
  const interests = uniqueTags(peer.interests, peer.skills || []);
  const availability = peer.availability || [];

  return (
    <div>
      {backLink}
      <div className="card">
        <div className="card-top">
          <h1>{peer.name}</h1>
          <span className="badge">{isSelf ? "Your profile" : peer.matchScore + "% match"}</span>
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
        {hasMatchFilter && (
          <p className="muted">
            Highlighted chips match your search or filter from Find Peers.
          </p>
        )}
        <p>
          <strong>Skills:</strong>
        </p>
        {skills.length === 0 ? (
          <p className="muted">No skills added yet.</p>
        ) : (
          <p className="tags">
            {skills.map((item, index) => (
              <span
                className={
                  isMatched(item, matchedSkill) ? "tag tag-matched" : "tag"
                }
                key={item + "-" + index}
              >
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
              <span
                className={
                  isMatched(item, matchedInterest)
                    ? "tag tag-matched"
                    : "tag tag-interest"
                }
                key={item + "-" + index}
              >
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
