// ===== Automated tests: shared setup =====
// Each test file runs in its own process (node --test) with a fresh in-memory MongoDB,
// so tests never touch the real database and files can't affect each other.
//
// Env vars are set BEFORE the app is imported (dynamic import below), because modules
// like lib/socket.js read them at import time. dotenv never overrides variables that are
// already set, so a local backend/.env can't leak into the tests.
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-secret";
process.env.CLOUDINARY_CLOUD_NAME = "test";
process.env.CLOUDINARY_API_KEY = "test";
process.env.CLOUDINARY_SECRET_KEY = "test";

import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { MongoMemoryServer } from "mongodb-memory-server";
import { io as ioClient } from "socket.io-client";

let mongo;
let modules;

// Automated tests: start the in-memory database and load the app once per test file
export async function setup() {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  const [{ app, server, io }, { default: User }, { default: Message }, { default: cloudinary }] =
    await Promise.all([
      import("../src/app.js"),
      import("../src/models/user.model.js"),
      import("../src/models/message.model.js"),
      import("../src/lib/cloudinary.js"),
    ]);
  await Promise.all([User.init(), Message.init()]); // build indexes (unique email etc.)
  modules = { app, server, io, User, Message, cloudinary };
  return modules;
}

// Automated tests: stop everything so the test process can exit
export async function teardown() {
  modules?.io.close();
  if (modules?.server.listening) await new Promise((r) => modules.server.close(r));
  await mongoose.disconnect();
  await mongo?.stop();
}

// Automated tests: empty all collections and reset rate limits between tests
export async function resetDb() {
  const { collections } = mongoose.connection;
  await Promise.all(Object.values(collections).map((c) => c.deleteMany({})));
  const { resetRateLimits } = await import("../src/middleware/rateLimit.middleware.js");
  await resetRateLimits();
}

// Automated tests: create a user directly in the database (faster than signing up,
// and doesn't use up the signup rate limit). Returns the user and a valid auth cookie.
export async function createUser({
  fullName = "Test User",
  email = `user${Math.random().toString(36).slice(2, 8)}@example.com`,
  password = "Password1",
} = {}) {
  const user = await modules.User.create({
    fullName,
    email,
    password: await bcrypt.hash(password, 4),
  });
  return { user, id: String(user._id), cookie: authCookie(user._id), password };
}

// Automated tests: the jwt cookie a logged-in browser would send
export const authCookie = (userId) =>
  `jwt=${jwt.sign({ userId }, process.env.JWT_SECRET, { expiresIn: "1h" })}`;

// Automated tests: read the jwt cookie a response set ("jwt=..."), or null
export const cookieFrom = (res) =>
  (res.headers["set-cookie"] || []).find((c) => c.startsWith("jwt="))?.split(";")[0] ?? null;

// ===== Automated tests: sockets =====
// Start the HTTP + Socket.IO server on a random free port (for socket tests)
export async function listen() {
  await new Promise((r) => modules.server.listen(0, r));
  return `http://localhost:${modules.server.address().port}`;
}

// Connect a socket like a browser tab would (auth comes from the jwt cookie);
// resolves once the server has registered it (first getOnlineUsers).
export function connectSocket(url, cookie) {
  return new Promise((resolve, reject) => {
    const socket = ioClient(url, {
      extraHeaders: cookie ? { cookie } : {},
      transports: ["websocket"],
      forceNew: true,
      reconnection: false,
    });
    socket.once("getOnlineUsers", () => resolve(socket));
    socket.once("connect_error", reject);
  });
}

// Wait for one event on a socket; resolves with its payload, or null after `ms`
export const nextEvent = (socket, event, ms = 2000) =>
  new Promise((resolve) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      resolve(null);
    }, ms);
    const handler = (payload) => {
      clearTimeout(timer);
      resolve(payload);
    };
    socket.once(event, handler);
  });

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
