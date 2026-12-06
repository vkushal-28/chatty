import axios from "axios";

export const axiosInstance = axios.create({
  // VITE_API_URL: backend origin when it is hosted separately (e.g. https://my-api.onrender.com)
  baseURL: import.meta.env.VITE_API_URL
    ? `${import.meta.env.VITE_API_URL.replace(/\/+$/, "")}/api`
    : import.meta.env.MODE === "development"
    ? "http://localhost:5001/api"
    : "/api",
  withCredentials: true,
});
