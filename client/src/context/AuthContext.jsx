import { createContext, useContext, useEffect, useState } from "react";
import { api } from "../services/api";

const AuthContext = createContext(null);

// Read the last saved user, so the header does not flash
// "Login / Register" while we check the token on page reload.
function readSavedUser() {
  try {
    const saved = localStorage.getItem("meetconnect_user");
    return saved ? JSON.parse(saved) : null;
  } catch (err) {
    return null;
  }
}

export function AuthProvider({ children }) {
  const [user, setUserState] = useState(readSavedUser);
  const [loading, setLoading] = useState(true);

  // Keep the saved copy in step with the real user
  function setUser(nextUser) {
    setUserState(nextUser);
    if (nextUser) {
      localStorage.setItem("meetconnect_user", JSON.stringify(nextUser));
    } else {
      localStorage.removeItem("meetconnect_user");
    }
  }

  // On page load, check if a token is already saved
  useEffect(() => {
    const token = localStorage.getItem("meetconnect_token");
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    api
      .get("/auth/me")
      .then((res) => setUser(res.data))
      .catch((err) => {
        // Only a real 401 means the login is invalid. A network
        // or server problem must not throw away a valid login.
        if (err && err.status === 401) {
          localStorage.removeItem("meetconnect_token");
          setUser(null);
        }
      })
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function login(email, password) {
    const res = await api.post("/auth/login", { email, password });
    localStorage.setItem("meetconnect_token", res.data.token);
    setUser(res.data.user);
    setLoading(false);
    return res.data.user;
  }

  async function register(name, email, password) {
    const res = await api.post("/auth/register", { name, email, password });
    localStorage.setItem("meetconnect_token", res.data.token);
    setUser(res.data.user);
    setLoading(false);
    return res.data.user;
  }

  function logout() {
    localStorage.removeItem("meetconnect_token");
    setUser(null);
    setLoading(false);
  }

  return (
    <AuthContext.Provider
      value={{ user, setUser, loading, login, register, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
