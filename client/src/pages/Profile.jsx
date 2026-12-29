import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { api } from "../services/api";

// Availability is edited as simple lines, one per line.
// Example: Monday 18:00-20:00
function availabilityToText(availability) {
  return (availability || [])
    .map((slot) => slot.day + " " + slot.startTime + "-" + slot.endTime)
    .join("\n");
}

const DAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

// Check every availability line. Returns { slots } when all lines are
// fine, or { error } with a clear message for the first bad line.
function parseAvailability(text) {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const slots = [];
  for (const line of lines) {
    const match = line.match(
      /^([A-Za-z]+)\s+(\d{1,2}:\d{2})-(\d{1,2}:\d{2})$/
    );
    if (!match) {
      return {
        error:
          'Availability line "' +
          line +
          '" is not in the right format. Use like: Monday 18:00-20:00',
      };
    }
    // Accept "monday" etc., save it as "Monday"
    const day =
      match[1].charAt(0).toUpperCase() + match[1].slice(1).toLowerCase();
    if (!DAYS.includes(day)) {
      return {
        error:
          '"' +
          match[1] +
          '" is not a valid day. Use Monday, Tuesday, Wednesday, Thursday, Friday, Saturday or Sunday.',
      };
    }
    const startTime = match[2];
    const endTime = match[3];
    const startParts = startTime.split(":").map(Number);
    const endParts = endTime.split(":").map(Number);
    if (
      startParts[0] > 23 ||
      startParts[1] > 59 ||
      endParts[0] > 23 ||
      endParts[1] > 59
    ) {
      return {
        error:
          'Time in "' + line + '" is not valid. Use 24-hour time like 18:00.',
      };
    }
    const startMinutes = startParts[0] * 60 + startParts[1];
    const endMinutes = endParts[0] * 60 + endParts[1];
    if (endMinutes <= startMinutes) {
      return {
        error:
          'In "' + line + '", end time should be after start time.',
      };
    }
    const pad = (value) => String(value).padStart(2, "0");
    slots.push({
      day,
      startTime: pad(startParts[0]) + ":" + pad(startParts[1]),
      endTime: pad(endParts[0]) + ":" + pad(endParts[1]),
    });
  }
  const unique = [];
  for (const slot of slots) {
    if (
      unique.some(
        (item) =>
          item.day === slot.day &&
          item.startTime === slot.startTime &&
          item.endTime === slot.endTime
      )
    ) {
      continue;
    }
    if (
      unique.some(
        (item) =>
          item.day === slot.day &&
          slot.startTime < item.endTime &&
          item.startTime < slot.endTime
      )
    ) {
      return {
        error:
          "Availability slots overlap on " +
          slot.day +
          ". Please keep one slot for that time.",
      };
    }
    unique.push(slot);
  }
  return { slots: unique };
}

// "React, react, DSA" -> ["React", "DSA"] (no repeats, case-insensitive)
function cleanList(text) {
  const seen = new Set();
  const result = [];
  text
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .forEach((item) => {
      const key = item.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        result.push(item);
      }
    });
  return result;
}

