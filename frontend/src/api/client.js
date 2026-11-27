import axios from "axios";

const envApiUrl = (import.meta.env.VITE_API_URL || "").trim();
const fallbackApiOrigin =
  typeof window !== "undefined"
    ? `${window.location.protocol}//${window.location.hostname}:8000`
    : "http://localhost:8000";

export const API_BASE = (envApiUrl || fallbackApiOrigin).replace(/\/+$/, "");

const envWsUrl = (import.meta.env.VITE_WS_URL || "").trim();
export const WS_BASE = (envWsUrl || API_BASE.replace(/^http/, "ws")).replace(/\/+$/, "");

const api = axios.create({
  baseURL: `${API_BASE}/api/v1`,
  timeout: 45000,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("gd_token");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const reqUrl = error?.config?.url || "";
    const isAuthAttempt = reqUrl.includes("/auth/login") || reqUrl.includes("/auth/register");
    if (error?.response?.status === 401 && !isAuthAttempt) {
      localStorage.removeItem("gd_token");
      localStorage.removeItem("gd_user");
      window.dispatchEvent(new Event("gd:unauthorized"));
    }
    return Promise.reject(error);
  }
);

export async function downloadVerdictPdf(verdictId, suggestedFilename = "garud_drishti_audit.pdf") {
  const response = await api.get(`/verdicts/${verdictId}/pdf`, {
    responseType: "blob",
  });
  const blob = new Blob([response.data], { type: "application/pdf" });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", suggestedFilename);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
}

export async function downloadDisputeEvidence(verdictId, disputeId, filename = "counter_evidence") {
  const response = await api.get(`/verdicts/${verdictId}/disputes/${disputeId}/evidence`, {
    responseType: "blob",
  });
  const url = window.URL.createObjectURL(new Blob([response.data]));
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
}

export default api;
