import mongoose from "mongoose";
import User from "../models/user.model.js";
import Message from "../models/message.model.js";
import cloudinary from "../lib/cloudinary.js";
import { emitToUser, isUserOnline } from "../lib/socket.js";
import { deleteImage } from "../lib/imageCleanup.js"; // Image deletion retry
import ChatClear from "../models/chatClear.model.js"; // Delete chat
import {
  cloudinaryIdFromUrl,
  getClearedChats,
  purgeClearedMessages,
  visibleToFilter,
} from "../lib/chatClear.js"; // Delete chat
import { REACTION_EMOJIS } from "../lib/reactions.js"; // Reactions
import { EDIT_WINDOW_MINUTES, SEARCH_MAX_QUERY_LENGTH } from "../lib/messageRules.js"; // Edit messages + Chat search

// Replies: how much of the original's text is copied into the quote
const REPLY_SNIPPET_LENGTH = 200;

export const getUsersForSidebar = async (req, res) => {
  try {
    const loggedInUserId = req.user._id;
    const filteredUsers = await User.find({
      _id: { $ne: loggedInUserId },
    })
      // Password leak guard: .lean() skips the model's toJSON, so exclude private fields here
      .select("-password -profilePicId")
      .lean();

    // Delete chat: skip messages of chats I deleted, up to when I deleted them, so a
    // deleted chat has no preview or unread badge until a new message arrives
    const clearedChats = await getClearedChats(loggedInUserId);
    const hiddenFromMe = [...clearedChats].flatMap(([otherId, clearedAt]) => {
      const other = new mongoose.Types.ObjectId(otherId);
      return [
        { senderId: other, receiverId: loggedInUserId, createdAt: { $lte: clearedAt } },
        { senderId: loggedInUserId, receiverId: other, createdAt: { $lte: clearedAt } },
      ];
    });
    const notHidden = hiddenFromMe.length ? { $nor: hiddenFromMe } : {};

    // Unread counts: number of unseen messages each user has sent me
    const unreadCounts = await Message.aggregate([
      { $match: { receiverId: loggedInUserId, seen: { $ne: true }, ...notHidden } },
      { $group: { _id: "$senderId", count: { $sum: 1 } } },
    ]);
    const unreadBySender = new Map(
      unreadCounts.map((u) => [String(u._id), u.count])
    );

    // Unread counts: latest message of each conversation, for the preview and sorting
    const lastMessages = await Message.aggregate([
      {
        $match: {
          $or: [{ senderId: loggedInUserId }, { receiverId: loggedInUserId }],
          ...notHidden, // Delete chat
        },
      },
      { $sort: { createdAt: -1 } },
      {
        $group: {
          _id: {
            $cond: [
              { $eq: ["$senderId", loggedInUserId] },
              "$receiverId",
              "$senderId",
            ],
          },
          message: { $first: "$$ROOT" },
        },
      },
    ]);
    const lastMessageByUser = new Map(
      lastMessages.map(({ _id, message }) => [
        String(_id),
        {
          _id: message._id, // Delete/Edit messages: lets clients update the preview live
          text: message.text,
          image: Boolean(message.image),
          deleted: Boolean(message.deleted), // Delete messages: preview says it was deleted
          senderId: message.senderId,
          createdAt: message.createdAt,
        },
      ])
    );

    // Unread counts: attach to each user; most recent conversation first, then by name
    const users = filteredUsers
      .map((user) => ({
        ...user,
        unreadCount: unreadBySender.get(String(user._id)) || 0,
        lastMessage: lastMessageByUser.get(String(user._id)) || null,
      }))
      .sort((a, b) => {
        const aTime = a.lastMessage ? new Date(a.lastMessage.createdAt) : 0;
        const bTime = b.lastMessage ? new Date(b.lastMessage.createdAt) : 0;
        return bTime - aTime || a.fullName.localeCompare(b.fullName);
      });

    return res.status(200).json(users);
  } catch (error) {
    console.log("Error in getUsersForSidebar controller", error.message);
    return res.status(500).json({ message: "Internal Server Error" });
  }
};

