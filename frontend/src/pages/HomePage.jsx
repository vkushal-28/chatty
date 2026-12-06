import React, { useEffect } from "react";
import { useChatStore } from "../store/useChatStore";
import NoChatSelected from "../components/NoChatSelected";
import ChatContainer from "../components/ChatContainer";
import Sidebar from "../components/Sidebar";

// Tab notifications: the page's normal title (from index.html), restored when nothing is unread
const BASE_TITLE = document.title;

const HomePage = () => {
  const { selectedUser, users } = useChatStore();

  // Tab notifications: show the total unread count in the browser tab, e.g. "(3) Chatty…",
  // so new messages are visible from other tabs. Reset when leaving the page.
  const totalUnread = users.reduce((sum, u) => sum + (u.unreadCount || 0), 0);
  useEffect(() => {
    const count = totalUnread > 99 ? "99+" : totalUnread;
    document.title = totalUnread > 0 ? `(${count}) ${BASE_TITLE}` : BASE_TITLE;
    return () => {
      document.title = BASE_TITLE;
    };
  }, [totalUnread]);

  return (
    <div className="h-screen bg-base-200">
      <div className="flex items-center justify-center pt-18 max-sm:pt-17 px-2 max-sm:px-1">
        <div className="bg-base-100 rounded-lg shadow-xl w-full max-w-7xl h-[calc(100vh-5rem)] max-sm:h-[calc(100vh-4.5rem)]">
          <div className="flex h-full rounded-lg overflow-hidden">
            <Sidebar />
            {!selectedUser ? <NoChatSelected /> : <ChatContainer />}
          </div>
        </div>
      </div>
    </div>
  );
};

export default HomePage;
