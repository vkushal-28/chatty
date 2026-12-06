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
    // Delivery status: set to true once the message reached the receiver's device
    // (they were online when it was sent, or they connected later). Seen implies delivered.
    delivered: {
      type: Boolean,
      default: false,
    },
    // Read receipts: set to true once the receiver has opened the chat
    seen: {
      type: Boolean,
      default: false,
    },
    // Replies: a snapshot of the message this one answers, copied at send time. A copy
    // (not just an id) means the quote can be shown even when the original isn't loaded
    // (older page) without an extra request. `_id` lets the client jump to the original.
    replyTo: {
      type: new mongoose.Schema(
        {
          _id: { type: mongoose.Schema.Types.ObjectId, required: true },
          senderId: { type: mongoose.Schema.Types.ObjectId, required: true },
          text: String, // shortened to REPLY_SNIPPET_LENGTH characters
          image: Boolean, // the original had a photo (shown as "📷 Photo")
          // Delete messages: the original was deleted (its text/image are then removed here too)
          deleted: Boolean,
        },
        { _id: false }
      ),
      default: undefined,
    },
    // Delete messages: the sender deleted it for everyone. The document stays (so the
    // conversation's order and pagination cursors keep working) but its text, image,
    // quote and reactions are wiped, so the content is really gone from the database.
    deleted: {
      type: Boolean,
      default: false,
    },
    // Edit messages: when the text was last changed (shown as "edited"); unset if never
    editedAt: {
      type: Date,
    },
    // Reactions: at most one per person ({ userId, emoji }); picking another emoji
    // replaces theirs, removing it deletes the entry
    reactions: {
      type: [
        new mongoose.Schema(
          {
            userId: { type: mongoose.Schema.Types.ObjectId, required: true },
            emoji: { type: String, required: true },
          },
          { _id: false }
        ),
      ],
      default: [],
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
