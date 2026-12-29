import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

// Only logged-in users can open these pages.
// Remember the page they wanted, so after login they land back on it.
function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return <p className="center-text">Loading...</p>;
  }
  if (!user) {
    return (
      <Navigate to="/login" replace state={{ from: location.pathname + location.search + location.hash }} />
    );
  }
  return children;
}

export default ProtectedRoute;
