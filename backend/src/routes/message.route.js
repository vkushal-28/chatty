import express from "express";
import {
  getMessages,
  getUsersForSidebar,
  markMessagesAsSeen,
  reactToMessage,
  sendMessages,
} from "../controllers/message.controllers.js";
import { protectRoute } from "../middleware/auth.middleware.js";

const router = express.Router();

router.get("/users", protectRoute, getUsersForSidebar);
router.get("/:id", protectRoute, getMessages);
router.post("/send/:id", protectRoute, sendMessages);
router.patch("/seen/:id", protectRoute, markMessagesAsSeen); // Read receipts: mark chat as seen
router.put("/reaction/:messageId", protectRoute, reactToMessage); // Reactions: set/remove mine

export default router;
