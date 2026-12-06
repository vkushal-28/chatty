import express from "express";
import {
  checkAuth,
  login,
  logout,
  signup,
  updateProfile,
} from "../controllers/auth.controllers.js";
import { protectRoute } from "../middleware/auth.middleware.js";
import { loginLimiter, signupLimiter } from "../middleware/rateLimit.middleware.js";

const router = express.Router();

// Rate limiting: only the endpoints that accept a password are limited, to slow down
// password guessing and mass sign-ups (limits are in rateLimit.middleware.js)
router.post("/signup", signupLimiter, signup);
router.post("/login", loginLimiter, login);
router.post("/logout", logout);
router.put("/update-profile", protectRoute, updateProfile);
router.get("/check", protectRoute, checkAuth);

export default router;
