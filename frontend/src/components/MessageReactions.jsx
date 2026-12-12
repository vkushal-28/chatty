// ===== Reactions: the emoji pill floating on a message bubble's bottom edge =====
// Groups `reactions` ([{ userId, emoji }]) by emoji in the picker's order and shows
// each with its count, e.g. "👍 2". It is positioned absolutely, so the bubble keeps its
// own size and colour (ChatContainer only adds a little space below the bubble for it).
// My emoji is circled; clicking it removes mine, clicking another switches to that one.
// Photo albums: with `inside`, the pill sits inside the photo's bottom corner instead,
// because hanging below a tile would cover the tile underneath it in the grid.
import { REACTION_EMOJIS } from "../constants";

const MessageReactions = ({
  reactions = [],
  myId,
  otherName,
  isOwn,
  onReact,
  inside = false, // Photo albums: pill inside a grid tile
}) => {
  if (reactions.length === 0) return null;

  const myEmoji = reactions.find((r) => r.userId === myId)?.emoji;
  const byEmoji = REACTION_EMOJIS.map((emoji) => ({
    emoji,
    users: reactions.filter((r) => r.emoji === emoji).map((r) => r.userId),
  })).filter((group) => group.users.length > 0);

  return (
    // Reactions: starts at the bubble's bottom edge and hangs below it (never over
    // the text), on the side facing the chat's middle
    <div
      className={`absolute z-[5] flex items-center gap-0.5 rounded-full border border-base-300
        bg-base-100 px-1 py-0.5 shadow-sm ${
          inside // Photo albums: inside the tile's bottom corner
            ? `bottom-1 ${isOwn ? "right-1" : "left-1"}`
            : `top-full -mt-1 ${isOwn ? "right-3" : "left-3"}`
        }`}>
      {byEmoji.map(({ emoji, users }) => {
        const mine = emoji === myEmoji;
        // Reactions: tooltip and screen-reader text say who reacted
        const who = users
          .map((id) => (id === myId ? "You" : otherName))
          .join(" and ");
        return (
          <button
            key={emoji}
            type="button"
            onClick={() => onReact(mine ? null : emoji)}
            title={`${who} reacted with ${emoji}`}
            aria-label={`${who} reacted with ${emoji}${mine ? ", click to remove yours" : ""}`}
            aria-pressed={mine}
            className={`flex items-center gap-0.5 rounded-full px-1 text-sm leading-5 text-base-content transition-colors ${
              mine ? "bg-primary/20 ring-1 ring-primary" : "hover:bg-base-200"
            }`}>
            <span>{emoji}</span>
            {users.length > 1 && (
              <span className="text-xs font-medium">{users.length}</span>
            )}
          </button>
        );
      })}
    </div>
  );
};

export default MessageReactions;