// export const getMessages = async (req, res) => {
//   try {
//     const { id: userToChatId } = req.params;
//     const myId = req.user._id;
//     const messages = await Message.find({
//       $or: [
//         { senderId: myId, receiverId: userToChatId },
//         { senderId: userToChatId, receiverId: myId },
//       ],
//     }).select("-password");
//     return res.status(200).json(messages);
//   } catch (error) {
//     console.log("Error in getMessages controller", error.message);
//     return res.status(500).json({ message: "Internal Server Error" });
//   }
// };

export const getMessages = async (req, res) => {
  try {
    const { id: userToChatId } = req.params;
    const { before } = req.query;
    const myId = req.user._id;

    if (!mongoose.isValidObjectId(userToChatId)) {
      return res.status(400).json({ message: "Invalid user id" });
    }
    if (before && !mongoose.isValidObjectId(before)) {
      return res.status(400).json({ message: "Invalid cursor" });
    }

    // Pagination: cursor-based. ?before=<messageId> returns messages older than that
    // message, so messages arriving while the user scrolls can't shift pages (which
    // skip/offset paging did, causing duplicates). limit defaults to 25, max 100.
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 25, 1), 100);

    const query = {
      $or: [
        { senderId: myId, receiverId: userToChatId },
        { senderId: userToChatId, receiverId: myId },
      ],
      ...(await visibleToFilter(myId, userToChatId)), // Delete chat: not what I deleted
    };

    if (before) {
      const cursor = await Message.findOne({ _id: before, ...query })
        .select("createdAt")
        .lean();
      if (!cursor) {
        return res.status(400).json({ message: "Invalid cursor" });
      }
      // Pagination: strictly older than the cursor; _id breaks createdAt ties
      query.$and = [
        {
          $or: [
            { createdAt: { $lt: cursor.createdAt } },
            { createdAt: cursor.createdAt, _id: { $lt: cursor._id } },
          ],
        },
      ];
    }

    // Pagination: fetch one extra to know whether older messages remain
    const results = await Message.find(query)
      .sort({ createdAt: -1, _id: -1 }) // latest messages first
      .limit(limit + 1);

    const hasNextPage = results.length > limit;
    const messages = hasNextPage ? results.slice(0, limit) : results;

    return res.status(200).json({
      messages,
      pagination: {
        hasNextPage,
        nextCursor: hasNextPage ? messages[messages.length - 1]._id : null,
      },
    });
  } catch (error) {
    console.log("Error in getMessages controller", error.message);
    return res.status(500).json({ message: "Internal Server Error" });
  }
};

// ===== Chat search: find messages in one chat whose text contains the query =====
// GET /api/messages/search/:id?q=<text> -> { results: [{ _id, createdAt }], limited }
// Case-insensitive substring match (the query is escaped, so it's matched literally,
// not as a regex). Deleted messages and image-only ones have no text, so never match.
// Newest first, like the message list; at most SEARCH_MAX_RESULTS (limited: true if
// there were more). The client then loads pages until a result is on screen.
const SEARCH_MAX_RESULTS = 500;
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const searchMessages = async (req, res) => {
  try {
    const { id: userToChatId } = req.params;
    const myId = req.user._id;
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";

    if (!mongoose.isValidObjectId(userToChatId)) {
      return res.status(400).json({ message: "Invalid user id" });
    }
    if (!q) {
      return res.status(400).json({ message: "Search text is required" });
    }
    if (q.length > SEARCH_MAX_QUERY_LENGTH) {
      return res.status(400).json({
        message: `Search text can be at most ${SEARCH_MAX_QUERY_LENGTH} characters`,
      });
    }

    const found = await Message.find({
      $or: [
        { senderId: myId, receiverId: userToChatId },
        { senderId: userToChatId, receiverId: myId },
      ],
      deleted: { $ne: true },
      text: { $regex: escapeRegex(q), $options: "i" },
      ...(await visibleToFilter(myId, userToChatId)), // Delete chat: not in what I deleted
    })
      .sort({ createdAt: -1, _id: -1 }) // same order as the message list
      .limit(SEARCH_MAX_RESULTS + 1)
      .select("_id createdAt")
      .lean();

    return res.status(200).json({
      results: found.slice(0, SEARCH_MAX_RESULTS),
      limited: found.length > SEARCH_MAX_RESULTS,
    });
  } catch (error) {
    console.log("Error in searchMessages controller", error.message);
    return res.status(500).json({ message: "Internal Server Error" });
  }
};

