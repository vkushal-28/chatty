import { useEffect, useRef, useState } from "react";
import { useChatStore } from "../store/useChatStore";
import { Pencil, X } from "lucide-react";
import { MdSend } from "react-icons/md";
import { FaImage } from "react-icons/fa6";

import toast from "react-hot-toast";
import { useAuthStore } from "../store/useAuthStore";
import { replySnippet } from "../lib/utils";
import { compressImage, ImageError } from "../lib/imageCompression";

// Photo albums: how many photos can be picked for one send
const MAX_PHOTOS = 10;

const MessageInput = ({ sendRef }) => {
  const [text, setText] = useState("");
  // Photo albums: the picked (already compressed) photos as data URLs, in pick order
  const [imagePreviews, setImagePreviews] = useState([]);
  const [isSending, setIsSending] = useState(false); // Photo albums: a batch is uploading
  const [isProcessingImage, setIsProcessingImage] = useState(false); // Image compression
  const fileInputRef = useRef(null);
  const textInputRef = useRef(null);
  const {
    sendMessage,
    selectedUser,
    notifyTyping,
    stopTyping,
    replyingTo,
    setReplyingTo,
    editingMessage, // Edit messages
    setEditingMessage,
    editMessage,
  } = useChatStore();
  const { authUser } = useAuthStore();

  // ===== Edit messages: the text box edits my message instead of sending a new one =====
  // Starting an edit puts the message's text in the box (the draft is kept and put back
  // when the edit ends); the image button and preview are hidden while editing.
  const draftRef = useRef("");
  const editingId = editingMessage?._id;
  useEffect(() => {
    if (!editingId) return;
    draftRef.current = textInputRef.current?.value ?? "";
    setText(useChatStore.getState().editingMessage?.text || "");
    textInputRef.current?.focus();
    return () => setText(draftRef.current); // edit saved, cancelled or chat switched
  }, [editingId]);
  const editUnchanged =
    editingMessage && text.trim() === (editingMessage.text || "");
  const cancelEdit = () => setEditingMessage(null);

  // Replies: put the cursor in the text box as soon as "Reply" is clicked
  useEffect(() => {
    if (replyingTo) textInputRef.current?.focus();
  }, [replyingTo]);

  // Typing indicator: stop it when switching chats or leaving the chat
  useEffect(() => stopTyping, [selectedUser?._id, stopTyping]);

  // Image compression: shrink each picked image before previewing/sending it, so large
  // phone photos upload quickly and stay under the server's size limit.
  // Photo albums: several photos can be picked (up to MAX_PHOTOS in total, also across
  // several picks); one that can't be processed is skipped with a message.
  const handleImageChange = async (e) => {
    const files = [...e.target.files];
    if (fileInputRef.current) fileInputRef.current.value = ""; // allow picking the same file again
    if (!files.length) return;

    const room = MAX_PHOTOS - imagePreviews.length;
    if (files.length > room) {
      toast.error(`You can send up to ${MAX_PHOTOS} photos at once`);
    }
    setIsProcessingImage(true);
    try {
      for (const file of files.slice(0, Math.max(room, 0))) {
        try {
          const dataUrl = await compressImage(file);
          setImagePreviews((previews) => [...previews, dataUrl]);
        } catch (error) {
          toast.error(
            error instanceof ImageError
              ? error.message
              : "Couldn't process this image",
          );
        }
      }
    } finally {
      setIsProcessingImage(false);
    }
  };

  // Photo albums: × on a thumbnail removes just that photo
  const removeImage = (index) =>
    setImagePreviews((previews) => previews.filter((_, i) => i !== index));

  const handleSendMessage = async (e) => {
    e.preventDefault();

    // Edit messages: save the new text; the box gets the earlier draft back afterwards
    if (editingMessage) {
      if (editUnchanged) return cancelEdit();
      if (!text.trim() && !editingMessage.image) return;
      if (await editMessage(editingMessage._id, text.trim()))
        draftRef.current = "";
      return;
    }

    if (!text.trim() && imagePreviews.length === 0) return;

    stopTyping(); // Typing indicator: stop when the message is sent
    setIsSending(true);
    try {
      // Photo albums: one photo goes out with the text as its caption (as before).
      // Several photos: the text (with the reply, if any) goes first as its own message,
      // then each photo as a photo-only message, in order, so the chat groups them into
      // one album. On a failure the rest stay in the box to retry.
      if (imagePreviews.length <= 1) {
        const sent = await sendMessage({
          text: text.trim(),
          image: imagePreviews[0] || null,
        });
        if (!sent) return;
        setText("");
        setImagePreviews([]);
      } else {
        if (text.trim()) {
          if (!(await sendMessage({ text: text.trim() }))) return;
          setText("");
        }
        // Photo albums: stop if the user switches chats mid-batch (sendMessage sends to
        // whichever chat is open, so later photos would land in the wrong chat)
        const chatId = selectedUser?._id;
        for (const image of imagePreviews) {
          if (useChatStore.getState().selectedUser?._id !== chatId) return;
          if (!(await sendMessage({ image }))) return;
          setImagePreviews((previews) => previews.slice(1));
        }
      }

      // Scroll to the bottom after the message has been sent
      if (sendRef?.current) {
        sendRef.current.scrollIntoView({
          behavior: "auto",
          block: "end",
        });
      }
    } catch (error) {
      console.error("Failed to send message:", error);
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="p-4 w-full ">
      {/* Edit messages: "Editing message" bar with the original text; × (or Esc) cancels */}
      {editingMessage && (
        <div className="mb-3 flex items-center gap-3 rounded-lg border-l-4 border-warning bg-base-200 px-3 py-2">
          <Pencil className="size-4 shrink-0 text-warning" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-warning">
              Editing message
            </p>
            <p className="truncate text-sm text-base-content/70">
              {replySnippet(editingMessage)}
            </p>
          </div>
          <button
            type="button"
            onClick={cancelEdit}
            className="btn btn-ghost btn-xs btn-circle"
            aria-label="Cancel editing">
            <X className="size-4" />
          </button>
        </div>
      )}

      {/* Replies: "Replying to …" bar with the quoted text; × (or Esc) cancels */}
      {replyingTo && (
        <div className="mb-3 flex items-center gap-3 rounded-lg border-l-4 border-primary bg-base-200 px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-primary">
              Replying to{" "}
              {replyingTo.senderId === authUser?._id
                ? "yourself"
                : selectedUser?.fullName}
            </p>
            <p className="truncate text-sm text-base-content/70">
              {replySnippet(replyingTo)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setReplyingTo(null)}
            className="btn btn-ghost btn-xs btn-circle"
            aria-label="Cancel reply">
            <X className="size-4" />
          </button>
        </div>
      )}
      {/* Photo albums: a row of the picked photos (scrolls sideways when many), each with
      its own ×; "N photos" when there are several */}
      {imagePreviews.length > 0 && !editingMessage && (
        <div className="mb-3">
          <div className="flex gap-2 overflow-x-auto pt-1.5 pr-1.5 pb-1">
            {imagePreviews.map((preview, i) => (
              <div key={i} className="relative shrink-0">
                <img
                  src={preview}
                  alt={`Photo ${i + 1}`}
                  className="w-20 h-20 object-cover rounded-lg border border-zinc-700"
                />
                <button
                  onClick={() => removeImage(i)}
                  disabled={isSending}
                  className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-base-300
                  flex items-center justify-center"
                  aria-label={`Remove photo ${i + 1}`}
                  type="button">
                  <X className="size-3" />
                </button>
              </div>
            ))}
          </div>
          {imagePreviews.length > 1 && (
            <p className="text-xs text-base-content/60">
              {imagePreviews.length} photos · sent as an album
            </p>
          )}
        </div>
      )}

      <form onSubmit={handleSendMessage} className="flex items-center gap-2">
        <div className="flex-1 flex gap-2">
          <input
            ref={textInputRef}
            type="text"
            // Replies: Esc in the text box cancels the reply
            // (Edit messages: Esc also cancels an edit)
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              if (editingMessage) cancelEdit();
              else if (replyingTo) setReplyingTo(null);
            }}
            className="w-full input input-bordered input-sm rounded-lg focus:outline-0 sm:input-md"
            placeholder="Type a message..."
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              // Typing indicator: notify while typing, stop when the box is cleared
              // (not while editing: that isn't a new message coming)
              if (editingMessage) return;
              if (e.target.value) notifyTyping();
              else stopTyping();
            }}
          />
          <input
            type="file"
            accept="image/*"
            multiple // Photo albums: pick several photos at once
            className="hidden"
            ref={fileInputRef}
            onChange={handleImageChange}
          />

          {/* Photo albums: the photo button, on every screen size (it used to be hidden
          on phones, so phone users couldn't send photos at all) */}
          <button
            type="button"
            aria-label="Attach photos"
            // Edit messages: no attaching images while editing
            disabled={Boolean(editingMessage)}
            className={`flex shrink-0 btn btn-circle bg-base-content/12
                     ${
                       imagePreviews.length
                         ? "text-emerald-600"
                         : "text-base-content/50"
                     }`}
            onClick={() => fileInputRef.current?.click()}>
            <FaImage size={20} />
          </button>
        </div>
        <button
          type="submit"
          className="btn bg-primary btn-circle pl-1"
          aria-label={editingMessage ? "Save edit" : "Send message"}
          disabled={
            editingMessage
              ? !text.trim() && !editingMessage.image // Edit messages: can't save it empty
              : (!text.trim() && !imagePreviews.length) ||
                isProcessingImage ||
                isSending // Photo albums: wait for the current batch
          }>
          <MdSend
            size={22}
            className={`${
              !text.trim() && !imagePreviews.length
                ? "text-base-content/50"
                : "text-base-200"
            }`}
          />
        </button>
      </form>
    </div>
  );
};

export default MessageInput;
