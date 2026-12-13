// ===== E2E tests: the backend that the Playwright tests (e2e/) run against =====
// Started by e2e/playwright.config.js, never by the app. It runs the real app (src/app.js)
// with:
//   - an in-memory MongoDB (mongodb-memory-server), so tests never touch Atlas;
//   - Cloudinary replaced by an in-memory fake: uploads are kept in a Map and served
//     from /api/e2e-cdn/image/upload/v1/<id>.<ext> (same path shape as Cloudinary, so
//     the app's id-from-URL logic works), deletions are recorded;
//   - test-only helper routes under /api/e2e (reset, create users, seed messages,
//     inspect the fake Cloudinary). They exist only in this process.
//
// Env vars are set BEFORE the app is imported, because modules read them at import time
// and dotenv never overrides variables that are already set, so backend/.env (real
// database, real Cloudinary keys) can't leak in.
const PORT = Number(process.env.E2E_BACKEND_PORT || 5101);
const FRONTEND_ORIGIN = process.env.E2E_FRONTEND_ORIGIN || "http://localhost:5174";
process.env.NODE_ENV = "development"; // E2E tests: plain-http cookies, like local dev
process.env.PORT = String(PORT);
process.env.JWT_SECRET = "e2e-secret";
process.env.CLIENT_URL = FRONTEND_ORIGIN; // E2E tests: the Vite server Playwright opens
process.env.CLOUDINARY_CLOUD_NAME = "e2e";
process.env.CLOUDINARY_API_KEY = "e2e";
process.env.CLOUDINARY_SECRET_KEY = "e2e";

import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { MongoMemoryServer } from "mongodb-memory-server";

const mongo = await MongoMemoryServer.create();
process.env.MONGODB_URI = mongo.getUri();
await mongoose.connect(mongo.getUri());

const [{ app, server, io }, { default: User }, { default: Message }, { default: cloudinary }] =
  await Promise.all([
    import("../src/app.js"),
    import("../src/models/user.model.js"),
    import("../src/models/message.model.js"),
    import("../src/lib/cloudinary.js"),
  ]);
const { resetRateLimits } = await import("../src/middleware/rateLimit.middleware.js");
await Promise.all([User.init(), Message.init()]); // E2E tests: build indexes (unique email…)

// ===== E2E tests: fake Cloudinary =====
const stored = new Map(); // public_id -> { contentType, data }
let destroyed = []; // public_ids the app asked to delete, in order
let uploadCount = 0;

cloudinary.uploader.upload = async (dataUrl, options = {}) => {
  const match = /^data:(image\/[\w.+-]+);base64,(.*)$/s.exec(dataUrl);
  if (!match) throw new Error("e2e fake Cloudinary only accepts image data URLs");
  const [, contentType, base64] = match;
  const ext = contentType.split("/")[1].replace("jpeg", "jpg").replace(/\+.*/, "");
  const publicId = `${options.folder ? `${options.folder}/` : ""}e2e-${++uploadCount}`;
  stored.set(publicId, { contentType, data: Buffer.from(base64, "base64") });
  // relative URL: the browser loads it through the Vite proxy (same origin)
  return {
    secure_url: `/api/e2e-cdn/image/upload/v1/${publicId}.${ext}`,
    public_id: publicId,
  };
};
cloudinary.uploader.destroy = async (publicId) => {
  destroyed.push(publicId);
  return { result: stored.delete(publicId) ? "ok" : "not found" };
};

app.get(/^\/api\/e2e-cdn\/image\/upload\/v1\/(.+)\.\w+$/, (req, res) => {
  const file = stored.get(req.params[0]);
  if (!file) return res.status(404).end();
  res.type(file.contentType).send(file.data);
});

// ===== E2E tests: helper routes for test setup and checks =====
app.get("/api/e2e/health", (req, res) => res.json({ ok: true }));

// empty the database, the rate limits and the fake Cloudinary (before every test)
app.post("/api/e2e/reset", async (req, res) => {
  const { collections } = mongoose.connection;
  await Promise.all(Object.values(collections).map((c) => c.deleteMany({})));
  await resetRateLimits();
  stored.clear();
  destroyed = [];
  res.json({ ok: true });
});

// create a user directly (signing up is rate limited); returns { _id, fullName, email, password }
app.post("/api/e2e/users", async (req, res) => {
  const { fullName, email, password } = req.body;
  const user = await User.create({
    fullName,
    email,
    password: await bcrypt.hash(password, 4), // low cost: tests only
  });
  res.json({ _id: String(user._id), fullName, email, password });
});

// insert messages directly: [{ from, to, text?, minutesAgo }] (oldest first is fine)
app.post("/api/e2e/messages", async (req, res) => {
  const docs = req.body.map(({ from, to, text, minutesAgo = 0, seen = false }) => ({
    senderId: from,
    receiverId: to,
    text,
    seen,
    delivered: seen,
    createdAt: new Date(Date.now() - minutesAgo * 60_000),
  }));
  const saved = await Message.insertMany(docs);
  res.json(saved.map((m) => String(m._id)));
});

// what the fake Cloudinary holds and what the app deleted
app.get("/api/e2e/cloudinary", (req, res) =>
  res.json({ stored: [...stored.keys()], destroyed })
);

server.listen(PORT, () => console.log(`e2e backend on http://localhost:${PORT}`));

// E2E tests: shut down cleanly when Playwright stops the server
const stop = async () => {
  io.close();
  server.close();
  await mongoose.disconnect();
  await mongo.stop();
  process.exit(0);
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
