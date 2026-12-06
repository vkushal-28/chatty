import rateLimit, { MemoryStore } from "express-rate-limit";

// Rate limiting: explicit in-memory stores (same as the default), so automated tests can
// reset the counters between tests with resetRateLimits()
const loginStore = new MemoryStore();
const signupStore = new MemoryStore();

// Rate limiting: per client IP. Behind a reverse proxy (production) the real IP comes
// from X-Forwarded-For, which is why index.js sets "trust proxy" in production.
const tooMany = (what) => ({
  message: `Too many ${what}. Please try again later.`,
});

// Rate limiting: 10 failed logins per 15 minutes; successful logins don't count, so a
// user who gets their password right is never blocked by earlier typos
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  store: loginStore,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: tooMany("login attempts"),
});

// Rate limiting: 5 sign-ups per hour
export const signupLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  store: signupStore,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: tooMany("sign-ups"),
});

// Automated tests: forget all counted requests
export const resetRateLimits = async () => {
  await Promise.all([loginStore.resetAll(), signupStore.resetAll()]);
};
