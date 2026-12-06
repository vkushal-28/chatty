import { create } from "zustand";
import toast from "react-hot-toast";
import { axiosInstance } from "../lib/axios";
import { useAuthStore } from "./useAuthStore";

const initialPaginationData = {
  totalMessages: 0,
  totalPages: 1,
  currentPage: 1,
  messagesLoaded: 20,
  hasNextPage: true,
  hasPrevPage: false,
};

// ===== Typing indicator: timings and sender-side state (ms) =====
const TYPING_IDLE_MS = 2000; // sender: send stopTyping after this long without a keystroke
const TYPING_EXPIRE_MS = 4000; // receiver: hide the indicator if no update arrives
let typingIdleTimer = null;
let typingExpireTimer = null;
let typingTo = null; // receiver id we last sent "typing" to
let lastTypingEmit = 0;

export const useChatStore = create((set, get) => ({
  isSelectedUserTyping: false, // Typing indicator: true while the open chat's user is typing
  messages: [],
  users: [],
  selectedUser: null,
  isUsersLoading: false,
  isMessagesLoading: false,
  pagination: initialPaginationData,

  getUsers: async () => {
    set({ isUsersLoading: true });
    try {
      const res = await axiosInstance.get("/messages/users");
      set({ users: res.data });
    } catch (error) {
      toast.error(error.response?.data?.message || "Something went wrong");
    } finally {
      set({ isUsersLoading: false });
    }
  },

  // Modify the getMessages function to append messages
  getMessages: async ({ userId, page = 1, limit = 25 }) => {
    set({ isMessagesLoading: true });

    try {
      const res = await axiosInstance.get(
        `/messages/${userId}?page=${page}&limit=${limit}`
      );
      const { messages, pagination } = res.data;

      // Append new messages when the page is greater than 1
      if (page > 1) {
        set({
          messages: [...get().messages, ...messages],
          pagination,
        });
      } else {
        // Replace messages when it's the first page
        set({
          messages,
          pagination,
        });
      }
    } catch (error) {
      toast.error(error.response?.data?.message || "Something went wrong");
    } finally {
      set({ isMessagesLoading: false });
    }
  },

  resetMessages: () => {
    set({
      messages: [],
      pagination: initialPaginationData,
    });
  },

  sendMessage: async (messageData) => {
    const { selectedUser, messages } = get();
    try {
      const res = await axiosInstance.post(
        `/messages/send/${selectedUser._id}`,
        messageData
      );
      set({
        messages: [res.data, ...messages], // Insert the new message at the start
      });
    } catch (error) {
      toast.error(error.response?.data?.message || "Something went wrong");
    }
  },

  subscribeToMessages: () => {
    const { selectedUser } = get();
    if (!selectedUser) return;

    const socket = useAuthStore.getState().socket;
    if (!socket) return;

    socket.on("newMessage", (newMessage) => {
      // Ensure the message is only added for the selected user
      if (newMessage.senderId === selectedUser._id) {
        clearTimeout(typingExpireTimer); // Typing indicator: hide once their message arrives
        set({
          messages: [newMessage, ...get().messages], // Insert at the start for reverse order
          isSelectedUserTyping: false,
        });
        get().markMessagesAsSeen(selectedUser._id); // Read receipts: chat is open, so it's seen
      }
    });

    // Read receipts: the open chat's user has seen my messages -> show ✓✓ on them
    socket.on("messagesSeen", ({ by }) => {
      if (by !== selectedUser._id) return;
      set({
        messages: get().messages.map((m) =>
          m.receiverId === by && !m.seen ? { ...m, seen: true } : m
        ),
      });
    });

    // Typing indicator (receiver): show "typing…" for the open chat, auto-hide after TYPING_EXPIRE_MS
    socket.on("typing", ({ senderId }) => {
      if (senderId !== selectedUser._id) return;
      set({ isSelectedUserTyping: true });
      clearTimeout(typingExpireTimer);
      typingExpireTimer = setTimeout(
        () => set({ isSelectedUserTyping: false }),
        TYPING_EXPIRE_MS
      );
    });

    // Typing indicator (receiver): hide "typing…" when the sender stops
    socket.on("stopTyping", ({ senderId }) => {
      if (senderId !== selectedUser._id) return;
      clearTimeout(typingExpireTimer);
      set({ isSelectedUserTyping: false });
    });
  },

  unsubscribeFromMessages: () => {
    const socket = useAuthStore.getState().socket;
    socket?.off("newMessage");
    socket?.off("messagesSeen"); // Read receipts: stop listening when leaving the chat
    // Typing indicator: stop listening and reset when leaving the chat
    socket?.off("typing");
    socket?.off("stopTyping");
    clearTimeout(typingExpireTimer);
    set({ isSelectedUserTyping: false });
  },

  // Read receipts: tell the server I've seen all messages from this user
  markMessagesAsSeen: async (userId) => {
    try {
      await axiosInstance.patch(`/messages/seen/${userId}`);
    } catch (error) {
      console.log("error in markMessagesAsSeen:", error);
    }
  },

  // Typing indicator (sender): call on every keystroke. Sends "typing" (re-sent periodically during long
  // bursts so the receiver's indicator doesn't expire), then "stopTyping" after a pause.
  notifyTyping: () => {
    const { selectedUser } = get();
    const socket = useAuthStore.getState().socket;
    if (!selectedUser || !socket) return;

    if (typingTo && typingTo !== selectedUser._id) get().stopTyping();

    const now = Date.now();
    if (typingTo !== selectedUser._id || now - lastTypingEmit > TYPING_EXPIRE_MS / 2) {
      typingTo = selectedUser._id;
      lastTypingEmit = now;
      socket.emit("typing", { receiverId: typingTo });
    }

    clearTimeout(typingIdleTimer);
    typingIdleTimer = setTimeout(() => get().stopTyping(), TYPING_IDLE_MS);
  },

  // Typing indicator (sender): tell the receiver we stopped typing
  stopTyping: () => {
    clearTimeout(typingIdleTimer);
    if (!typingTo) return;
    useAuthStore.getState().socket?.emit("stopTyping", { receiverId: typingTo });
    typingTo = null;
  },

  setSelectedUser: (selectedUser) => set({ selectedUser }),
}));
