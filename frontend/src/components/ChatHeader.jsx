import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, EllipsisVertical, Loader2, Search, Trash2, X } from "lucide-react";
import toast from "react-hot-toast";
import { useAuthStore } from "../store/useAuthStore";
import { useChatStore } from "../store/useChatStore";
import { formatLastSeen } from "../lib/utils";
import { SEARCH_MAX_QUERY_LENGTH } from "../constants"; // Chat search

// Chat menu: the ⋮ button in the header (replaces the old × button) opens a small menu
// with Search, Delete chat and Close chat. "menu" shows the three options; "confirmDelete"
// swaps them for a "Delete this chat?" question, because deleting can't be undone.
// Search opens a search box in the header (see "Chat search" below); Delete chat deletes
// MY copy of the chat (Delete chat, useChatStore#deleteChat; they keep theirs); Close
// chat works as the × did.
const ChatHeader = () => {
  const {
    selectedUser,
    setSelectedUser,
    isSelectedUserTyping,
    chatSearch, // Chat search
    openChatSearch,
    closeChatSearch,
    searchChat,
    stepChatSearch,
    deleteChat, // Delete chat
  } = useChatStore();
  const { onlineUsers } = useAuthStore();

  // Chat menu: null (closed), "menu" or "confirmDelete"
  const [menuMode, setMenuMode] = useState(null);
  const menuRef = useRef(null);
  const [isDeleting, setIsDeleting] = useState(false); // Delete chat: request in flight

  // Chat search: while open, the header shows a search box with an × on the right instead
  // of the contact's name and the ⋮ menu. The state lives in useChatStore (chatSearch) so
  // ChatContainer can highlight the matches and scroll to the current one. Switching
  // chats closes it (setSelectedUser resets it).
  const { isOpen: isSearching, query, results, index, limited, isLoading } = chatSearch;

  // Chat menu: close on a click/tap outside it or on Esc
  useEffect(() => {
    if (!menuMode) return;
    const onPointerDown = (e) => {
      if (!menuRef.current?.contains(e.target)) setMenuMode(null);
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") setMenuMode(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuMode]);

  // Chat menu: switching to another chat closes the menu
  useEffect(() => {
    setMenuMode(null);
  }, [selectedUser._id]);

  // Chat search: the menu's Search option opens the search box
  const handleSearch = () => {
    setMenuMode(null);
    openChatSearch();
  };

  // Delete chat: confirmed in the menu -> empty my copy; the chat stays open (empty) so
  // I can keep writing. On failure the question stays open (the store shows the error).
  const handleDeleteChat = async () => {
    setIsDeleting(true);
    const deleted = await deleteChat(selectedUser._id);
    setIsDeleting(false);
    if (deleted) {
      setMenuMode(null);
      toast.success("Chat deleted");
    }
  };

  // Chat menu: style shared by the menu's options (taller rows on touch screens)
  const itemClass =
    "flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm text-left hover:bg-base-200 [@media(pointer:coarse)]:py-3";

  // Chat search: the header while searching. Same height as the normal header (the 44px
  // name + status lines), so the messages below don't jump. Inside the box: "2 of 5"
  // (1 = newest) and ↑ older / ↓ newer. Keys: Enter = older, Shift+Enter = newer,
  // Esc = close. The × on the right closes it too.
  if (isSearching) {
    // Chat search: what the box shows on its right: a spinner while searching, then
    // "2 of 5" (a "+" means the server capped the results) or "No results"
    const hasQuery = Boolean(query.trim());
    let status = null;
    if (isLoading) {
      status = <Loader2 className="size-4 animate-spin opacity-60" aria-label="Searching" />;
    } else if (hasQuery) {
      status = results.length
        ? `${index + 1} of ${results.length}${limited ? "+" : ""}`
        : "No results";
    }
    return (
      <div className="p-2.5 border-b border-base-300">
        <div className="flex h-11 items-center gap-2">
          {/* Chat search: the search box; each keystroke updates the store, which searches
          once typing pauses */}
          <label className="input input-sm input-bordered flex flex-1 items-center gap-2">
            <Search className="size-4 opacity-60" />
            <input
              type="text"
              autoFocus
              className="grow"
              placeholder={`Search messages with ${selectedUser.fullName}`}
              aria-label="Search in chat"
              maxLength={SEARCH_MAX_QUERY_LENGTH}
              value={query}
              onChange={(e) => searchChat(e.target.value)}
              // Chat search: Esc closes; Enter = older match, Shift+Enter = newer
              onKeyDown={(e) => {
                if (e.key === "Escape") closeChatSearch();
                if (e.key === "Enter") {
                  e.preventDefault();
                  stepChatSearch(e.shiftKey ? -1 : 1);
                }
              }}
            />
            {status && (
              <span
                className="shrink-0 whitespace-nowrap text-xs text-base-content/60"
                aria-live="polite"
              >
                {status}
              </span>
            )}
          </label>
          {/* Chat search: ↑ older / ↓ newer match (wraps around); off with no results */}
          <div className="flex items-center">
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-circle"
              aria-label="Older match"
              title="Older match (Enter)"
              disabled={!results.length}
              onClick={() => stepChatSearch(1)}
            >
              <ChevronUp className="size-5" />
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-circle"
              aria-label="Newer match"
              title="Newer match (Shift+Enter)"
              disabled={!results.length}
              onClick={() => stepChatSearch(-1)}
            >
              <ChevronDown className="size-5" />
            </button>
          </div>
          {/* Chat search: × closes the box and removes the highlights */}
          <button
            type="button"
            className="btn btn-ghost btn-sm btn-circle"
            aria-label="Close search"
            onClick={closeChatSearch}
          >
            <X className="size-5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-2.5 border-b border-base-300">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          {/* Avatar */}
          <div className="avatar">
            <div className="size-10 rounded-full relative">
              <img
                src={selectedUser.profilePic || "/avatar.png"}
                alt={selectedUser.fullName}
              />
            </div>
          </div>

          {/* User info */}
          <div>
            <h3 className="font-medium">{selectedUser.fullName}</h3>
            {/* Typing indicator: show "typing…" instead of Online/Offline */}
            {isSelectedUserTyping ? (
              <p className="text-sm text-primary italic">typing…</p>
            ) : (
              <p className="text-sm text-base-content/70">
                {/* Last seen: shown instead of "Offline" when we know it */}
                {onlineUsers.includes(selectedUser._id)
                  ? "Online"
                  : formatLastSeen(selectedUser.lastSeen)}
              </p>
            )}
          </div>
        </div>

        {/* Chat menu: ⋮ button and its dropdown */}
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            className="btn btn-ghost btn-sm btn-circle"
            aria-label="Chat options" // Chat menu: opens/closes the dropdown
            aria-haspopup="menu"
            aria-expanded={!!menuMode}
            onClick={() => setMenuMode(menuMode ? null : "menu")}
          >
            <EllipsisVertical className="size-5" />
          </button>

          {menuMode === "menu" && (
            <div
              role="menu"
              className="absolute right-0 top-full mt-1 z-30 w-48 rounded-lg border border-base-300 bg-base-100 p-1 shadow-lg"
            >
              {/* Chat menu: Search opens the search box (Chat search) */}
              <button type="button" role="menuitem" className={itemClass} onClick={handleSearch}>
                <Search className="size-4" />
                Search
              </button>
              {/* Chat menu: Delete chat asks for confirmation first */}
              <button
                type="button"
                role="menuitem"
                className={`${itemClass} text-error`}
                onClick={() => setMenuMode("confirmDelete")}
              >
                <Trash2 className="size-4" />
                Delete chat
              </button>
              {/* Chat menu: Close chat (what the old × did), set apart by a line */}
              <div className="my-1 border-t border-base-300" />
              <button
                type="button"
                role="menuitem"
                className={itemClass}
                onClick={() => setSelectedUser(null)}
              >
                <X className="size-4" />
                Close chat
              </button>
            </div>
          )}

          {menuMode === "confirmDelete" && (
            // Chat menu: one more click to confirm, since deleting a chat can't be undone
            <div
              role="dialog"
              aria-label="Delete chat"
              className="absolute right-0 top-full mt-1 z-30 w-64 rounded-lg border border-base-300 bg-base-100 p-3 shadow-lg"
            >
              <p className="text-sm font-medium">Delete this chat?</p>
              {/* Delete chat: say plainly that only my copy goes */}
              <p className="mt-1 text-xs text-base-content/70">
                Messages and photos in this chat will be removed for you. {selectedUser.fullName}{" "}
                keeps their copy. This can&apos;t be undone.
              </p>
              <div className="mt-3 flex justify-end gap-2">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={isDeleting}
                  onClick={() => setMenuMode(null)}
                >
                  Cancel
                </button>
                {/* Delete chat: spinner while the request runs */}
                <button
                  type="button"
                  className="btn btn-error btn-sm"
                  disabled={isDeleting}
                  onClick={handleDeleteChat}
                >
                  {isDeleting && <Loader2 className="size-4 animate-spin" />}
                  Delete
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
export default ChatHeader;
