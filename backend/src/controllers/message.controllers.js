import mongoose from "mongoose";
import User from "../models/user.model.js";
import Message from "../models/message.model.js";
import cloudinary from "../lib/cloudinary.js";
import { emitToUser, isUserOnline } from "../lib/socket.js";
import { REACTION_EMOJIS } from "../lib/reactions.js"; // Reactions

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

    // Unread counts: number of unseen messages each user has sent me
    const unreadCounts = await Message.aggregate([
      { $match: { receiverId: loggedInUserId, seen: { $ne: true } } },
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
          text: message.text,
          image: Boolean(message.image),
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
      { senderId, receiverId: myId, seen: { $ne: true } },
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
      $or: [{ senderId: myId }, { receiverId: myId }],
    };
    // Reactions: two atomic updates (drop my old reaction, then add the new one), so two
    // quick clicks or two tabs can't leave me with two reactions on the same message
    let message = await Message.findOneAndUpdate(
      participant,
      { $pull: { reactions: { userId: myId } } },
      { new: true }
    );
    if (!message) {
      return res.status(404).json({ message: "Message not found" });
    }
    if (emoji) {
      message = await Message.findOneAndUpdate(
        participant,
        { $push: { reactions: { userId: myId, emoji } } },
        { new: true }
      );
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
