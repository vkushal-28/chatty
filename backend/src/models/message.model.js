import mongoose from "mongoose";

const messageSchema = new mongoose.Schema(
  {
    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    receiverId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    text: {
      type: String,
    },
    image: {
      type: String,
    },
    // Read receipts: set to true once the receiver has opened the chat
    seen: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

// Indexes: a conversation's messages newest first (getMessages, the sidebar's last
// message per chat, the send/seen queries)...
messageSchema.index({ senderId: 1, receiverId: 1, createdAt: -1 });
// ...and my unseen messages (sidebar unread counts, markMessagesAsSeen)
messageSchema.index({ receiverId: 1, seen: 1 });

const Message = mongoose.model("Message", messageSchema);
export default Message;
