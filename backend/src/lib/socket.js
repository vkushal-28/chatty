import { Server } from "socket.io";
import http from "http";
import express from "express";
import dotenv from "dotenv";
import jwt from "jsonwebtoken";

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

// used to store online users
const userSocketMap = {}; //{userId: socketId }

export function getReceiverSocketId(userId) {
  return userSocketMap[userId];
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
  userSocketMap[userId] = socket.id;

  // io.emit() is used to send events to all the connected clients
  io.emit("getOnlineUsers", Object.keys(userSocketMap));

  // ===== Typing indicator: relay "typing"/"stopTyping" to the receiver only; =====
  // the senderId comes from the authenticated socket, so it cannot be faked.
  for (const event of ["typing", "stopTyping"]) {
    socket.on(event, (payload) => {
      const receiverSocketId = userSocketMap[payload?.receiverId];
      if (receiverSocketId) {
        io.to(receiverSocketId).emit(event, { senderId: userId });
      }
    });
  }

  socket.on("disconnect", () => {
    // console.log("A user disconnected", socket.id);
    if (userSocketMap[userId] === socket.id) delete userSocketMap[userId];
    io.emit("getOnlineUsers", Object.keys(userSocketMap));
  });
});

export { io, app, server };
