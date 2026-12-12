import ChatClear from "../models/chatClear.model.js";
import Message from "../models/message.model.js";
import { deleteImage } from "./imageCleanup.js";

// ===== Delete chat: hide a deleted chat's old messages from the user who deleted it =====

// Delete chat: when `userId` last deleted their chat with `otherUserId` (or null)
export const getClearedAt = async (userId, otherUserId) => {
  const record = await ChatClear.findOne({ userId, otherUserId }).lean();
  return record?.clearedAt ?? null;
};

// Delete chat: extra query condition that keeps only messages `userId` can still see
// in their chat with `otherUserId` (newer than their last delete). {} if never deleted.
export const visibleToFilter = async (userId, otherUserId) => {
  const clearedAt = await getClearedAt(userId, otherUserId);
  return clearedAt ? { createdAt: { $gt: clearedAt } } : {};
};

// Delete chat: every chat `userId` has deleted, as Map(otherUserId string -> clearedAt)
export const getClearedChats = async (userId) => {
  const records = await ChatClear.find({ userId }).lean();
  return new Map(records.map((r) => [String(r.otherUserId), r.clearedAt]));
};

// Delete chat: once BOTH people have deleted the chat, nobody can see messages older
// than the earlier of the two deletes, so remove them from the database for real, and
// their photos from Cloudinary (in the background, through Image deletion retry).
// Returns how many messages were removed.
export const purgeClearedMessages = async (userA, userB) => {
  const [a, b] = await Promise.all([getClearedAt(userA, userB), getClearedAt(userB, userA)]);
  if (!a || !b) return 0;
  const cutoff = a < b ? a : b;

  const conversation = {
    $or: [
      { senderId: userA, receiverId: userB },
      { senderId: userB, receiverId: userA },
    ],
    createdAt: { $lte: cutoff },
  };
  const photos = await Message.find({ ...conversation, image: { $exists: true, $ne: null } })
    .select("image")
    .lean();
  const { deletedCount } = await Message.deleteMany(conversation);

  // one at a time, so a big chat doesn't hit Cloudinary with hundreds of calls at once;
  // failures are queued and retried by lib/imageCleanup.js
  const ids = photos.map((p) => cloudinaryIdFromUrl(p.image)).filter(Boolean);
  if (ids.length) {
    (async () => {
      for (const id of ids) await deleteImage(id);
    })();
  }
  return deletedCount;
};

// Delete messages / Delete chat: Cloudinary's id for an uploaded chat image, from its URL
// (…/image/upload/v1712345678/abc123.jpg -> "abc123"; folders are kept: "a/b/abc123")
export const cloudinaryIdFromUrl = (url) => {
  const match = /\/upload\/(?:v\d+\/)?(.+?)(?:\.[a-z0-9]+)?$/i.exec(url || "");
  return match?.[1] ?? null;
};
