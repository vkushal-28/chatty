import { useEffect, useRef } from "react";
import { Reply, SmilePlus } from "lucide-react";
import { REACTION_EMOJIS } from "../constants";

// ===== Replies + Reactions: small toolbar shown on a message while hovering it =====
// "Reply" starts a reply to this message; the smiley opens a row of emojis
// (REACTION_EMOJIS). Picking my current emoji again removes it, another one replaces it.
// It sits on the bubble's top corner (the side facing the middle of the chat), and the
// emoji row opens inside the toolbar instead of as a popup, so it is never cut off by
// the scrolling message list.
const MessageActions = ({
  isOwn,
  myEmoji,
  isPickerOpen,
  onTogglePicker,
  onReply,
  onReact,
}) => {
  const ref = useRef(null);

  // Reactions: the emoji row closes on Esc or a click anywhere else
  useEffect(() => {
    if (!isPickerOpen) return;
    const onPointerDown = (e) => {
      if (!ref.current?.contains(e.target)) onTogglePicker(false);
    };
    const onKeyDown = (e) => e.key === "Escape" && onTogglePicker(false);
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isPickerOpen, onTogglePicker]);

  const iconButton =
    "btn btn-ghost btn-xs btn-square text-base-content/70 hover:text-base-content";

  return (
    <div
      ref={ref}
      // Replies + Reactions: hidden until the message is hovered or focused (keyboard),
      // and kept visible while the emoji row is open
      className={`absolute -top-4 z-10 flex items-center gap-0.5 rounded-full border border-base-300
        bg-base-100 px-1 py-0.5 shadow-md transition-opacity
        ${isOwn ? "right-2" : "left-2"}
        ${isPickerOpen ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"}`}>
      {isPickerOpen ? (
        REACTION_EMOJIS.map((emoji) => (
          <button
            key={emoji}
            type="button"
            onClick={() => {
              onReact(emoji === myEmoji ? null : emoji); // same emoji again = remove
              onTogglePicker(false);
            }}
            className={`btn btn-ghost btn-xs btn-square text-lg ${
              emoji === myEmoji ? "bg-primary/20" : ""
            }`}
            aria-label={
              emoji === myEmoji
                ? `Remove ${emoji} reaction`
                : `React with ${emoji}`
            }
            aria-pressed={emoji === myEmoji}>
            {emoji}
          </button>
        ))
      ) : (
        <>
          <button
            type="button"
            onClick={onReply}
            className={iconButton}
            aria-label="Reply">
            <Reply className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => onTogglePicker(true)}
            className={iconButton}
            aria-label="Add reaction">
            <SmilePlus className="size-4" />
          </button>
        </>
      )}
    </div>
  );
};

export default MessageActions;