export const sendMessages = async (req, res) => {
  try {
    const { image, replyToId } = req.body; // Replies: replyToId = the message being answered
    const text = typeof req.body.text === "string" ? req.body.text.trim() : "";
    const { id: receiverId } = req.params;
    const senderId = req.user._id;

    // Send validation: valid, existing receiver other than me, and a non-empty message
    if (!mongoose.isValidObjectId(receiverId)) {
      return res.status(400).json({ message: "Invalid user id" });
    }
    if (String(receiverId) === String(senderId)) {
      return res.status(400).json({ message: "You can't message yourself" });
    }
    if (!text && !image) {
      return res.status(400).json({ message: "Message must have text or an image" });
    }
    if (image && (typeof image !== "string" || !image.startsWith("data:image/"))) {
      return res.status(400).json({ message: "Image must be an image data URL" });
    }
    if (!(await User.exists({ _id: receiverId }))) {
      return res.status(404).json({ message: "User not found" });
    }

    // Replies: the original must be a message of this same conversation (so nobody can
    // quote someone else's private chat by guessing an id); its snapshot is saved below
    let replyTo;
    if (replyToId !== undefined && replyToId !== null) {
      const original = mongoose.isValidObjectId(replyToId)
        ? await Message.findOne({
            _id: replyToId,
            deleted: { $ne: true }, // Delete messages: a deleted message can't be quoted
            ...(await visibleToFilter(senderId, receiverId)), // Delete chat: nor one I deleted
            $or: [
              { senderId, receiverId },
              { senderId: receiverId, receiverId: senderId },
            ],
          }).lean()
        : null;
      if (!original) {
        return res.status(400).json({ message: "The message you replied to wasn't found" });
      }
      replyTo = {
        _id: original._id,
        senderId: original.senderId,
        text: original.text?.slice(0, REPLY_SNIPPET_LENGTH),
        image: Boolean(original.image),
      };
    }

    let imageUrl;
    if (image) {
      // upload base64 images on cloudinary
      const uploadResponse = await cloudinary.uploader.upload(image);
      imageUrl = uploadResponse.secure_url;
    }

    const newMessage = new Message({
      senderId,
      receiverId,
      text: text || undefined,
      image: imageUrl,
      replyTo, // Replies: undefined for a normal message
      // Delivery status: an online receiver gets it right away over the socket below;
      // otherwise it's marked delivered when they next connect (lib/socket.js)
      delivered: isUserOnline(receiverId),
    });
    await newMessage.save();

    // Realtime functionality (Multi-tab: reaches every open tab of the receiver, and the
    // sender's other tabs too; clients dedupe by _id against the REST response)
    emitToUser(receiverId, "newMessage", newMessage);
    emitToUser(senderId, "newMessage", newMessage);

    return res.status(201).json(newMessage);
  } catch (error) {
    console.log("Error in sendMessages controller", error.message);
    return res.status(500).json({ message: "Internal Server Error" });
  }
};

// ===== Read receipts: mark all messages from :id to me as seen =====
// Called by the receiver when they open the chat or get a message while it's open;
// notifies the sender live with "messagesSeen" so their ticks turn into ✓✓.
export const markMessagesAsSeen = async (req, res) => {
  try {
    const { id: senderId } = req.params;
    const myId = req.user._id;

    if (!mongoose.isValidObjectId(senderId)) {
      return res.status(400).json({ message: "Invalid user id" });
    }

    const result = await Message.updateMany(
      // Read receipts: $ne also matches older messages saved before "seen" existed
      // Delete chat: messages I deleted unread stay unseen (I never saw them)
      { senderId, receiverId: myId, seen: { $ne: true }, ...(await visibleToFilter(myId, senderId)) },
      { $set: { seen: true, delivered: true } } // Delivery status: seen implies delivered
    );

    // Read receipts: tell the sender (if online) that I've seen their messages
    if (result.modifiedCount > 0) {
      emitToUser(senderId, "messagesSeen", { by: String(myId) });
    }

    return res.status(200).json({ updated: result.modifiedCount });
  } catch (error) {
    console.log("Error in markMessagesAsSeen controller", error.message);
    return res.status(500).json({ message: "Internal Server Error" });
  }
};

