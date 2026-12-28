import { Link } from "react-router-dom";

function NotFound() {
  return (
    <div className="center-text">
      <h1>404 - Page Not Found</h1>
      <p className="page-intro">
        This page does not exist. It may have been moved, or the link may
        be wrong.
      </p>
      <Link className="btn" to="/">
        Go to Home
      </Link>
    </div>
  );
}

export default NotFound;
