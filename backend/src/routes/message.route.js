import express from "express";
import {
  deleteChat,
  deleteMessage,
  editMessage,
  getMessages,
  getUsersForSidebar,
  markMessagesAsSeen,
  reactToMessage,
  searchMessages,
  sendMessages,
} from "../controllers/message.controllers.js";
import { protectRoute } from "../middleware/auth.middleware.js";

const router = express.Router();

router.get("/users", protectRoute, getUsersForSidebar);
router.get("/search/:id", protectRoute, searchMessages); // Chat search: find matching messages
router.get("/:id", protectRoute, getMessages);
router.post("/send/:id", protectRoute, sendMessages);
router.patch("/seen/:id", protectRoute, markMessagesAsSeen); // Read receipts: mark chat as seen
router.put("/reaction/:messageId", protectRoute, reactToMessage); // Reactions: set/remove mine
router.patch("/:messageId", protectRoute, editMessage); // Edit messages: change my message's text
router.delete("/chat/:id", protectRoute, deleteChat); // Delete chat: my copy of a chat
router.delete("/:messageId", protectRoute, deleteMessage); // Delete messages: delete mine for everyone

export default router;