// ===== Reactions: set or remove my reaction on a message =====
// PUT /api/messages/reaction/:messageId with { emoji: "👍" } sets mine (replacing any
// other emoji I'd picked); { emoji: null } removes it. Only the two people in the chat
// may react. Both of them (every open tab) get "messageReaction" { messageId, reactions }
// so the chips under the bubble update live.
export const reactToMessage = async (req, res) => {
  try {
    const { messageId } = req.params;
    const { emoji } = req.body;
    const myId = req.user._id;

    if (!mongoose.isValidObjectId(messageId)) {
      return res.status(400).json({ message: "Invalid message id" });
    }
    if (emoji !== null && !REACTION_EMOJIS.includes(emoji)) {
      return res.status(400).json({ message: "Unsupported reaction" });
    }

    const participant = {
      _id: messageId,
      deleted: { $ne: true }, // Delete messages: no reactions on a deleted message
      $or: [{ senderId: myId }, { receiverId: myId }],
    };
    // Reactions: ONE atomic update that drops my old reaction and adds the new one (an
    // update pipeline: reactions = the others' reactions + mine). Two separate updates
    // ($pull, then $push) could interleave when clicks or tabs race (pull, pull, push,
    // push) and leave me with two reactions; with one update the last click simply wins.
    const message = await Message.findOneAndUpdate(
      participant,
      [
        {
          $set: {
            reactions: {
              $concatArrays: [
                {
                  $filter: {
                    input: { $ifNull: ["$reactions", []] },
                    cond: { $ne: ["$$this.userId", myId] },
                  },
                },
                emoji ? [{ userId: myId, emoji }] : [],
              ],
            },
          },
        },
      ],
      // updatePipeline: ignored by Mongoose 8, required by Mongoose 9 for pipeline updates
      { new: true, updatePipeline: true }
    );
    if (!message) {
      return res.status(404).json({ message: "Message not found" });
    }

    const payload = { messageId: String(message._id), reactions: message.reactions };
    emitToUser(message.senderId, "messageReaction", payload);
    emitToUser(message.receiverId, "messageReaction", payload);

    return res.status(200).json(payload);
  } catch (error) {
    console.log("Error in reactToMessage controller", error.message);
    return res.status(500).json({ message: "Internal Server Error" });
  }
};


// Delete/Edit messages: tell both people in the chat (every open tab)
const emitToChat = (message, event, payload) => {
  emitToUser(message.senderId, event, payload);
  emitToUser(message.receiverId, event, payload);
};

// ===== Delete messages: DELETE /api/messages/:messageId (the sender only) =====
// Deletes the message for both people: the text, image, quote and reactions are removed
// from the database and the message is flagged `deleted`, so both chats show "This
// message was deleted" in its place. Replies that quoted it are updated too.
// Both people get "messageDeleted" { messageId }.
export const deleteMessage = async (req, res) => {
  try {
    const { messageId } = req.params;
    if (!mongoose.isValidObjectId(messageId)) {
      return res.status(400).json({ message: "Invalid message id" });
    }

    // Delete messages: only my own, not-yet-deleted message (anything else -> 404, so
    // nobody can learn whether someone else's message id exists). `new: false` returns
    // the message as it was, so its image URL is still known for the Cloudinary cleanup.
    const message = await Message.findOneAndUpdate(
      { _id: messageId, senderId: req.user._id, deleted: { $ne: true } },
      {
        $set: { deleted: true, reactions: [] },
        $unset: { text: 1, image: 1, replyTo: 1, editedAt: 1 },
      },
      { new: false }
    );
    if (!message) {
      return res.status(404).json({ message: "Message not found" });
    }

    // Delete messages: also delete the photo file from Cloudinary, so it can't be opened
    // from an old link. Not awaited; if Cloudinary fails, the message stays deleted anyway
    // and Image deletion retry (lib/imageCleanup.js) keeps trying in the background.
    deleteImage(cloudinaryIdFromUrl(message.image));

    // Delete messages: quotes of it no longer show its text or photo
    await Message.updateMany(
      { "replyTo._id": message._id },
      { $set: { "replyTo.deleted": true }, $unset: { "replyTo.text": 1, "replyTo.image": 1 } }
    );

    const payload = { messageId: String(message._id) };
    emitToChat(message, "messageDeleted", payload);
    return res.status(200).json(payload);
  } catch (error) {
    console.log("Error in deleteMessage controller", error.message);
    return res.status(500).json({ message: "Internal Server Error" });
  }
};

