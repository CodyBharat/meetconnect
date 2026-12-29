import { useCallback, useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { api } from "../services/api";

function Header() {
  const { user, loading, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [unread, setUnread] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const unreadVersionRef = useRef(0);

  // Load the unread notification count for the header
  const loadUnread = useCallback(() => {
    if (!user) {
      setUnread(0);
      return;
    }
    const version = unreadVersionRef.current;
    api
      .get("/notifications")
      .then((res) => {
        // An older request must not overwrite a newer badge count
        // sent by Mark as Read while this request was running.
        if (version !== unreadVersionRef.current) return;
        const items = Array.isArray(res.data) ? res.data : [];
        // Prefer the server count; fall back to counting the list.
        const count =
          typeof res.unreadCount === "number"
            ? res.unreadCount
            : items.filter((item) => !item.isRead).length;
        setUnread(Math.max(0, count));
      })
      .catch(() => {
        // Keep the last known count on a network error instead of
        // wrongly showing zero unread notifications.
      });
  }, [user]);

  // Refresh on login / logout and on every page change.
  // Also re-check every 30 seconds and when the tab is focused
  // again, so a new notification from another user shows its
  // badge without a page reload.
  useEffect(() => {
    loadUnread();
    if (!user) return undefined;
    const timer = setInterval(loadUnread, 30000);
    window.addEventListener("focus", loadUnread);
    document.addEventListener("visibilitychange", loadUnread);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", loadUnread);
      document.removeEventListener("visibilitychange", loadUnread);
    };
  }, [loadUnread, location.pathname, user]);

  // Close the mobile menu whenever the page changes
  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  // Other pages fire this event after notifications change
  // (mark as read, session actions), so the count updates at once.
  useEffect(() => {
    function handleChange(event) {
      // Mark-as-read sends the new count, so the badge changes at
      // once without waiting for another server request.
      const count = event && event.detail && event.detail.unreadCount;
      if (typeof count === "number") {
        unreadVersionRef.current += 1;
        setUnread(Math.max(0, count));
      } else {
        loadUnread();
      }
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
            <NavLink
              to="/notifications"
              aria-label={
                unread > 0
                  ? "Notifications, " + unread + " unread"
                  : "Notifications"
              }
            >
              Notifications
              {unread > 0 && (
                <span className="notification-badge" aria-hidden="true">
                  {unread}
                </span>
              )}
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
