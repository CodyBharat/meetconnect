import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../services/api";

// Remove repeated tags (case-insensitive). A word that is already
// shown as a skill, for example "System Design", is not shown
// again as an interest on the same card.
function uniqueTags(list, exclude = []) {
  const seen = new Set(exclude.map((item) => String(item).toLowerCase()));
  const result = [];
  (list || []).forEach((item) => {
    const key = String(item).trim().toLowerCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    result.push(item);
  });
  return result;
}

function FindPeers() {
  const [peers, setPeers] = useState([]);
  const [search, setSearch] = useState("");
  const [skill, setSkill] = useState("");
  const [interest, setInterest] = useState("");
  const [experience, setExperience] = useState("");
  const [loading, setLoading] = useState(true);
  // Filters that were actually applied, for showing the match reason
  const [applied, setApplied] = useState({
    search: "",
    skill: "",
    interest: "",
  });
  const [error, setError] = useState("");

  // filters is passed in, so Clear Filters can load with empty values
  // without waiting for the state above to update.
  const loadPeers = useCallback(async (filters) => {
    setLoading(true);
    setError("");
    const params = new URLSearchParams();
    if (filters.search.trim()) params.append("search", filters.search.trim());
    if (filters.skill.trim()) params.append("skill", filters.skill.trim());
    if (filters.interest.trim())
      params.append("interest", filters.interest.trim());
    if (filters.experience) params.append("experience", filters.experience);

    try {
      const res = await api.get("/users/peers?" + params.toString());
      setPeers(res.data);
      setApplied({
        search: filters.search.trim(),
        skill: filters.skill.trim(),
        interest: filters.interest.trim(),
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPeers({ search: "", skill: "", interest: "", experience: "" });
  }, [loadPeers]);

  function handleSearch(e) {
    e.preventDefault();
    loadPeers({ search, skill, interest, experience });
  }

  function clearFilters() {
    setSearch("");
    setSkill("");
    setInterest("");
    setExperience("");
    loadPeers({ search: "", skill: "", interest: "", experience: "" });
  }

  // Carry the applied search/filter to the profile page in the link,
  // so the matching skill and interest chips stay highlighted there
  const profileParams = new URLSearchParams();
  if (applied.search) profileParams.append("search", applied.search);
  if (applied.skill) profileParams.append("skill", applied.skill);
  if (applied.interest) profileParams.append("interest", applied.interest);
  const profileQuery = profileParams.toString()
    ? "?" + profileParams.toString()
    : "";

  return (
    <div>
      <h1>Find Peers</h1>
      <p className="page-intro">
        Peers are sorted by match score. Best match comes first.
      </p>

      <form className="filters" onSubmit={handleSearch}>
        <div className="filter-field">
          <label htmlFor="filter-search">Search by name</label>
          <input
            id="filter-search"
            placeholder="e.g. Priya"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="filter-field">
          <label htmlFor="filter-skill">Skill</label>
          <input
            id="filter-skill"
            placeholder="e.g. React"
            value={skill}
            onChange={(e) => setSkill(e.target.value)}
          />
        </div>
        <div className="filter-field">
          <label htmlFor="filter-interest">Interest</label>
          <input
            id="filter-interest"
            placeholder="e.g. Frontend"
            value={interest}
            onChange={(e) => setInterest(e.target.value)}
          />
        </div>
        <div className="filter-field">
          <label htmlFor="filter-experience">Experience</label>
          <select
            id="filter-experience"
            value={experience}
            onChange={(e) => setExperience(e.target.value)}
          >
            <option value="">All experience</option>
            <option value="Fresher">Fresher</option>
            <option value="1-2 years">1-2 years</option>
            <option value="3+ years">3+ years</option>
          </select>
        </div>
        <button className="btn" type="submit" disabled={loading}>
          {loading ? "Searching..." : "Search"}
        </button>
        <button
          className="btn btn-outline"
          type="button"
          onClick={clearFilters}
          disabled={loading}
        >
          Clear Filters
        </button>
      </form>

      {error ? (
        <div className="empty-state">
          <p className="error" role="alert">
            {error}
          </p>
          <button
            className="btn"
            type="button"
            onClick={() =>
              loadPeers({ search, skill, interest, experience })
            }
          >
            Try Again
          </button>
        </div>
      ) : loading ? (
        <p className="muted">Loading peers...</p>
      ) : peers.length === 0 ? (
        <div className="empty-state">
          <p>No peers found. Try different filters.</p>
          <button className="btn btn-outline" type="button" onClick={clearFilters}>
            Clear Filters
          </button>
        </div>
      ) : (
        <>
        <p className="muted">
          {peers.length} {peers.length === 1 ? "peer" : "peers"} found
        </p>
        <div className="grid">
          {peers.map((peer) => (
            <div className="card" key={peer.id}>
              <div className="card-top">
                <h3>{peer.name}</h3>
                <span className="badge">{peer.matchScore}% match</span>
              </div>
              <p>{peer.headline || "MeetConnect user"}</p>
              <p className="muted">
                {peer.experienceLevel} | Rating:{" "}
                {peer.averageRating > 0
                  ? peer.averageRating + " / 5"
                  : "No rating yet"}
              </p>
              <p className="tags">
                {uniqueTags(peer.skills).map((item, index) => (
                  <span
                    className={
                      (applied.skill &&
                        item.toLowerCase() === applied.skill.toLowerCase()) ||
                      (applied.search &&
                        item
                          .toLowerCase()
                          .includes(applied.search.toLowerCase()))
                        ? "tag tag-matched"
                        : "tag"
                    }
                    key={item + "-" + index}
                  >
                    {item}
                  </span>
                ))}
                {uniqueTags(peer.interests, peer.skills || []).map((item, index) => (
                  <span
                    className={
                      (applied.interest &&
                        item.toLowerCase() ===
                          applied.interest.toLowerCase()) ||
                      (applied.search &&
                        item
                          .toLowerCase()
                          .includes(applied.search.toLowerCase()))
                        ? "tag tag-matched"
                        : "tag tag-interest"
                    }
                    key={"interest-" + item + "-" + index}
                  >
                    {item}
                  </span>
                ))}
              </p>
              {(applied.skill || applied.interest) && (
                <p className="muted">
                  Matched
                  {applied.skill ? " skill: " + applied.skill : ""}
                  {applied.skill && applied.interest ? " |" : ""}
                  {applied.interest ? " interest: " + applied.interest : ""}
                </p>
              )}
              <Link
                className="btn btn-small"
                to={"/peers/" + peer.id + profileQuery}
              >
                View Profile
              </Link>
            </div>
          ))}
        </div>
        </>
      )}
    </div>
  );
}

export default FindPeers;
