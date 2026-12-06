import { useEffect, useState } from "react";
import { useChatStore } from "../store/useChatStore";
import { useAuthStore } from "../store/useAuthStore";
import SidebarSkeleton from "./skeletons/SidebarSkeletons";
import { ImUsers } from "react-icons/im";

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
    const body = lastMessage.text || (lastMessage.image ? "📷 Photo" : "");
    return lastMessage.senderId === authUser?._id ? `You: ${body}` : body;
  };

  const filteredUsers = showOnlineOnly
    ? users.filter((user) => onlineUsers.includes(user._id))
    : users;

  if (isUsersLoading) return <SidebarSkeleton />;

  return (
    <aside className="h-full lg:w-72 border-r border-base-300 flex flex-col transition-all duration-200">
      <div className="border-b border-base-300 w-full p-5">
        <div className="flex items-center max-sm:justify-center gap-2">
          <ImUsers className="size-6 max-md:size-5" />
          <span className="font-medium hidden lg:block">Contacts</span>
        </div>
        {/* TODO: Online filter toggle */}
        <div className="mt-3 hidden lg:flex items-center gap-2">
          <label className="cursor-pointer flex items-center gap-2">
            <input
              type="checkbox"
              checked={showOnlineOnly}
              onChange={(e) => setShowOnlineOnly(e.target.checked)}
              className="checkbox checkbox-sm"
            />
            <span className="text-sm">Show online only</span>
          </label>
          <span className="text-xs text-base-500">
            ({Math.max(onlineUsers.length - 1, 0)} online)
          </span>
        </div>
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

        {filteredUsers.length === 0 && (
          <div className="text-center text-zinc-500 py-4">No online users</div>
        )}
      </div>
    </aside>
  );
};
export default Sidebar;
