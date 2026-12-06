import { useEffect, useRef } from "react";
import { Copy, Pencil, Reply, SmilePlus, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import { REACTION_EMOJIS } from "../constants";

// ===== Replies + Reactions + Edit/Delete messages: toolbar shown on a hovered message =====
// Buttons: Reply, React (opens a row of REACTION_EMOJIS) and, on my own messages,
// Edit (only while editing is still allowed) and Delete (asks "Delete for everyone?"
// first). It sits on the bubble's top corner, on the side facing the middle of the chat.
// The emoji row and the delete confirmation open inside the toolbar instead of as a
// popup, so they are never cut off by the scrolling message list.
//
// `mode` is what the toolbar shows: null (the buttons), "react" (emoji row) or
// "confirmDelete". Only one message's toolbar can be in a mode at a time (ChatContainer).
//
// Mobile touch: phones can't hover, so a long-press on the message opens the toolbar
// (`isTouchOpen`, set by ChatContainer); a tap anywhere else closes it (`onDismiss`).
// Buttons are bigger on touch screens ([@media(pointer:coarse)]) so they're easy to hit.
const MessageActions = ({
  isOwn,
  myEmoji,
  text, // Copy: the message text, if any
  isTouchOpen,
  onDismiss,
  canEdit,
  mode,
  onModeChange,
  onReply,
  onReact,
  onEdit,
  onDelete,
}) => {
  const ref = useRef(null);

  // Reactions / Delete messages / Mobile touch: an open emoji row, confirmation or
  // long-pressed toolbar closes on Esc or a click/tap anywhere else
  const isOpen = Boolean(mode) || isTouchOpen;
  useEffect(() => {
    if (!isOpen) return;
    const onPointerDown = (e) => {
      if (!ref.current?.contains(e.target)) onDismiss();
    };
    const onKeyDown = (e) => e.key === "Escape" && onDismiss();
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen, onDismiss]);

  // Copy: put the message text on the clipboard (long-pressing text on a phone opens
  // this toolbar instead of the phone's own text selection, so copying needs a button)
  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Copied");
    } catch {
      toast.error("Couldn't copy the message");
    }
    onModeChange(null);
  };

  // Mobile touch: 24px buttons with a mouse, 32px on touch screens
  const touchSize = "[@media(pointer:coarse)]:size-8";
  const iconButton = `btn btn-ghost btn-xs btn-square ${touchSize} text-base-content/70 hover:text-base-content`;

  return (
    <div
      ref={ref}
      // Hidden until the message is hovered or focused (keyboard); kept visible while
      // the emoji row or the delete confirmation is open
      className={`absolute -top-4 z-10 flex items-center gap-0.5 rounded-full border border-base-300
        bg-base-100 px-1 py-0.5 text-base-content shadow-md transition-opacity
        ${isOwn ? "right-2" : "left-2"}
        ${isOpen ? "opacity-100" : "pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100"}`}>
      {mode === "react" &&
        // Reactions: picking my current emoji again removes it, another one replaces it
        REACTION_EMOJIS.map((emoji) => (
          <button
            key={emoji}
            type="button"
            onClick={() => {
              onReact(emoji === myEmoji ? null : emoji);
              onModeChange(null);
            }}
            className={`btn btn-ghost btn-xs btn-square ${touchSize} text-lg ${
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
        ))}

      {mode === "confirmDelete" && (
        // Delete messages: one more click to confirm, since it can't be undone
        <div className="flex items-center gap-1 pl-2 text-xs whitespace-nowrap">
          <span>Delete for everyone?</span>
          <button
            type="button"
            onClick={() => {
              onModeChange(null);
              onDelete();
            }}
            className="btn btn-error btn-xs rounded-full">
            Delete
          </button>
          <button
            type="button"
            onClick={() => onModeChange(null)}
            className="btn btn-ghost btn-xs rounded-full">
            Cancel
          </button>
        </div>
      )}

      {!mode && (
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
            onClick={() => onModeChange("react")}
            className={iconButton}
            aria-label="Add reaction">
            <SmilePlus className="size-4" />
          </button>
          {/* Copy: only when there's text to copy */}
          {text && (
            <button
              type="button"
              onClick={copyText}
              className={iconButton}
              aria-label="Copy text">
              <Copy className="size-4" />
            </button>
          )}
          {/* Edit messages: only my own text messages, within the edit time limit */}
          {canEdit && (
            <button
              type="button"
              onClick={onEdit}
              className={iconButton}
              aria-label="Edit message">
              <Pencil className="size-4" />
            </button>
          )}
          {/* Delete messages: only my own */}
          {isOwn && (
            <button
              type="button"
              onClick={() => onModeChange("confirmDelete")}
              className={`${iconButton} hover:text-error`}
              aria-label="Delete message">
              <Trash2 className="size-4" />
            </button>
          )}
        </>
      )}
    </div>
  );
};

export default MessageActions;
