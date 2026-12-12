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

// ===== Chat search: split text into parts so the matches can be highlighted =====
// Returns [{ text, match }]; matching is case-insensitive and literal, like the server's
// search. Empty query -> the whole text as one non-matching part.
export const splitByQuery = (text, query) => {
  const q = query?.trim();
  if (!text || !q) return [{ text: text || "", match: false }];
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // with a capture group, split() keeps the matches: they're at the odd indexes
  return text
    .split(new RegExp(`(${escaped})`, "gi"))
    .map((part, i) => ({ text: part, match: i % 2 === 1 }))
    .filter((part) => part.text);
};

// ===== Photo albums: group photos sent back to back into one grid =====
// Each photo is still its own message (so reply, react and delete work per photo); only
// the display groups them. A photo joins the previous one's album when both are
// photo-only (no text, not a reply, not deleted), from the same sender, and sent within
// ALBUM_GAP_MS of each other. Takes messages oldest -> newest and returns items:
// { type: "message", message } or { type: "album", messages } (2 or more photos).
export const ALBUM_GAP_MS = 60_000;
const isAlbumPhoto = (m) => Boolean(m?.image && !m.text && !m.replyTo && !m.deleted);

export const groupIntoAlbums = (messages) => {
  const items = [];
  for (const message of messages) {
    const last = items[items.length - 1];
    const previous = last?.type === "album" ? last.messages.at(-1) : last?.message;
    const joins =
      isAlbumPhoto(message) &&
      isAlbumPhoto(previous) &&
      previous.senderId === message.senderId &&
      new Date(message.createdAt) - new Date(previous.createdAt) <= ALBUM_GAP_MS;
    if (!joins) items.push({ type: "message", message });
    else if (last.type === "album") last.messages.push(message);
    else items[items.length - 1] = { type: "album", messages: [previous, message] };
  }
  return items;
};
