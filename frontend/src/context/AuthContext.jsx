import React, { createContext, useContext, useEffect, useState } from "react";
import api from "../api/client";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      const raw = localStorage.getItem("gd_user");
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [token, setToken] = useState(() => localStorage.getItem("gd_token") || null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function hydrate() {
      const savedToken = localStorage.getItem("gd_token");
      if (!savedToken) {
        setLoading(false);
        return;
      }
      try {
        const res = await api.get("/auth/me");
        setUser(res.data);
        setToken(savedToken);
        localStorage.setItem("gd_user", JSON.stringify(res.data));
      } catch {
        localStorage.removeItem("gd_token");
        localStorage.removeItem("gd_user");
        setUser(null);
        setToken(null);
      } finally {
        setLoading(false);
      }
    }
    hydrate();

    const handleUnauthorized = () => {
      setUser(null);
      setToken(null);
    };
    window.addEventListener("gd:unauthorized", handleUnauthorized);
    return () => window.removeEventListener("gd:unauthorized", handleUnauthorized);
  }, []);

  const login = async (email, password) => {
    const res = await api.post("/auth/login", { email, password });
    const { access_token, user: userObj } = res.data;
    localStorage.setItem("gd_token", access_token);
    localStorage.setItem("gd_user", JSON.stringify(userObj));
    setToken(access_token);
    setUser(userObj);
    return userObj;
  };

  const register = async (name, email, password, role) => {
    const res = await api.post("/auth/register", { name, email, password, role });
    const { access_token, user: userObj } = res.data;
    localStorage.setItem("gd_token", access_token);
    localStorage.setItem("gd_user", JSON.stringify(userObj));
    setToken(access_token);
    setUser(userObj);
    return userObj;
  };

  const logout = () => {
    localStorage.removeItem("gd_token");
    localStorage.removeItem("gd_user");
    setToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, token, loading, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
