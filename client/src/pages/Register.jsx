import { useRef, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

// Simple email format check, same idea as the Login page
function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function Register() {
  const { user, loading: authLoading, register } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const sendingRef = useRef(false);

  // Already logged in? Go to Find Peers instead of registering again.
  if (!authLoading && user) {
    return <Navigate to="/peers" replace />;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (sendingRef.current) return;
    setError("");
    const cleanName = name.trim();
    const cleanEmail = email.trim();
    if (!cleanName || !cleanEmail || !password) {
      setError("Please fill all fields");
      return;
    }
    if (!isValidEmail(cleanEmail)) {
      setError("Please enter a valid email address");
      return;
    }
    if (password.length < 6) {
      setError("Password should be at least 6 characters");
      return;
    }
    sendingRef.current = true;
    setLoading(true);
    try {
      await register(cleanName, cleanEmail, password);
      navigate("/profile");
    } catch (err) {
      // Server errors (for example "Email already registered") show here
      setError(err.message);
    } finally {
      sendingRef.current = false;
      setLoading(false);
    }
  }

  return (
    <div className="form-box">
      <h1>Create Account</h1>
      <p className="page-intro">
        Create your account, then add your skills and available time.
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <form onSubmit={handleSubmit} noValidate>
        <label htmlFor="register-name">Name</label>
        <input
          id="register-name"
          autoComplete="name"
          value={name}
          onChange={(e) => { setName(e.target.value); setError(""); }}
          disabled={loading}
          placeholder="Your full name"
        />
        <label htmlFor="register-email">Email</label>
        <input
          id="register-email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => { setEmail(e.target.value); setError(""); }}
          disabled={loading}
          placeholder="you@example.com"
        />
        <label htmlFor="register-password">Password</label>
        <input
          id="register-password"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => { setPassword(e.target.value); setError(""); }}
          disabled={loading}
          placeholder="At least 6 characters"
        />
        <p className="hint">Use at least 6 characters.</p>
        <button className="btn btn-full" type="submit" disabled={loading}>
          {loading ? "Creating account..." : "Register"}
        </button>
      </form>
      <p>
        Already have an account? <Link to="/login">Login</Link>
      </p>
    </div>
  );
}

export default Register;
