import axios from "axios";

/**
 * Axios client dung chung cho moi service khi noi backend that (../backend).
 * Base URL doc tu bien moi truong VITE_API_URL (xem .env.example);
 * mac dinh la dev server cua backend.
 */
export const API_BASE_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3000";

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  headers: { "Content-Type": "application/json" },
});