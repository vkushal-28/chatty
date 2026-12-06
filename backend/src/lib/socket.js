import { Server } from "socket.io";
import http from "http";
import express from "express";
import dotenv from "dotenv";
import jwt from "jsonwebtoken";
import Message from "../models/message.model.js";
import User from "../models/user.model.js";

dotenv.config();

// Allowed frontend origins: comma-separated CLIENT_URL env var (e.g. your deployed
// frontend URL), plus the Vite dev server. Trailing slashes are stripped because
// browsers send the Origin header without one.
export const allowedOrigins = [
  "http://localhost:5173",
  ...(process.env.CLIENT_URL || "")
    .split(",")
    .map((url) => url.trim().replace(/\/+$/, ""))
    .filter(Boolean),
];

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    credentials: true,
  },
});

// Multi-tab: a user can have several sockets (tabs/devices) at once. Each socket joins
// a room named after its userId, and events are emitted to that room, so every tab
// receives them. userSockets tracks the open sockets per user for the online list.
const userSockets = new Map(); // userId -> Set<socketId>

const getOnlineUserIds = () => [...userSockets.keys()];

// Multi-tab: send an event to every open socket of a user (no-op if they're offline)
export function emitToUser(userId, event, payload) {
  io.to(String(userId)).emit(event, payload);
}

// Delivery status: a user with at least one open socket receives messages instantly
export function isUserOnline(userId) {
  return userSockets.has(String(userId));
}

// ===== Delivery status: messages sent while a user was offline =====
// When they connect, mark their undelivered messages as delivered and tell each
// sender, whose open chat then turns ✓ into a grey ✓✓.
async function deliverPendingMessages(userId) {
  try {
    const pending = { receiverId: userId, delivered: { $ne: true } };
    const senderIds = await Message.distinct("senderId", pending);
    if (senderIds.length === 0) return;
    await Message.updateMany(pending, { $set: { delivered: true } });
    for (const senderId of senderIds) {
      emitToUser(senderId, "messagesDelivered", { to: userId });
    }
  } catch (error) {
    console.log("Error delivering pending messages:", error.message);
  }
}

// ===== Last seen: remember when a user's last socket closed and tell everyone =====
// Clients keep it on each sidebar user and show it in the chat header while offline.
async function recordLastSeen(userId) {
  const lastSeen = new Date();
  io.emit("userLastSeen", { userId, lastSeen });
  try {
    await User.updateOne({ _id: userId }, { $set: { lastSeen } });
  } catch (error) {
    console.log("Error saving last seen:", error.message);
  }
}

function readCookie(cookieHeader, name) {
  for (const part of (cookieHeader || "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

// ===== Socket authentication =====
// Authenticate every connection from the httpOnly jwt cookie, so a client cannot
// claim to be another user (the userId is never taken from the client).
io.use((socket, next) => {
  try {
    const token = readCookie(socket.handshake.headers.cookie, "jwt");
    if (!token) return next(new Error("Unauthorized - No Token Provided"));

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    socket.userId = String(decoded.userId);
    next();
  } catch {
    next(new Error("Unauthorized - Invalid Token"));
  }
});

io.on("connection", (socket) => {
  //   console.log("A user connected", socket.id);

  const userId = socket.userId;
  // Multi-tab: join the user's room and register this socket
  socket.join(userId);
  if (!userSockets.has(userId)) userSockets.set(userId, new Set());
  userSockets.get(userId).add(socket.id);

  // io.emit() is used to send events to all the connected clients
  io.emit("getOnlineUsers", getOnlineUserIds());

  deliverPendingMessages(userId); // Delivery status: they're online now

  // ===== Typing indicator: relay "typing"/"stopTyping" to the receiver only; =====
  // the senderId comes from the authenticated socket, so it cannot be faked.
  for (const event of ["typing", "stopTyping"]) {
    socket.on(event, (payload) => {
      if (typeof payload?.receiverId !== "string") return;
      emitToUser(payload.receiverId, event, { senderId: userId });
    });
  }

  socket.on("disconnect", () => {
    // Multi-tab: the user stays online until their last socket closes
    const sockets = userSockets.get(userId);
    sockets?.delete(socket.id);
    if (sockets?.size === 0) {
      userSockets.delete(userId);
      recordLastSeen(userId); // Last seen: only when the last tab closes
    }
    io.emit("getOnlineUsers", getOnlineUserIds());
  });
});

export { io, app, server };
