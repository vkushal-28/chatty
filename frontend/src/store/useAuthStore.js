import { create } from "zustand";
import {
  API_ORIGIN,
  axiosInstance,
  setUnauthorizedHandler,
} from "../lib/axios.js";
import toast from "react-hot-toast";
import { io } from "socket.io-client";

// Safari login fix: the socket connects to the same backend origin as axios
// (undefined = this page's origin, proxied by Vite in development)
const BASE_URL = API_ORIGIN || undefined;

// Safari login fix: shown when login succeeds but the browser didn't keep the cookie
const COOKIE_BLOCKED_MESSAGE =
  "Logged in, but your browser blocked the login cookie. Allow cookies for this site (in Safari: Settings → Privacy → turn off \"Prevent cross-site tracking\") or open the app on the same domain as its server.";

// Safari login fix: after login/signup, confirm the session cookie is actually sent back.
// If the browser dropped it, every later request would be unauthenticated.
const confirmSession = async () => {
  try {
    const res = await axiosInstance.get("/auth/check");
    return res.data;
  } catch {
    return null;
  }
};

export const useAuthStore = create((set, get) => ({
  authUser: null,
  isSigningUp: false,
  isLoggingIn: false,
  isUpdatingProfile: false,
  isCheckingAuth: true,
  onlineUsers: [],
  socket: null,

  checkAuth: async () => {
    try {
      const res = await axiosInstance.get("/auth/check");

      set({ authUser: res.data });
      get().connectSocket();
    } catch (error) {
      console.log("Error in checkAuth:", error);
      set({ authUser: null });
    } finally {
      set({ isCheckingAuth: false });
    }
  },

  signup: async (data) => {
    set({ isSigningUp: true });
    try {
      await axiosInstance.post("/auth/signup", data);
      // Safari login fix: only treat the user as logged in once the cookie works
      const user = await confirmSession();
      if (!user) {
        toast.error(COOKIE_BLOCKED_MESSAGE, { duration: 8000 });
        return;
      }
      set({ authUser: user });
      toast.success("Account created successfully");
      get().connectSocket();
    } catch (error) {
      toast.error(error.response?.data?.message || "Something went wrong");
    } finally {
      set({ isSigningUp: false });
    }
  },

  login: async (data) => {
    set({ isLoggingIn: true });
    try {
      await axiosInstance.post("/auth/login", data);
      // Safari login fix: only treat the user as logged in once the cookie works
      const user = await confirmSession();
      if (!user) {
        toast.error(COOKIE_BLOCKED_MESSAGE, { duration: 8000 });
        return;
      }
      set({ authUser: user });
      toast.success("Logged in successfully");

      get().connectSocket();
    } catch (error) {
      toast.error(error.response?.data?.message || "Something went wrong");
    } finally {
      set({ isLoggingIn: false });
    }
  },

  logout: async () => {
    try {
      await axiosInstance.post("/auth/logout");
      set({ authUser: null });
      toast.success("Logged out successfully");
      get().disconnectSocket();
    } catch (error) {
      toast.error(error.response?.data?.message || "Something went wrong");
    }
  },

  updateProfile: async (data) => {
    set({ isUpdatingProfile: true });
    try {
      const res = await axiosInstance.put("/auth/update-profile", data);
      set({ authUser: res.data });
      toast.success("Profile updated successfully");
    } catch (error) {
      console.log("error in update profile:", error);
      toast.error(error.response?.data?.message || "Something went wrong");
    } finally {
      set({ isUpdatingProfile: false });
    }
  },

  connectSocket: () => {
    const { authUser } = get();
    if (!authUser || get().socket?.connected) return;

    // The server identifies the user from the httpOnly jwt cookie.
    const socket = io(BASE_URL, {
      withCredentials: true,
    });
    socket.connect();

    set({ socket: socket });

    socket.on("getOnlineUsers", (userIds) => {
      set({ onlineUsers: userIds });
    });
  },
  disconnectSocket: () => {
    if (get().socket?.connected) get().socket.disconnect();
    set({ socket: null, onlineUsers: [] });
  },
}));

// ===== Session expiry: the server rejected a request as "not logged in" =====
// (cookie expired, cleared or blocked). Log out locally once and show one message,
// instead of leaving an empty app that looks logged in while every request fails.
setUnauthorizedHandler(() => {
  const { authUser, disconnectSocket } = useAuthStore.getState();
  if (!authUser) return;
  disconnectSocket();
  useAuthStore.setState({ authUser: null });
  toast.error("Your session has ended. Please log in again.", { id: "session-expired" });
});
