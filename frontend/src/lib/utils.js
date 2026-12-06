import { format, isToday, isYesterday, isThisWeek, parseISO } from "date-fns";

export const formatDateGroupLabel = (date) => {
  if (isToday(date)) return "Today";
  if (isYesterday(date)) return "Yesterday";
  if (isThisWeek(date, { weekStartsOn: 1 })) return format(date, "EEEE"); // e.g., Monday
  return format(date, "MMM dd, yyyy"); // e.g., Apr 09, 2025
};

// Last seen: header text for an offline user, e.g. "last seen today at 3:15 PM",
// "last seen yesterday at 9:02 AM", "last seen Monday at 6:40 PM",
// "last seen Apr 09, 2025". Falls back to "Offline" if it was never recorded.
export const formatLastSeen = (lastSeen) => {
  if (!lastSeen) return "Offline";
  const date = new Date(lastSeen);
  const time = format(date, "h:mm a");
  if (isToday(date)) return `last seen today at ${time}`;
  if (isYesterday(date)) return `last seen yesterday at ${time}`;
  if (isThisWeek(date, { weekStartsOn: 1 }))
    return `last seen ${format(date, "EEEE")} at ${time}`;
  return `last seen ${format(date, "MMM dd, yyyy")}`;
};
export function formatMessageTime(date) {
  return new Date(date).toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

// Groups messages under day labels (same labels/week start as formatDateGroupLabel).
// Groups are ordered newest day first, by the actual message dates rather than by
// parsing the labels back into dates.
export function groupMessagesByDate(messages) {
  const groups = {};
  const newestTime = {};

  messages.forEach((msg) => {
    const date = parseISO(msg.createdAt);
    const label = formatDateGroupLabel(date);

    if (!groups[label]) {
      groups[label] = [];
      newestTime[label] = date.getTime();
    }
    groups[label].push(msg);
    newestTime[label] = Math.max(newestTime[label], date.getTime());
  });

  const sortedGroups = {};
  Object.keys(groups)
    .sort((a, b) => newestTime[b] - newestTime[a])
    .forEach((key) => {
      sortedGroups[key] = groups[key];
    });

  return sortedGroups;
}

// Replies: the short text shown for a quoted message ("📷 Photo" for a picture
// without text). Works for a full message and for a stored replyTo snapshot.
// Delete messages: a quote of a deleted message says so.
export const replySnippet = (message) =>
  message?.deleted
    ? "🚫 Deleted message"
    : message?.text || (message?.image ? "📷 Photo" : "Message");
