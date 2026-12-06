import { useEffect, useState } from "react";
import { useChatStore } from "../store/useChatStore";
import { useAuthStore } from "../store/useAuthStore";
import SidebarSkeleton from "./skeletons/SidebarSkeletons";
import { HiChatBubbleLeftRight } from "react-icons/hi2";
import { Search, X } from "lucide-react";

// Contact search: case- and accent-insensitive text for matching ("José" matches "jose")
const normalize = (text) =>
  (text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

const Sidebar = () => {
  const {
    getUsers,
    users,
    selectedUser,
    resetMessages,
    setSelectedUser,
    isUsersLoading,
    subscribeToSidebar,
    unsubscribeFromSidebar,
  } = useChatStore();

  const { onlineUsers, socket, authUser } = useAuthStore();
  const [showOnlineOnly, setShowOnlineOnly] = useState(false);
  const [search, setSearch] = useState(""); // Contact search: what's typed in the box

  useEffect(() => {
    getUsers();
  }, [getUsers]);

  // Unread counts: listen for messages from any user while the sidebar is shown
  useEffect(() => {
    if (!socket) return;
    subscribeToSidebar();
    return () => unsubscribeFromSidebar();
  }, [socket, subscribeToSidebar, unsubscribeFromSidebar]);

  // Unread counts: last-message preview text ("You: ..." for my own messages)
  const getPreview = (lastMessage) => {
    // Delete messages: a deleted last message is shown as such, never its old text
    const body = lastMessage.deleted
      ? "🚫 Message deleted"
      : lastMessage.text || (lastMessage.image ? "📷 Photo" : "");
    return lastMessage.senderId === authUser?._id ? `You: ${body}` : body;
  };

  // Contact search: filter by name or email, combined with "Show online only".
  // The full list is already loaded, so filtering happens instantly in the browser.
  const query = normalize(search);
  const filteredUsers = users.filter(
    (user) =>
      (!showOnlineOnly || onlineUsers.includes(user._id)) &&
      (!query ||
        normalize(user.fullName).includes(query) ||
        normalize(user.email).includes(query)),
  );

  if (isUsersLoading) return <SidebarSkeleton />;

  return (
    <aside className="h-full lg:w-72 border-r border-base-300 flex flex-col transition-all duration-200">
      <div className="border-b border-base-300 w-full p-5">
        <div className="flex items-center max-sm:justify-center gap-2">
          <HiChatBubbleLeftRight className="size-6 max-md:size-5" />
          <span className="font-medium hidden lg:block">Chats</span>

          {/* Online filter toggle: compact button in the heading's right corner. Click to
              show only online users; highlighted while active. The count excludes me. */}
          <button
            type="button"
            onClick={() => setShowOnlineOnly((on) => !on)}
            aria-pressed={showOnlineOnly}
            title={
              showOnlineOnly
                ? "Showing online only (click to show all)"
                : "Show online only"
            }
            className={`ml-auto hidden lg:inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
              showOnlineOnly
                ? "border-success bg-success/15 text-success"
                : "border-base-300 text-base-content/70 hover:bg-base-200"
            }`}>
            <span className="size-2 rounded-full bg-green-500" />
            {Math.max(onlineUsers.length - 1, 0)} online
          </button>
        </div>
        {/* Contact search: shown with the full sidebar (large screens); Esc clears it */}
        <label className="mt-3 hidden lg:flex input input-sm input-bordered items-center gap-2 w-full">
          <Search className="size-4 opacity-50" />
          <input
            type="text"
            className="grow"
            placeholder="Search chats"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setSearch("")}
            aria-label="Search chats"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="opacity-50 hover:opacity-100"
              aria-label="Clear search">
              <X className="size-4" />
            </button>
          )}
        </label>
      </div>

      <div className="overflow-y-auto w-full py-3">
        {filteredUsers.map((user) => (
          <button
            key={user._id}
            onClick={() => {
              setSelectedUser(user);

              resetMessages();
            }}
            className={`
              w-full px-3 py-2 flex items-center gap-3
              hover:bg-base-300 transition-colors
              ${
                selectedUser?._id === user._id
                  ? "bg-base-300 ring-1 ring-base-300"
                  : ""
              }
            `}>
            <div className="relative mx-auto lg:mx-0">
              <img
                src={user.profilePic || "/avatar.png"}
                alt={user.fullName}
                className="size-12 max-sm:size-10 object-cover rounded-full"
              />
              {onlineUsers.includes(user._id) && (
                <span
                  className="absolute bottom-0 right-0 size-3 bg-green-500 
                  rounded-full ring-2 ring-zinc-900"
                />
              )}
              {/* Unread counts: badge on the avatar when only avatars are shown (small screens) */}
              {user.unreadCount > 0 && (
                <span className="lg:hidden absolute -top-1 -right-1 badge badge-primary badge-xs min-w-4 h-4 px-1 text-[10px]">
                  {user.unreadCount > 99 ? "99+" : user.unreadCount}
                </span>
              )}
            </div>

            {/* User info - only visible on larger screens */}
            <div className="hidden lg:block text-left min-w-0 flex-1">
              <div
                className={`truncate ${
                  user.unreadCount > 0 ? "font-semibold" : "font-medium"
                }`}>
                {user.fullName}
              </div>
              {/* Unread counts: last message preview, or online status if no messages yet */}
              <div
                className={`text-sm truncate ${
                  user.unreadCount > 0
                    ? "text-base-content font-medium"
                    : "text-zinc-500"
                }`}>
                {user.lastMessage
                  ? getPreview(user.lastMessage)
                  : onlineUsers.includes(user._id)
                    ? "Online"
                    : "Offline"}
              </div>
            </div>

            {/* Unread counts: badge on the right (large screens) */}
            {user.unreadCount > 0 && (
              <span className="hidden lg:inline-flex badge badge-primary badge-sm shrink-0">
                {user.unreadCount > 99 ? "99+" : user.unreadCount}
              </span>
            )}
          </button>
        ))}

        {/* Contact search: say why the list is empty */}
        {filteredUsers.length === 0 && (
          <div className="text-center text-zinc-500 py-4 px-3 break-words">
            {query
              ? `No chats match "${search.trim()}"`
              : showOnlineOnly
                ? "No online users"
                : "No chats yet"}
          </div>
        )}
      </div>
    </aside>
  );
};
export default Sidebar;
