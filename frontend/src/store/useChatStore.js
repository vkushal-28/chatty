import { create } from "zustand";
import toast from "react-hot-toast";
import { axiosInstance } from "../lib/axios";
import { useAuthStore } from "./useAuthStore";
import { notifyNewMessage } from "../lib/notifications";

// Pagination: cursor-based (the next page is requested with ?before=<oldest loaded id>)
const initialPaginationData = {
  hasNextPage: true,
  nextCursor: null,
};

// ===== Typing indicator: timings and sender-side state (ms) =====
const TYPING_IDLE_MS = 2000; // sender: send stopTyping after this long without a keystroke
const TYPING_EXPIRE_MS = 4000; // receiver: hide the indicator if no update arrives
let typingIdleTimer = null;
let typingExpireTimer = null;
let typingTo = null; // receiver id we last sent "typing" to
let lastTypingEmit = 0;

// ===== Chat search: state of the search box in the chat header =====
// results are the matching messages' { _id, createdAt }, newest first (from the server,
// so older messages that aren't loaded yet are found too); index is the current one
// (0 = newest). Typing is debounced; searchSeq drops answers to an older query.
const initialChatSearch = {
  isOpen: false,
  query: "",
  results: [],
  index: 0,
  limited: false, // true when the server capped the results
  isLoading: false,
};
const SEARCH_DEBOUNCE_MS = 250;
const SEARCH_PAGE_SIZE = 100; // Chat search: page size when loading older pages to reach a result
let searchTimer = null;
let searchSeq = 0;

// Socket handlers of the open chat, kept so leaving the chat removes only these
// (the sidebar has its own "newMessage" listener that must stay attached).
let chatHandlers = {};
// Unread counts / Last seen / Tab notifications: the sidebar's own socket listeners
// (event -> handler), kept while the sidebar is shown, independent of the open chat
let sidebarHandlers = {};

// Session expiry: the global 401 handler (useAuthStore) already shows a message, so
// skip the per-request error toast in that case
const toastError = (error) => {
  if (error.isSessionExpired) return;
  toast.error(error.response?.data?.message || "Something went wrong");
};

// Unread counts: update one sidebar user (last message, unread count) and move them to the top
const moveUserToTop = (users, userId, update) => {
  const user = users.find((u) => u._id === userId);
  if (!user) return null;
  return [update(user), ...users.filter((u) => u._id !== userId)];
};
const toLastMessage = (message) => ({
  _id: message._id, // Delete/Edit messages: to find the preview when it changes
  text: message.text,
  image: Boolean(message.image),
  deleted: Boolean(message.deleted),
  senderId: message.senderId,
  createdAt: message.createdAt,
});