// ===== Edit messages: PATCH /api/messages/:messageId { text } (the sender only) =====
// Changes the text of my own message within EDIT_WINDOW_MINUTES of sending it and sets
// editedAt (shown as "edited"). The text can be emptied only if the message has a photo.
// Quotes of it get the new text. Both people get "messageEdited" { messageId, text, editedAt }.
export const editMessage = async (req, res) => {
  try {
    const { messageId } = req.params;
    const text = typeof req.body.text === "string" ? req.body.text.trim() : "";
    if (!mongoose.isValidObjectId(messageId)) {
      return res.status(400).json({ message: "Invalid message id" });
    }

    const message = await Message.findOne({
      _id: messageId,
      senderId: req.user._id,
      deleted: { $ne: true },
    });
    if (!message) {
      return res.status(404).json({ message: "Message not found" });
    }
    if (Date.now() - message.createdAt > EDIT_WINDOW_MINUTES * 60_000) {
      return res
        .status(403)
        .json({ message: `Messages can only be edited for ${EDIT_WINDOW_MINUTES} minutes` });
    }
    if (!text && !message.image) {
      return res.status(400).json({ message: "Message can't be empty" });
    }

    message.text = text || undefined;
    message.editedAt = new Date();
    await message.save();

    // Edit messages: quotes of it show the new text (same length limit as when replying)
    await Message.updateMany(
      { "replyTo._id": message._id },
      text
        ? { $set: { "replyTo.text": text.slice(0, REPLY_SNIPPET_LENGTH) } }
        : { $unset: { "replyTo.text": 1 } }
    );

    const payload = {
      messageId: String(message._id),
      text: message.text ?? null,
      editedAt: message.editedAt,
    };
    emitToChat(message, "messageEdited", payload);
    return res.status(200).json(payload);
  } catch (error) {
    console.log("Error in editMessage controller", error.message);
    return res.status(500).json({ message: "Internal Server Error" });
  }
};

// ===== Delete chat: DELETE /api/messages/chat/:id — delete MY copy of a chat =====
// Hides every message with this user up to now from me only (ChatClear); they keep
// theirs, and new messages show up as usual. My other tabs are told with "chatCleared"
// { userId, clearedAt }. If they had deleted the chat too, messages older than both
// deletes are removed for real (lib/chatClear.js#purgeClearedMessages).
export const deleteChat = async (req, res) => {
  try {
    const { id: otherUserId } = req.params;
    const myId = req.user._id;

    if (!mongoose.isValidObjectId(otherUserId)) {
      return res.status(400).json({ message: "Invalid user id" });
    }
    if (String(otherUserId) === String(myId)) {
      return res.status(400).json({ message: "That's not a chat" });
    }
    if (!(await User.exists({ _id: otherUserId }))) {
      return res.status(404).json({ message: "User not found" });
    }

    const clearedAt = new Date();
    await ChatClear.updateOne(
      { userId: myId, otherUserId },
      { $set: { clearedAt } },
      { upsert: true }
    );
    await purgeClearedMessages(myId, otherUserId);

    const payload = { userId: String(otherUserId), clearedAt };
    emitToUser(myId, "chatCleared", payload); // only my own tabs: their copy is untouched
    return res.status(200).json(payload);
  } catch (error) {
    console.log("Error in deleteChat controller", error.message);
    return res.status(500).json({ message: "Internal Server Error" });
  }
};
