import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

// Simple email format check, same idea as the Register page
function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function Login() {
  const { user, loading: authLoading, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  // Page the user wanted before login (set by ProtectedRoute), else Find Peers
  const wanted =
    location.state && typeof location.state.from === "string"
      ? location.state.from
      : "";
  const from =
    wanted.startsWith("/") && !wanted.startsWith("/login") && !wanted.startsWith("/register")
      ? wanted
      : "/peers";

  // Already logged in? No need to show the login form again.
  if (!authLoading && user) {
    return <Navigate to={from} replace />;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    // One login request at a time: ignore extra clicks / Enter presses
    if (loading) return;
    setError("");
    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setError("Please enter email and password");
      return;
    }
    if (!isValidEmail(cleanEmail)) {
      setError("Please enter a valid email address");
      return;
    }
    setLoading(true);
    try {
      await login(cleanEmail, password);
      navigate(from, { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="form-box">
      <h1>Login</h1>
      <p className="page-intro">Welcome back. Login to continue.</p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <form onSubmit={handleSubmit} noValidate>
        <label htmlFor="login-email">Email</label>
        <input
          id="login-email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => { setEmail(e.target.value); setError(""); }}
          placeholder="you@example.com"
          disabled={loading}
        />
        <label htmlFor="login-password">Password</label>
        <input
          id="login-password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => { setPassword(e.target.value); setError(""); }}
          placeholder="Your password"
          disabled={loading}
        />
        <button
          className="btn btn-full"
          type="submit"
          disabled={loading}
          aria-busy={loading}
        >
          {loading ? "Logging in..." : "Login"}
        </button>
      </form>
      <p className="demo-hint">
        Demo login: demo@meetconnect.app / demo1234
      </p>
      <p>
        New here? <Link to="/register">Create an account</Link>
      </p>
    </div>
  );
}

export default Login;
