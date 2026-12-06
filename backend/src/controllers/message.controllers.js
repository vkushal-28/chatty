import mongoose from "mongoose";
import User from "../models/user.model.js";
import Message from "../models/message.model.js";
import cloudinary from "../lib/cloudinary.js";
import { getReceiverSocketId, io } from "../lib/socket.js";

export const getUsersForSidebar = async (req, res) => {
  try {
    const loggedInUserId = req.user._id;
    const filteredUsers = await User.find({
      _id: { $ne: loggedInUserId },
    })
      .select("-password")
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
    const myId = req.user._id;

    // Get pagination parameters from query string, defaulting to page 1 and 10 messages per page
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const skip = (page - 1) * limit;

    const messages = await Message.find({
      $or: [
        { senderId: myId, receiverId: userToChatId },
        { senderId: userToChatId, receiverId: myId },
      ],
    })
      .sort({ createdAt: -1 }) // latest messages first
      .skip(skip)
      .limit(limit)
      .select("-password");

    const totalMessages = await Message.countDocuments({
      $or: [
        { senderId: myId, receiverId: userToChatId },
        { senderId: userToChatId, receiverId: myId },
      ],
    });

    const totalPages = Math.ceil(totalMessages / limit);

    return res.status(200).json({
      messages,
      pagination: {
        totalMessages,
        totalPages,
        currentPage: page,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    });
  } catch (error) {
    console.log("Error in getMessages controller", error.message);
    return res.status(500).json({ message: "Internal Server Error" });
  }
};

export const sendMessages = async (req, res) => {
  try {
    const { text, image } = req.body;
    const { id: receiverId } = req.params;
    const senderId = req.user._id;

    let imageUrl;
    if (image) {
      // upload base64 images on cloudinary
      const uploadResponse = await cloudinary.uploader.upload(image);
      imageUrl = uploadResponse.secure_url;
    }

    const newMessage = new Message({
      senderId,
      receiverId,
      text,
      image: imageUrl,
    });
    await newMessage.save();

    // Realtime functionality
    const receiverSocketId = getReceiverSocketId(receiverId);

    if (receiverSocketId) {
      io.to(receiverSocketId).emit("newMessage", newMessage);
    }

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
      { $set: { seen: true } }
    );

    // Read receipts: tell the sender (if online) that I've seen their messages
    if (result.modifiedCount > 0) {
      const senderSocketId = getReceiverSocketId(senderId);
      if (senderSocketId) {
        io.to(senderSocketId).emit("messagesSeen", { by: String(myId) });
      }
    }

    return res.status(200).json({ updated: result.modifiedCount });
  } catch (error) {
    console.log("Error in markMessagesAsSeen controller", error.message);
    return res.status(500).json({ message: "Internal Server Error" });
  }
};
