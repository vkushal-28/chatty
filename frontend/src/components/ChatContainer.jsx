import { useChatStore } from "../store/useChatStore";
import { Fragment, useEffect, useRef, useState } from "react";
import InfiniteScroll from "react-infinite-scroll-component";
import { Ban, Check, CheckCheck, ChevronDown } from "lucide-react"; // Delete messages: Ban icon // Read receipts: tick icons; Jump to latest: arrow
import ChatHeader from "./ChatHeader";
import MessageInput from "./MessageInput";
import MessageSkeleton from "./skeletons/MessageSkeleton";
import ImageViewer from "./ImageViewer";
import MessageActions from "./MessageActions"; // Replies + Reactions: hover toolbar
import MessageReactions from "./MessageReactions"; // Reactions: chips under a bubble
import PhotoAlbum from "./PhotoAlbum"; // Photo albums: grid of photos sent together
import toast from "react-hot-toast";
import { useAuthStore } from "../store/useAuthStore";
import {
  formatMessageTime,
  groupMessagesByDate,
  replySnippet,
  splitByQuery, // Chat search
  groupIntoAlbums, // Photo albums
} from "../lib/utils";
import { EDIT_WINDOW_MINUTES } from "../constants"; // Edit messages

const ChatContainer = () => {
  const {
    messages,
    getMessages,
    pagination,
    isMessagesLoading,
    selectedUser,
    subscribeToMessages,
    unsubscribeFromMessages,
    markMessagesAsSeen,
    setReplyingTo, // Replies
    reactToMessage, // Reactions
    setEditingMessage, // Edit messages
    deleteMessage, // Delete messages
    chatSearch, // Chat search
    loadMessagesUntil, // Chat search
  } = useChatStore();
  const { authUser } = useAuthStore();

  const messageEndRef = useRef(null); // the scroll container of the message list
  const sendRef = useRef(null);
  // Depend on the id, not the object: selectedUser is replaced when e.g. its last seen
  // changes, and that must not reload the chat
  const selectedUserId = selectedUser?._id;

  // Load messages when a chat is opened
  useEffect(() => {
    if (selectedUserId) {
      getMessages({ userId: selectedUserId });
      markMessagesAsSeen(selectedUserId); // Read receipts: opening the chat marks it as seen
    }
    subscribeToMessages();

    // Read receipts: messages that arrived while the tab was hidden are marked seen
    // when the user comes back to it
    const onVisibilityChange = () => {
      if (selectedUserId && document.visibilityState === "visible") {
        markMessagesAsSeen(selectedUserId);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      unsubscribeFromMessages();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [
    selectedUserId,
    getMessages,
    subscribeToMessages,
    unsubscribeFromMessages,
    markMessagesAsSeen,
  ]);

  // ===== Unread divider: "N unread messages" line above the first unread message =====
  // Worked out once per opened chat, from the sidebar's unread count at the moment the
  // chat was opened (the messages get marked seen right away, so they can't tell us).
  // Messages are newest-first, so the unread ones are the newest `count` messages from
  // them; the divider goes above the oldest of those. It stays until another chat opens.
  const [unreadDivider, setUnreadDivider] = useState(null); // { chatId, id, count }
  const dividerRef = useRef(null);
  const unreadAtOpen = useRef({ chatId: null, count: 0 });
  if (unreadAtOpen.current.chatId !== selectedUserId) {
    unreadAtOpen.current = {
      chatId: selectedUserId,
      count: selectedUser?.unreadCount || 0,
    };
  }

  useEffect(() => {
    const { chatId, count } = unreadAtOpen.current;
    if (!chatId || !count || unreadDivider?.chatId === chatId) return;
    // only once this chat's first page is loaded (not the previous chat's messages)
    const isThisChat = (m) => m.senderId === chatId || m.receiverId === chatId;
    if (messages.length === 0 || !isThisChat(messages[0])) return;
    const incoming = messages.filter((m) => m.senderId === chatId);
    const oldestUnread = incoming[Math.min(count, incoming.length) - 1];
    if (oldestUnread) setUnreadDivider({ chatId, id: oldestUnread._id, count });
  }, [messages, unreadDivider]);

  // Unread divider: bring it into view once it appears (when many messages are unread
  // it would otherwise be scrolled out of sight)
  useEffect(() => {
    dividerRef.current?.scrollIntoView({ block: "center" });
  }, [unreadDivider?.id]);

  // ===== Jump to latest: floating ↓ button once scrolled up, with a count of new =====
  // messages that arrived meanwhile. The list scrolls in "column-reverse", where
  // scrollTop is 0 at the newest message and grows negative when scrolling up.
  const [isScrolledUp, setIsScrolledUp] = useState(false);
  const [newWhileScrolledUp, setNewWhileScrolledUp] = useState(0);

  // ===== Image viewer: which image is open (index into chatImages), or null =====
  // chatImages are the loaded images of this chat, oldest -> newest, so the viewer's
  // arrows step through them in reading order.
  const [viewerIndex, setViewerIndex] = useState(null);
  const chatImages = messages
    .filter((m) => m.image)
    .reverse()
    .map((m) => ({
      id: m._id,
      src: m.image,
      createdAt: m.createdAt,
      senderName: m.senderId === authUser._id ? "You" : selectedUser?.fullName,
    }));
  const openImage = (messageId) =>
    setViewerIndex(chatImages.findIndex((img) => img.id === messageId));
  const newestIdRef = useRef(null);

  // ===== Reactions / Delete messages: which message's toolbar shows the emoji row or =====
  // the delete confirmation ({ id, mode: "react" | "confirmDelete" }); one at a time
  const [menu, setMenu] = useState(null);

  // ===== Mobile touch: long-press a message to open its toolbar (phones can't hover) =====
  // Holding a finger still for LONG_PRESS_MS opens it (with a short vibration where
  // supported); moving more than 10px first means scrolling, so nothing happens. While a
  // finger is down, the phone's own long-press menu (text selection, "save image") is
  // suppressed, and the click that may follow a long-press is swallowed so it doesn't
  // also open the image viewer or jump to a quote.
  const LONG_PRESS_MS = 450;
  const [touchActiveId, setTouchActiveId] = useState(null);
  const press = useRef({
    timer: null,
    x: 0,
    y: 0,
    touching: false,
    fired: false,
  });
  const startPress = (e, message) => {
    if (message.deleted) return;
    const { clientX, clientY } = e.touches[0];
    clearTimeout(press.current.timer);
    press.current = {
      x: clientX,
      y: clientY,
      touching: true,
      fired: false,
      timer: setTimeout(() => {
        press.current.fired = true;
        setMenu(null);
        setTouchActiveId(message._id);
        navigator.vibrate?.(15);
      }, LONG_PRESS_MS),
    };
  };
  const movePress = (e) => {
    const { clientX, clientY } = e.touches[0];
    const p = press.current;
    if (Math.hypot(clientX - p.x, clientY - p.y) > 10) clearTimeout(p.timer);
  };
  const endPress = () => {
    clearTimeout(press.current.timer);
    press.current.touching = false;
  };
  const closeToolbar = () => {
    setMenu(null);
    setTouchActiveId(null);
  };
  useEffect(() => () => clearTimeout(press.current.timer), []);

  // Edit messages: Edit is offered on my own messages until EDIT_WINDOW_MINUTES after
  // sending; the server enforces the same limit
  const canEdit = (message) =>
    message.senderId === authUser._id &&
    !message.deleted &&
    Date.now() - new Date(message.createdAt) < EDIT_WINDOW_MINUTES * 60_000;

  // ===== Replies: clicking a quote scrolls to the original and flashes it =====
  // Each message element has id "message-<_id>". If the original is older than what's
  // loaded, say so instead (scrolling up loads older pages).
  const [highlightId, setHighlightId] = useState(null);
  const highlightTimer = useRef(null);
  const jumpToMessage = (messageId) => {
    const element = document.getElementById(`message-${messageId}`);
    if (!element) {
      toast("That message is further up. Scroll up to load older messages.", {
        icon: "↑",
      });
      return;
    }
    element.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightId(messageId);
    clearTimeout(highlightTimer.current);
    highlightTimer.current = setTimeout(() => setHighlightId(null), 1600);
  };
  useEffect(() => () => clearTimeout(highlightTimer.current), []);

  // ===== Chat search: highlight matches and bring the current one into view =====
  // While the header's search box has results, every loaded message's matching text is
  // marked (yellow), the current result's in orange. The current result may be older
  // than the loaded pages, so loadMessagesUntil fetches older pages first; the second
  // effect scrolls once its element exists, once per result picked.
  const searchQuery =
    chatSearch.isOpen && chatSearch.results.length ? chatSearch.query : "";
  const activeMatchId = chatSearch.isOpen
    ? chatSearch.results[chatSearch.index]?._id
    : null;

  useEffect(() => {
    if (!activeMatchId) return;
    let cancelled = false;
    loadMessagesUntil(activeMatchId).then((found) => {
      if (!cancelled && !found) toast.error("Couldn't load that message");
    });
    return () => {
      cancelled = true;
    };
  }, [activeMatchId, loadMessagesUntil]);

  const scrolledToMatch = useRef(null); // { results, index } last scrolled to
  useEffect(() => {
    if (!activeMatchId) return;
    const { results, index } = chatSearch;
    const last = scrolledToMatch.current;
    if (last?.results === results && last?.index === index) return;
    const element = document.getElementById(`message-${activeMatchId}`);
    if (!element) return; // not loaded yet; runs again when messages change
    scrolledToMatch.current = { results, index };
    element.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [activeMatchId, chatSearch, messages]);

  const handleScroll = (e) => {
    const scrolledUp = Math.abs(e.currentTarget.scrollTop) > 300;
    setIsScrolledUp(scrolledUp);
    if (!scrolledUp) setNewWhileScrolledUp(0);
  };

  const scrollToLatest = () => {
    messageEndRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    setNewWhileScrolledUp(0);
  };

  // Jump to latest: count incoming messages that arrive while scrolled up
  useEffect(() => {
    const newest = messages[0];
    const previousNewestId = newestIdRef.current;
    newestIdRef.current = newest?._id ?? null;
    if (!newest || !previousNewestId || newest._id === previousNewestId) return;
    if (isScrolledUp && newest.senderId === selectedUserId) {
      setNewWhileScrolledUp((n) => n + 1);
    }
  }, [messages, isScrolledUp, selectedUserId]);

  // Jump to latest: a newly opened chat starts at the bottom with nothing counted
  // (Image viewer: and with no image open)
  useEffect(() => {
    setIsScrolledUp(false);
    setNewWhileScrolledUp(0);
    setViewerIndex(null);
    setMenu(null); // Reactions / Delete messages: and no toolbar menu open
    setTouchActiveId(null); // Mobile touch: and no long-pressed toolbar
  }, [selectedUserId]);

  const fetchMoreData = () => {
    // Pagination: load messages older than the oldest one loaded (messages are
    // newest-first, so that's the last one)
    if (!pagination.hasNextPage || isMessagesLoading || messages.length === 0)
      return;
    getMessages({
      userId: selectedUser._id,
      before: messages[messages.length - 1]._id,
    });
  };

  // Scroll to the bottom whenever messages change
  useEffect(() => {
    if (messageEndRef.current) {
      messageEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages]);

  // ===== Photo albums: pieces shared by single messages and album photos =====
  // Mobile touch: the long-press handlers (see startPress) for one message's element
  const touchHandlers = (message) => ({
    onTouchStart: (e) => startPress(e, message),
    onTouchMove: movePress,
    onTouchEnd: endPress,
    onTouchCancel: endPress,
    onContextMenu: (e) => press.current.touching && e.preventDefault(),
    onClickCapture: (e) => {
      if (!press.current.fired) return;
      press.current.fired = false;
      e.preventDefault();
      e.stopPropagation();
    },
  });

  // Replies + Reactions + Edit/Delete messages: one message's hover toolbar
  const renderActions = (message) => (
    <MessageActions
      isOwn={message.senderId === authUser._id}
      myEmoji={
        message.reactions?.find(
          (r) => r.userId === authUser._id,
        )?.emoji
      }
      canEdit={canEdit(message)}
      mode={menu?.id === message._id ? menu.mode : null}
      onModeChange={(mode) =>
        // Mobile touch: leaving a mode (after an action) closes the toolbar
        mode
          ? setMenu({ id: message._id, mode })
          : closeToolbar()
      }
      text={message.text}
      isTouchOpen={touchActiveId === message._id}
      onDismiss={closeToolbar}
      onReply={() => {
        setReplyingTo(message);
        closeToolbar(); // Mobile touch: close after the action
      }}
      onReact={(emoji) =>
        reactToMessage(message._id, emoji)
      }
      onEdit={() => {
        setEditingMessage(message);
        closeToolbar();
      }}
      onDelete={() => deleteMessage(message._id)}
    />
  );

  // Time, "edited" and ticks under a message (Photo albums: under the album, for its newest photo)
  const renderFooter = (message) => (
    <div className="chat-footer mt-0.5 flex items-center gap-1">
      <time className="text-xs opacity-50">
        {formatMessageTime(message.createdAt)}
      </time>
      {/* Edit messages: marks a changed message */}
      {message.editedAt && !message.deleted && (
        <span className="text-xs opacity-50">· edited</span>
      )}
      {/* Read receipts + Delivery status (only on my own messages):
      ✓ sent · grey ✓✓ delivered to their device · coloured ✓✓ seen */}
      {message.senderId === authUser._id &&
        !message.deleted && // Delete messages: no ticks on a deleted one
        (message.seen ? (
          <CheckCheck
            className="size-3.5 text-primary"
            aria-label="Seen"
          />
        ) : message.delivered ? (
          <CheckCheck
            className="size-3.5 opacity-50"
            aria-label="Delivered"
          />
        ) : (
          <Check
            className="size-3.5 opacity-50"
            aria-label="Sent"
          />
        ))}
    </div>
  );

  if (isMessagesLoading && messages.length === 0) {
    return (
      <div className="flex-1 flex flex-col overflow-auto">
        <ChatHeader />
        <MessageSkeleton />
        <MessageInput />
      </div>
    );
  }

  const groupedMessages = groupMessagesByDate(messages);
  const groupedMessagesArray = Object.entries(groupedMessages).map(
    ([label, messages]) => ({
      label,
      messages: messages.reverse(),
      // Optional: Add a date field to sort by
      // sortDate: messages[0]?.createdAt || null,
    }),
  );
  // .sort((a, b) => new Date(b.sortDate) - new Date(a.sortDate)); // oldest to

  return (
    <div className="flex-1 flex flex-col overflow-auto">
      <ChatHeader />

      {/* Jump to latest: wrapper so the ↓ button can float over the scrolling list */}
      <div className="relative flex-1 min-h-0">
        <div
          className="p-4 space-y-4"
          onScroll={handleScroll}
          style={{
            height: "100%",
            overflow: "auto",
            display: "flex",
            flexDirection: "column-reverse",
            position: "relative",
          }}
          id="scrollableDiv"
          ref={messageEndRef}>
          <InfiniteScroll
            dataLength={messages.length}
            next={fetchMoreData}
            style={{
              display: "flex",
              flexDirection: "column",
              position: "relative",
            }}
            inverse={true}
            hasMore={pagination.hasNextPage}
            loader={<MessageSkeleton count={3} />}
            scrollableTarget="scrollableDiv"
            scrollThreshold={0.9} // Trigger fetching when 90% of the scroll height is reached
            scrollSensitivity={1}>
            {groupedMessagesArray.reverse().map((group) => (
              <div key={group.label}>
                {/* Date Header */}
                <div className="sticky top-0 z-10 my-1 flex items-center justify-center bg-transparent">
                  <div className="text-center w-full px-4">
                    <span className="mx-4 text-xs font-medium badge badge-sm bg-base-300/60 text-base-content/75 px-3 py-0 rounded-md shadow-sm ">
                      {group.label}
                    </span>
                  </div>
                </div>

                {/* Messages under this date */}
                {/* Photo albums: photos sent back to back are shown as one grid
                (lib/utils.js#groupIntoAlbums); everything else renders one by one */}
                {groupIntoAlbums(group.messages).map((item, index, items) => {
                  const albumMessages =
                    item.type === "album" ? item.messages : [item.message];
                  const message = albumMessages.at(-1); // an album's time/ticks are its newest photo's
                  const isOwn = message.senderId === authUser._id;
                  // Bubble tails: only the last bubble of a row from the same person has a
                  // tail (items run oldest -> newest, so "last" = the next one is from the
                  // other person, or there is no next one this day); the rest get .no-tail
                  const next = items[index + 1];
                  const nextSender =
                    next && (next.type === "album" ? next.messages[0] : next.message).senderId;
                  const tailClass = nextSender === message.senderId ? "no-tail" : "";
                  return (
                  <Fragment key={albumMessages[0]._id}>
                    {/* Unread divider: above the oldest message that was unread on opening
                    (Photo albums: above the whole album if that message is in one) */}
                    {albumMessages.some((m) => m._id === unreadDivider?.id) && (
                      <div
                        ref={dividerRef}
                        className="flex items-center gap-3 my-3 text-xs font-medium text-primary"
                        role="separator">
                        <div className="flex-1 h-px bg-primary/40" />
                        {unreadDivider.count} unread{" "}
                        {unreadDivider.count === 1 ? "message" : "messages"}
                        <div className="flex-1 h-px bg-primary/40" />
                      </div>
                    )}
                    {item.type === "album" ? (
                      // Photo albums: one grid bubble; each tile has its own toolbar and id
                      <div className={`chat ${isOwn ? "chat-end" : "chat-start"}`}>
                        {renderFooter(message)}
                        <PhotoAlbum
                          tailClass={tailClass} // Bubble tails
                          messages={albumMessages}
                          isOwn={isOwn}
                          myId={authUser._id}
                          otherName={selectedUser?.fullName}
                          highlightId={highlightId}
                          openImage={openImage}
                          renderActions={renderActions}
                          touchHandlers={touchHandlers}
                          onReact={reactToMessage}
                        />
                      </div>
                    ) : (
                    /* Replies + Reactions: "group" shows the hover toolbar; the id is the
                    target when a quote of this message is clicked */
                    <div
                      id={`message-${message._id}`}
                      {...touchHandlers(message)} // Mobile touch: long-press (see startPress)
                      className={`chat group ${isOwn ? "chat-end" : "chat-start"}`}>
                      {renderFooter(message)}

                      {message.deleted ? (
                        // Delete messages: placeholder in the message's place, no actions
                        <div className={`chat-bubble flex items-center gap-1.5 bg-base-200 text-sm italic text-base-content/60 ${tailClass}`}>
                          <Ban className="size-3.5" />
                          {message.senderId === authUser._id
                            ? "You deleted this message"
                            : "This message was deleted"}
                        </div>
                      ) : (
                        <div
                          // Mobile touch: no text selection / iOS callout on long-press
                          className={`chat-bubble relative flex flex-col p-1 transition-shadow [-webkit-touch-callout:none] [@media(pointer:coarse)]:select-none ${
                            message.senderId === authUser._id &&
                            "chat-bubble-primary"
                          } ${
                            // Replies: flash the original after jumping to it from a quote
                            highlightId === message._id
                              ? "ring-2 ring-warning ring-offset-2 ring-offset-base-100"
                              : ""
                          } ${
                            // Reactions: room below the bubble for the floating emoji pill
                            message.reactions?.length ? "mb-5" : ""
                          } ${tailClass /* Bubble tails */}`}>
                          {/* Replies + Reactions + Edit/Delete messages: toolbar on hover */}
                          {renderActions(message)}

                          {/* Replies: the quoted message; click to jump to it */}
                          {message.replyTo && (
                            <button
                              type="button"
                              onClick={() => jumpToMessage(message.replyTo._id)}
                              className="mb-1 rounded-md border-l-4 border-current/60 bg-base-content/10 px-2 py-1 text-left text-sm hover:bg-base-content/20"
                              aria-label="Go to the replied message">
                              <span className="block text-xs font-semibold opacity-80">
                                {message.replyTo.senderId === authUser._id
                                  ? "You"
                                  : selectedUser?.fullName}
                              </span>
                              <span className="line-clamp-2 opacity-80">
                                {replySnippet(message.replyTo)}
                              </span>
                            </button>
                          )}
                          {message.image && (
                            // Image viewer: click (or Enter) to open it full screen
                            <button
                              type="button"
                              onClick={() => openImage(message._id)}
                              className="block w-64 max-w-full cursor-zoom-in"
                              aria-label="Open image">
                              {/* Photo albums: a single photo is as wide as an album (narrower
                              if the bubble is) and at most 320px tall (cropped to fit; the
                              viewer shows all of it) */}
                              <img
                                src={message.image}
                                alt="Attachment"
                                loading="lazy"
                                className="w-full max-h-80 object-cover rounded-md"
                              />
                            </button>
                          )}
                          {message.text && (
                            <div className="px-2">
                              {searchQuery
                                ? // Chat search: mark the matching text (orange = current result)
                                  splitByQuery(message.text, searchQuery).map(
                                    (part, i) =>
                                      part.match ? (
                                        <mark
                                          key={i}
                                          className={`rounded-sm text-black ${
                                            message._id === activeMatchId
                                              ? "bg-orange-400"
                                              : "bg-yellow-200"
                                          }`}>
                                          {part.text}
                                        </mark>
                                      ) : (
                                        <Fragment key={i}>{part.text}</Fragment>
                                      ),
                                  )
                                : message.text}
                            </div>
                          )}

                          {/* Reactions: floating emoji pill on the bottom edge; click to toggle mine */}
                          <MessageReactions
                            reactions={message.reactions}
                            myId={authUser._id}
                            otherName={selectedUser?.fullName}
                            isOwn={message.senderId === authUser._id}
                            onReact={(emoji) =>
                              reactToMessage(message._id, emoji)
                            }
                          />
                        </div>
                      )}
                    </div>
                    )}
                  </Fragment>
                  );
                })}
              </div>
            ))}
            <div ref={sendRef} />
          </InfiniteScroll>
        </div>

        {/* Delete chat: an empty chat (just deleted, or never used) says so instead of
        showing a blank area */}
        {messages.length === 0 && !isMessagesLoading && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-base-content/50">
            No messages yet. Say hi 👋
          </div>
        )}

        {/* Jump to latest: shown once scrolled up; the badge counts new messages since */}
        {isScrolledUp && (
          <button
            type="button"
            onClick={scrollToLatest}
            className="btn btn-circle btn-sm absolute bottom-3 right-5 z-20 shadow-lg"
            aria-label="Jump to latest messages">
            <ChevronDown className="size-5" />
            {newWhileScrolledUp > 0 && (
              <span className="badge badge-primary badge-xs absolute -top-1.5 -right-1.5 min-w-4 h-4 px-1 text-[10px]">
                {newWhileScrolledUp > 99 ? "99+" : newWhileScrolledUp}
              </span>
            )}
          </button>
        )}
      </div>
      <MessageInput sendRef={sendRef} />

      {/* Image viewer: full-screen overlay for the clicked image */}
      {viewerIndex !== null && viewerIndex >= 0 && (
        <ImageViewer
          images={chatImages}
          index={viewerIndex}
          onIndexChange={setViewerIndex}
          onClose={() => setViewerIndex(null)}
        />
      )}
    </div>
  );
};

export default ChatContainer;
