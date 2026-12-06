import { useEffect, useRef, useState } from "react";
import { useChatStore } from "../store/useChatStore";
import { X } from "lucide-react";
import { MdSend } from "react-icons/md";
import { FaImage } from "react-icons/fa6";

import toast from "react-hot-toast";
import { useAuthStore } from "../store/useAuthStore";
import { replySnippet } from "../lib/utils";
import { compressImage, ImageError } from "../lib/imageCompression";

const MessageInput = ({ sendRef }) => {
  const [text, setText] = useState("");
  const [imagePreview, setImagePreview] = useState(null);
  const [isProcessingImage, setIsProcessingImage] = useState(false); // Image compression
  const fileInputRef = useRef(null);
  const textInputRef = useRef(null);
  const { sendMessage, selectedUser, notifyTyping, stopTyping, replyingTo, setReplyingTo } =
    useChatStore();
  const { authUser } = useAuthStore();

  // Replies: put the cursor in the text box as soon as "Reply" is clicked
  useEffect(() => {
    if (replyingTo) textInputRef.current?.focus();
  }, [replyingTo]);

  // Typing indicator: stop it when switching chats or leaving the chat
  useEffect(() => stopTyping, [selectedUser?._id, stopTyping]);

  // Image compression: shrink the picked image before previewing/sending it, so large
  // phone photos upload quickly and stay under the server's size limit
  const handleImageChange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    setIsProcessingImage(true);
    try {
      setImagePreview(await compressImage(file));
    } catch (error) {
      toast.error(error instanceof ImageError ? error.message : "Couldn't process this image");
      if (fileInputRef.current) fileInputRef.current.value = "";
    } finally {
      setIsProcessingImage(false);
    }
  };

  const removeImage = () => {
    setImagePreview(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!text.trim() && !imagePreview) return;

    stopTyping(); // Typing indicator: stop when the message is sent
    try {
      // Send message
      await sendMessage({
        text: text.trim(),
        image: imagePreview,
      });

      // Clear form after sending message
      setText("");
      setImagePreview(null);
      if (fileInputRef.current) fileInputRef.current.value = "";

      // Scroll to the bottom after the message has been sent
      if (sendRef?.current) {
        sendRef.current.scrollIntoView({
          behavior: "auto",
          block: "end",
        });
      }
    } catch (error) {
      console.error("Failed to send message:", error);
    }
  };

  return (
    <div className="p-4 w-full ">
      {/* Replies: "Replying to …" bar with the quoted text; × (or Esc) cancels */}
      {replyingTo && (
        <div className="mb-3 flex items-center gap-3 rounded-lg border-l-4 border-primary bg-base-200 px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-primary">
              Replying to {replyingTo.senderId === authUser?._id ? "yourself" : selectedUser?.fullName}
            </p>
            <p className="truncate text-sm text-base-content/70">{replySnippet(replyingTo)}</p>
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
      {imagePreview && (
        <div className="mb-3 flex items-center gap-2">
          <div className="relative">
            <img
              src={imagePreview}
              alt="Preview"
              className="w-20 h-20 object-cover rounded-lg border border-zinc-700"
            />
            <button
              onClick={removeImage}
              className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-base-300
              flex items-center justify-center"
              type="button">
              <X className="size-3" />
            </button>
          </div>
        </div>
      )}

      <form onSubmit={handleSendMessage} className="flex items-center gap-2">
        <div className="flex-1 flex gap-2">
          <input
            ref={textInputRef}
            type="text"
            // Replies: Esc in the text box cancels the reply
            onKeyDown={(e) => e.key === "Escape" && replyingTo && setReplyingTo(null)}
            className="w-full input input-bordered input-sm rounded-lg focus:outline-0 sm:input-md"
            placeholder="Type a message..."
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              // Typing indicator: notify while typing, stop when the box is cleared
              if (e.target.value) notifyTyping();
              else stopTyping();
            }}
          />
          <input
            type="file"
            accept="image/*"
            className="hidden"
            ref={fileInputRef}
            onChange={handleImageChange}
          />

          <button
            type="button"
            className={`hidden sm:flex btn btn-circle bg-base-content/12
                     ${
                       imagePreview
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
          disabled={(!text.trim() && !imagePreview) || isProcessingImage}>
          <MdSend
            size={22}
            className={`${
              !text.trim() && !imagePreview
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
