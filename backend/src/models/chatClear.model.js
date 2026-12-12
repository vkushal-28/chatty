import mongoose from "mongoose";

// ===== Delete chat: when a user deleted (cleared) their copy of a conversation =====
// "Delete chat" is for me only: my messages with otherUserId up to clearedAt are hidden
// from me (lib/chatClear.js), the other person keeps theirs. Deleting again moves
// clearedAt forward. Once both have deleted, messages older than both dates are removed
// from the database for real (lib/chatClear.js#purgeClearedMessages).
const chatClearSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, required: true }, // who deleted
    otherUserId: { type: mongoose.Schema.Types.ObjectId, required: true }, // the chat partner
    clearedAt: { type: Date, required: true },
  },
  { timestamps: true }
);

// Delete chat: one record per user and chat
chatClearSchema.index({ userId: 1, otherUserId: 1 }, { unique: true });

const ChatClear = mongoose.model("ChatClear", chatClearSchema);
export default ChatClear;
