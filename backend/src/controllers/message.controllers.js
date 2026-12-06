import mongoose from "mongoose";
import User from "../models/user.model.js";
import Message from "../models/message.model.js";
import cloudinary from "../lib/cloudinary.js";
import { emitToUser, isUserOnline } from "../lib/socket.js";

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
    const { image } = req.body;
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
