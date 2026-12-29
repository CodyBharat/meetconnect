import { useEffect } from "react";
import { Routes, Route, Link, useLocation } from "react-router-dom";
import Header from "./components/Header";
import ProtectedRoute from "./components/ProtectedRoute";
import Home from "./pages/Home";
import Login from "./pages/Login";
import Register from "./pages/Register";
import FindPeers from "./pages/FindPeers";
import PeerProfile from "./pages/PeerProfile";
import ScheduleSession from "./pages/ScheduleSession";
import MySessions from "./pages/MySessions";
import Profile from "./pages/Profile";
import Notifications from "./pages/Notifications";
import AiCoach from "./pages/AiCoach";
import Meetings from "./pages/Meetings";
import MeetingRoom from "./pages/MeetingRoom";
import NotFound from "./pages/NotFound";
import { useAuth } from "./context/AuthContext";

// Every new page starts at the top, not where the last page was scrolled
function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function App() {
  const { user, loading } = useAuth();
  return (
    <div className="app-shell">
      <ScrollToTop />
      <Header />
      <main className="container">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route
            path="/peers"
            element={
              <ProtectedRoute>
                <FindPeers />
              </ProtectedRoute>
            }
          />
          <Route
            path="/peers/:id"
            element={
              <ProtectedRoute>
                <PeerProfile />
              </ProtectedRoute>
            }
          />
          <Route
            path="/schedule/:peerId"
            element={
              <ProtectedRoute>
                <ScheduleSession />
              </ProtectedRoute>
            }
          />
          <Route
            path="/sessions"
            element={
              <ProtectedRoute>
                <MySessions />
              </ProtectedRoute>
            }
          />
          <Route
            path="/profile"
            element={
              <ProtectedRoute>
                <Profile />
              </ProtectedRoute>
            }
          />
          <Route
            path="/notifications"
            element={
              <ProtectedRoute>
                <Notifications />
              </ProtectedRoute>
            }
          />
          <Route
            path="/ai-coach"
            element={
              <ProtectedRoute>
                <AiCoach />
              </ProtectedRoute>
            }
          />
          <Route
            path="/meetings"
            element={
              <ProtectedRoute>
                <Meetings />
              </ProtectedRoute>
            }
          />
          <Route path="/meet/:code" element={<MeetingRoom />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
      <footer className="footer">
        <div className="footer-inner">
          <div className="footer-brand">
            <div className="footer-brand-name">
              <img src="/logo.svg?v=2" alt="" />
              MeetConnect
            </div>
            <p>
              Practice mock interviews with peers, get honest feedback,
              and build confidence before your real interview.
            </p>
          </div>
          <div className="footer-links">
            <h3>Explore</h3>
            <Link to="/">Home</Link>
            <Link to="/peers">Find Peers</Link>
            <Link to="/ai-coach">AI Coach</Link>
            <Link to="/meetings">Live Meetings</Link>
          </div>
          <div className="footer-links">
            <h3>Account</h3>
            {loading && !user ? (
              <span>Loading...</span>
            ) : user ? (
              <>
                <Link to="/sessions">My Sessions</Link>
                <Link to="/profile">Profile</Link>
                <Link to="/notifications">Notifications</Link>
              </>
            ) : (
              <>
                <Link to="/login">Login</Link>
                <Link to="/register">Register</Link>
              </>
            )}
          </div>
        </div>
        <div className="footer-bottom">
          MeetConnect — built by Bharat Sharma
        </div>
      </footer>
    </div>
  );
}

export default App;