function Profile() {
  const { user, setUser } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState(user.name || "");
  const [headline, setHeadline] = useState(user.headline || "");
  const [bio, setBio] = useState(user.bio || "");
  const [skills, setSkills] = useState((user.skills || []).join(", "));
  const [interests, setInterests] = useState(
    (user.interests || []).join(", ")
  );
  const [experience, setExperience] = useState(
    user.experienceLevel || "Fresher"
  );
  const [availability, setAvailability] = useState(
    availabilityToText(user.availability)
  );
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const feedbackRef = useRef(null);
  const sendingRef = useRef(false);
  const navigateTimerRef = useRef(null);

  // If the saved login check finishes after this page opens, fill
  // the form from the fresh profile instead of an old saved copy.
  useEffect(() => {
    if (!user) return;
    setName(user.name || "");
    setHeadline(user.headline || "");
    setBio(user.bio || "");
    setSkills((user.skills || []).join(", "));
    setInterests((user.interests || []).join(", "));
    setExperience(user.experienceLevel || "Fresher");
    setAvailability(availabilityToText(user.availability));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user && user.id]);

  useEffect(
    () => () => {
      if (navigateTimerRef.current) clearTimeout(navigateTimerRef.current);
    },
    []
  );

  // Validation is shown beside Save Profile and scrolled into view,
  // so it is visible even when the user is at the bottom of the form.
  useEffect(() => {
    if ((error || message) && feedbackRef.current) {
      feedbackRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [error, message]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (sendingRef.current) return;
    setError("");
    setMessage("");
    if (!name.trim()) {
      setError("Name cannot be empty");
      return;
    }
    const parsed = parseAvailability(availability);
    if (parsed.error) {
      setError(parsed.error);
      return;
    }
    sendingRef.current = true;
    setLoading(true);
    try {
      const res = await api.put("/users/me", {
        name: name.trim(),
        headline: headline.trim(),
        bio: bio.trim(),
        skills: cleanList(skills),
        interests: cleanList(interests),
        experienceLevel: experience,
        availability: parsed.slots,
      });
      setUser(res.data);
      setMessage("Profile saved. Taking you to Find Peers...");
      navigateTimerRef.current = setTimeout(() => navigate("/peers"), 1500);
    } catch (err) {
      setError(err.message);
    } finally {
      sendingRef.current = false;
      setLoading(false);
    }
  }

  return (
    <div className="form-box form-wide">
      <h1>My Profile</h1>
      <p className="page-intro">
        A complete profile helps you get better peer matches.
      </p>
      <p className="muted">
        {user.email ? (
          <>
            Account email: <strong>{user.email}</strong>
            <br />
          </>
        ) : null}
        Rating:{" "}
        {user.averageRating > 0
          ? user.averageRating + " / 5"
          : "No rating yet"}{" "}
        | Total sessions: {user.totalSessions}
      </p>
      <form onSubmit={handleSubmit}>
        <label htmlFor="profile-name">Name</label>
        <input
          id="profile-name"
          autoComplete="name"
          value={name}
          onChange={(e) => { setName(e.target.value); setError(""); }}
          maxLength={100}
          disabled={loading}
        />
        <label htmlFor="profile-headline">Headline</label>
        <textarea
          id="profile-headline"
          className="headline-input"
          rows="2"
          value={headline}
          onChange={(e) => { setHeadline(e.target.value); setError(""); }}
          maxLength={150}
          disabled={loading}
          placeholder="Full stack student"
        />
        <label htmlFor="profile-bio">Bio</label>
        <textarea
          id="profile-bio"
          value={bio}
          onChange={(e) => { setBio(e.target.value); setError(""); }}
          maxLength={1000}
          disabled={loading}
          rows="3"
          placeholder="Write a few lines about yourself"
        />
        <label htmlFor="profile-skills">Skills (comma separated)</label>
        <input
          id="profile-skills"
          value={skills}
          onChange={(e) => { setSkills(e.target.value); setError(""); }}
          disabled={loading}
          placeholder="React, JavaScript, DSA"
        />
        <p className="hint">Separate skills with commas. Repeats are removed.</p>
        <label htmlFor="profile-interests">Interests (comma separated)</label>
        <input
          id="profile-interests"
          value={interests}
          onChange={(e) => { setInterests(e.target.value); setError(""); }}
          disabled={loading}
          placeholder="Frontend, Web Development"
        />
        <label htmlFor="profile-experience">Experience level</label>
        <select
          id="profile-experience"
          value={experience}
          onChange={(e) => { setExperience(e.target.value); setError(""); }}
          disabled={loading}
        >
          <option value="Fresher">Fresher</option>
          <option value="1-2 years">1-2 years</option>
          <option value="3+ years">3+ years</option>
        </select>
        <label htmlFor="profile-availability">
          Availability (one line per day)
        </label>
        <textarea
          id="profile-availability"
          value={availability}
          onChange={(e) => { setAvailability(e.target.value); setError(""); }}
          disabled={loading}
          rows="3"
          placeholder={"Monday 18:00-20:00\nSaturday 10:00-12:00"}
        />
        <p className="hint">
          Format: Day start-end, like Monday 18:00-20:00. End time should
          be after start time.
        </p>
        {error && (
          <p className="error" role="alert" ref={feedbackRef}>
            {error}
          </p>
        )}
        {message && (
          <p className="success" role="status" ref={feedbackRef}>
            {message}
          </p>
        )}
        <button className="btn btn-full" type="submit" disabled={loading}>
          {loading ? "Saving..." : "Save Profile"}
        </button>
      </form>
    </div>
  );
}

export default Profile;
