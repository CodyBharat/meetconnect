import { useCallback, useEffect, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { api } from "../services/api";

function Header() {
  const { user, loading, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [unread, setUnread] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);

  // Load the unread notification count for the header
  const loadUnread = useCallback(() => {
    if (!user) {
      setUnread(0);
      return;
    }
    api
      .get("/notifications")
      .then((res) => {
        const items = Array.isArray(res.data) ? res.data : [];
        const count = items.filter((item) => !item.isRead).length;
        setUnread(count);
      })
      .catch(() => setUnread(0));
  }, [user]);

  // Refresh on login / logout and on every page change
  useEffect(() => {
    loadUnread();
  }, [loadUnread, location.pathname]);

  // Close the mobile menu whenever the page changes
  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  // Other pages fire this event after notifications change
  // (mark as read, session actions), so the count updates at once.
  useEffect(() => {
    function handleChange() {
      loadUnread();
    }
    window.addEventListener("meetconnect-notifications-changed", handleChange);
    return () => {
      window.removeEventListener(
        "meetconnect-notifications-changed",
        handleChange
      );
    };
  }, [loadUnread]);

  function handleLogout() {
    setMenuOpen(false);
    logout();
    setUnread(0);
    navigate("/login");
  }

  const firstName =
    user && user.name ? user.name.trim().split(" ")[0] : "";

  return (
    <header className={user ? "header header-signed-in" : "header"}>
      <Link to="/" className="logo">
        <img src="/logo.svg?v=2" alt="MeetConnect logo" />
        MeetConnect
      </Link>
      <button
        type="button"
        className="menu-toggle"
        aria-expanded={menuOpen}
        aria-controls="main-navigation"
        aria-label={menuOpen ? "Close menu" : "Open menu"}
        onClick={() => setMenuOpen((open) => !open)}
      >
        <span aria-hidden="true">{menuOpen ? "✕" : "☰"}</span>
        Menu
      </button>
      <nav id="main-navigation" className={menuOpen ? "nav nav-open" : "nav"}>
        <NavLink to="/" end>
          Home
        </NavLink>
        {loading && !user ? (
          <span className="nav-user" aria-hidden="true">
            Loading...
          </span>
        ) : user ? (
          <>
            <NavLink to="/peers">Find Peers</NavLink>
            <NavLink to="/sessions">My Sessions</NavLink>
            <NavLink to="/ai-coach">AI Coach</NavLink>
            <NavLink to="/meetings">Live Meetings</NavLink>
            <NavLink to="/notifications">
              Notifications{unread > 0 ? " (" + unread + ")" : ""}
            </NavLink>
            <NavLink to="/profile">Profile</NavLink>
            {firstName && <span className="nav-user">Hi, {firstName}</span>}
            <button className="btn btn-small" onClick={handleLogout}>
              Logout
            </button>
          </>
        ) : (
          <>
            <NavLink to="/login">Login</NavLink>
            <NavLink to="/register">Register</NavLink>
          </>
        )}
      </nav>
    </header>
  );
}

export default Header;
