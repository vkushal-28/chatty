import { format, isToday, isYesterday, isThisWeek, parseISO } from "date-fns";

export const formatDateGroupLabel = (date) => {
  if (isToday(date)) return "Today";
  if (isYesterday(date)) return "Yesterday";
  if (isThisWeek(date, { weekStartsOn: 1 })) return format(date, "EEEE"); // e.g., Monday
  return format(date, "MMM dd, yyyy"); // e.g., Apr 09, 2025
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