export const useChatStore = create((set, get) => ({
  isSelectedUserTyping: false, // Typing indicator: true while the open chat's user is typing
  messages: [],
  users: [],
  selectedUser: null,
  isUsersLoading: false,
  isMessagesLoading: false,
  pagination: initialPaginationData,
  // Replies: the message the user is answering (shown above the text box), or null
  replyingTo: null,

  // ===== Chat search: see initialChatSearch above =====
  chatSearch: initialChatSearch,

  openChatSearch: () =>
    set({ chatSearch: { ...initialChatSearch, isOpen: true } }),

  closeChatSearch: () => {
    clearTimeout(searchTimer);
    searchSeq++; // ignore a search still in flight
    set({ chatSearch: initialChatSearch });
  },

  // Chat search: called on every keystroke; the request goes out once typing pauses
  searchChat: (query) => {
    clearTimeout(searchTimer);
    const seq = ++searchSeq;
    const text = query.trim();
    set({
      chatSearch: {
        ...get().chatSearch,
        query,
        results: text ? get().chatSearch.results : [],
        index: 0,
        isLoading: Boolean(text),
      },
    });
    if (!text) return;

    const userId = get().selectedUser?._id;
    searchTimer = setTimeout(async () => {
      try {
        const res = await axiosInstance.get(`/messages/search/${userId}`, {
          params: { q: text },
        });
        if (seq !== searchSeq || get().selectedUser?._id !== userId) return;
        set({
          chatSearch: {
            ...get().chatSearch,
            results: res.data.results,
            limited: res.data.limited,
            index: 0,
            isLoading: false,
          },
        });
      } catch (error) {
        if (seq !== searchSeq) return;
        set({ chatSearch: { ...get().chatSearch, results: [], isLoading: false } });
        toastError(error);
      }
    }, SEARCH_DEBOUNCE_MS);
  },

  // Chat search: step to an older (+1) or newer (-1) result, wrapping around
  stepChatSearch: (delta) => {
    const { results, index } = get().chatSearch;
    if (!results.length) return;
    set({
      chatSearch: {
        ...get().chatSearch,
        index: (index + delta + results.length) % results.length,
      },
    });
  },

  // Chat search: a result can be older than the loaded pages, so load older pages
  // (SEARCH_PAGE_SIZE at a time) until it's there. Returns whether it got loaded.
  loadMessagesUntil: async (messageId) => {
    const userId = get().selectedUser?._id;
    const isLoaded = () => get().messages.some((m) => m._id === messageId);
    while (!isLoaded()) {
      const { messages, pagination } = get();
      if (!pagination.hasNextPage || messages.length === 0) return false;
      await get().getMessages({
        userId,
        before: messages[messages.length - 1]._id,
        limit: SEARCH_PAGE_SIZE,
      });
      // stop if the chat changed or nothing new arrived (e.g. a network error)
      if (get().selectedUser?._id !== userId) return false;
      if (get().messages.length === messages.length && !isLoaded()) return false;
    }
    return true;
  },

  // ===== Delete chat: delete MY copy of the chat with `userId` (they keep theirs) =====
  // Returns whether it worked. The server also tells my other tabs ("chatCleared").
  deleteChat: async (userId) => {
    try {
      await axiosInstance.delete(`/messages/chat/${userId}`);
      get().applyChatCleared(userId);
      return true;
    } catch (error) {
      toastError(error);
      return false;
    }
  },

  // Delete chat: empty that chat here (idempotent: this tab applies it after the
  // request, and again when its own "chatCleared" event arrives)
  applyChatCleared: (userId) => {
    const isOpen = get().selectedUser?._id === userId;
    set({
      users: get().users.map((u) =>
        u._id === userId ? { ...u, lastMessage: null, unreadCount: 0 } : u,
      ),
      ...(isOpen && {
        messages: [],
        pagination: { hasNextPage: false, nextCursor: null },
        replyingTo: null,
        editingMessage: null,
        chatSearch: initialChatSearch,
      }),
    });
  },

  setReplyingTo: (message) =>
    set({ replyingTo: message, editingMessage: null }),
  // Edit messages: my message whose text is being changed in the text box, or null
  // (replying and editing are exclusive: starting one cancels the other)
  editingMessage: null,
  setEditingMessage: (message) =>
    set({ editingMessage: message, replyingTo: null }),

  // silent: refresh without showing the loading skeleton
  getUsers: async (silent = false) => {
    if (!silent) set({ isUsersLoading: true });
    try {
      const res = await axiosInstance.get("/messages/users");
      set({ users: res.data });
    } catch (error) {
      toastError(error);
    } finally {
      set({ isUsersLoading: false });
    }
  },

  // Pagination: without `before` loads the latest page (replacing messages);
  // with `before` (a message id) loads older messages and appends them.
  getMessages: async ({ userId, before = null, limit = 25 }) => {
    set({ isMessagesLoading: true });

    try {
      const params = new URLSearchParams({ limit: String(limit) });
      if (before) params.set("before", before);
      const res = await axiosInstance.get(`/messages/${userId}?${params}`);
      const { messages, pagination } = res.data;

      // Pagination: ignore a response that arrives after the user switched chats
      if (get().selectedUser?._id !== userId) return;

      if (before) {
        // Pagination: skip any message already loaded (defensive)
        const loaded = new Set(get().messages.map((m) => m._id));
        set({
          messages: [
            ...get().messages,
            ...messages.filter((m) => !loaded.has(m._id)),
          ],
          pagination,
        });
      } else {
        set({
          messages,
          pagination,
        });
      }
    } catch (error) {
      toastError(error);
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
    const { selectedUser, replyingTo } = get();
    try {
      const res = await axiosInstance.post(
        `/messages/send/${selectedUser._id}`,
        {
          ...messageData,
          replyToId: replyingTo?._id, // Replies: the server copies a snippet of it
        },
      );
      set({ replyingTo: null }); // Replies: done answering once it's sent
      // Multi-tab: the server also echoes my message to this tab over the socket;
      // add it only if that echo hasn't already
      if (!get().messages.some((m) => m._id === res.data._id)) {
        set({ messages: [res.data, ...get().messages] }); // Insert the new message at the start
      }
      // Unread counts: show my message as the preview and move this chat to the top
      const users = moveUserToTop(get().users, selectedUser._id, (u) => ({
        ...u,
        lastMessage: toLastMessage(res.data),
      }));
      if (users) set({ users });
      return true; // Photo albums: MessageInput sends photos one by one and stops on a failure
    } catch (error) {
      toastError(error);
      return false;
    }
  },

  subscribeToMessages: () => {
    const { selectedUser } = get();
    if (!selectedUser) return;

    const socket = useAuthStore.getState().socket;
    if (!socket) return;

    const on = (event, handler) => {
      chatHandlers[event] = handler;
      socket.on(event, handler);
    };

    on("newMessage", (newMessage) => {
      // Multi-tab: my own message sent from another tab to the open chat
      const myId = useAuthStore.getState().authUser?._id;
      if (
        newMessage.senderId === myId &&
        newMessage.receiverId === selectedUser._id
      ) {
        if (!get().messages.some((m) => m._id === newMessage._id)) {
          set({ messages: [newMessage, ...get().messages] });
        }
        return;
      }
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

    // Delete/Edit messages: a message of this chat was deleted or edited (by me in
    // another tab or by the other person). The sidebar listens too, for previews; applying
    // the same change twice is harmless.
    on("messageDeleted", ({ messageId }) => get().applyDeleted(messageId));
    on("messageEdited", (payload) => get().applyEdited(payload));

    // Reactions: someone (me in another tab, or the other person) changed a reaction
    // -> replace that message's reactions with the server's list
    on("messageReaction", ({ messageId, reactions }) =>
      get().applyReactions(messageId, reactions),
    );

    // Read receipts: the open chat's user has seen my messages -> show ✓✓ on them
    on("messagesSeen", ({ by }) => {
      if (by !== selectedUser._id) return;
      set({
        messages: get().messages.map((m) =>
          m.receiverId === by && !m.seen
            ? { ...m, seen: true, delivered: true } // Delivery status: seen implies delivered
            : m,
        ),
      });
    });

    // Delivery status: my messages reached the open chat's user (they came online)
    // -> show a grey ✓✓ on them
    on("messagesDelivered", ({ to }) => {
      if (to !== selectedUser._id) return;
      set({
        messages: get().messages.map((m) =>
          m.receiverId === to && !m.delivered ? { ...m, delivered: true } : m,
        ),
      });
    });

    // Typing indicator (receiver): show "typing…" for the open chat, auto-hide after TYPING_EXPIRE_MS
    on("typing", ({ senderId }) => {
      if (senderId !== selectedUser._id) return;
      set({ isSelectedUserTyping: true });
      clearTimeout(typingExpireTimer);
      typingExpireTimer = setTimeout(
        () => set({ isSelectedUserTyping: false }),
        TYPING_EXPIRE_MS,
      );
    });

    // Typing indicator (receiver): hide "typing…" when the sender stops
    on("stopTyping", ({ senderId }) => {
      if (senderId !== selectedUser._id) return;
      clearTimeout(typingExpireTimer);
      set({ isSelectedUserTyping: false });
    });
  },

  unsubscribeFromMessages: () => {
    const socket = useAuthStore.getState().socket;
    // Remove only the open chat's listeners: newMessage, messagesSeen (Read receipts),
    // typing/stopTyping (Typing indicator). The sidebar's listener stays.
    for (const [event, handler] of Object.entries(chatHandlers)) {
      socket?.off(event, handler);
    }
    chatHandlers = {};
    // Typing indicator: reset when leaving the chat
    clearTimeout(typingExpireTimer);
    set({ isSelectedUserTyping: false });
  },

  // ===== Reactions: set my reaction on a message, or remove it with emoji = null =====
  // The chips update from the response (and the socket event the server also sends,
  // which is harmless to apply twice since it carries the full list).
  reactToMessage: async (messageId, emoji) => {
    try {
      const res = await axiosInstance.put(`/messages/reaction/${messageId}`, {
        emoji,
      });
      get().applyReactions(res.data.messageId, res.data.reactions);
    } catch (error) {
      toastError(error);
    }
  },

  // ===== Delete messages: delete my message for both people =====
  deleteMessage: async (messageId) => {
    try {
      await axiosInstance.delete(`/messages/${messageId}`);
      get().applyDeleted(messageId);
    } catch (error) {
      toastError(error);
    }
  },

  // Delete messages: show a message as deleted everywhere it appears in the app: its
  // bubble, quotes of it in replies, the chat list preview, and a reply/edit in progress
  applyDeleted: (messageId) => {
    const { messages, users, replyingTo, editingMessage } = get();
    set({
      messages: messages.map((m) => {
        if (m._id === messageId) {
          return {
            ...m,
            deleted: true,
            text: undefined,
            image: undefined,
            replyTo: undefined,
            reactions: [],
            editedAt: undefined,
          };
        }
        if (m.replyTo?._id === messageId) {
          return {
            ...m,
            replyTo: {
              ...m.replyTo,
              deleted: true,
              text: undefined,
              image: false,
            },
          };
        }
        return m;
      }),
      users: users.map((u) =>
        u.lastMessage?._id === messageId
          ? {
              ...u,
              lastMessage: {
                ...u.lastMessage,
                deleted: true,
                text: undefined,
                image: false,
              },
            }
          : u,
      ),
      replyingTo: replyingTo?._id === messageId ? null : replyingTo,
      editingMessage: editingMessage?._id === messageId ? null : editingMessage,
    });
  },

  // ===== Edit messages: save new text for my message =====
  // Returns true on success so the text box knows it can clear itself.
  editMessage: async (messageId, text) => {
    try {
      const res = await axiosInstance.patch(`/messages/${messageId}`, { text });
      get().applyEdited(res.data);
      set({ editingMessage: null });
      return true;
    } catch (error) {
      toastError(error);
      return false;
    }
  },

  // Edit messages: put the new text in the bubble (marked edited), in quotes of it
  // (shortened like the server does) and in the chat list preview
  applyEdited: ({ messageId, text, editedAt }) => {
    const newText = text ?? undefined;
    set({
      messages: get().messages.map((m) => {
        if (m._id === messageId) return { ...m, text: newText, editedAt };
        if (m.replyTo?._id === messageId) {
          return {
            ...m,
            replyTo: { ...m.replyTo, text: newText?.slice(0, 200) },
          };
        }
        return m;
      }),
      users: get().users.map((u) =>
        u.lastMessage?._id === messageId
          ? { ...u, lastMessage: { ...u.lastMessage, text: newText } }
          : u,
      ),
    });
  },

  applyReactions: (messageId, reactions) =>
    set({
      messages: get().messages.map((m) =>
        m._id === messageId ? { ...m, reactions } : m,
      ),
    }),

  // Read receipts: tell the server I've seen all messages from this user.
  // Only while the tab is visible; ChatContainer retries when the tab becomes visible.
  markMessagesAsSeen: async (userId) => {
    if (document.visibilityState !== "visible") return;
    try {
      await axiosInstance.patch(`/messages/seen/${userId}`);
      // Unread counts: now that they're seen, clear this chat's badge
      set({
        users: get().users.map((u) =>
          u._id === userId && u.unreadCount ? { ...u, unreadCount: 0 } : u,
        ),
      });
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
    if (
      typingTo !== selectedUser._id ||
      now - lastTypingEmit > TYPING_EXPIRE_MS / 2
    ) {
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
    useAuthStore
      .getState()
      .socket?.emit("stopTyping", { receiverId: typingTo });
    typingTo = null;
  },

  // ===== Unread counts: keep the sidebar live for messages from any user =====
  // Incoming message -> update preview, move sender to top, +1 unread unless that chat is open.
  subscribeToSidebar: () => {
    const socket = useAuthStore.getState().socket;
    if (!socket) return;
    get().unsubscribeFromSidebar();

    const on = (event, handler) => {
      sidebarHandlers[event] = handler;
      socket.on(event, handler);
    };

    on("newMessage", (newMessage) => {
      // Multi-tab: my own message from another tab updates the preview, not the unread count
      const fromMe =
        newMessage.senderId === useAuthStore.getState().authUser?._id;
      const peerId = fromMe ? newMessage.receiverId : newMessage.senderId;
      // Read receipts: a message in the open chat only counts as read if the tab is visible
      const isOpenChat =
        get().selectedUser?._id === peerId &&
        document.visibilityState === "visible";
      const users = moveUserToTop(get().users, peerId, (u) => ({
        ...u,
        lastMessage: toLastMessage(newMessage),
        unreadCount: fromMe || isOpenChat ? 0 : (u.unreadCount || 0) + 1,
      }));
      if (users) set({ users });
      else get().getUsers(true); // sender not in the list yet (e.g. new user)

      // Tab notifications: ping + desktop notification for a message I'm not looking at
      // (another chat, or this chat while the tab is hidden). Clicking opens that chat.
      if (!fromMe && !isOpenChat) {
        const sender = get().users.find((u) => u._id === peerId);
        notifyNewMessage({
          message: newMessage,
          sender,
          onClick: () => {
            if (!sender || get().selectedUser?._id === sender._id) return;
            get().setSelectedUser(sender); // same as clicking them in the sidebar
            get().resetMessages();
          },
        });
      }
    });

    // Delete/Edit messages: keep chat list previews right even when that chat isn't open
    on("messageDeleted", ({ messageId }) => get().applyDeleted(messageId));
    on("messageEdited", (payload) => get().applyEdited(payload));

    // Delete chat: I deleted a chat in another tab -> empty it here too
    on("chatCleared", ({ userId }) => get().applyChatCleared(userId));

    // Last seen: someone's last tab closed -> update them in the list and, if their
    // chat is open, in the header (selectedUser is a separate copy of the user)
    on("userLastSeen", ({ userId, lastSeen }) => {
      const update = (u) => (u?._id === userId ? { ...u, lastSeen } : u);
      set({
        users: get().users.map(update),
        selectedUser: update(get().selectedUser),
      });
    });
  },

  unsubscribeFromSidebar: () => {
    const socket = useAuthStore.getState().socket;
    for (const [event, handler] of Object.entries(sidebarHandlers)) {
      socket?.off(event, handler);
    }
    sidebarHandlers = {};
  },

  setSelectedUser: (selectedUser) =>
    set({
      selectedUser,
      replyingTo: null, // Replies: a reply belongs to the chat it was started in
      editingMessage: null, // Edit messages: same for an edit
      chatSearch: initialChatSearch, // Chat search: a search belongs to its chat too
      // Unread counts: opening a chat clears its badge
      users: selectedUser
        ? get().users.map((u) =>
            u._id === selectedUser._id ? { ...u, unreadCount: 0 } : u,
          )
        : get().users,
    }),
}));
