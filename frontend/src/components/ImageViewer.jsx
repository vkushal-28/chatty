import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, ExternalLink, X } from "lucide-react";
import { formatDateGroupLabel, formatMessageTime } from "../lib/utils";

// ===== Image viewer: full-screen view of a chat image =====
// `images` are the conversation's images oldest -> newest ({ src, senderName, createdAt }),
// `index` is the one shown. Arrows / ← → step through them; ×, Esc or a click on the
// dark background closes it. Rendered into <body> (portal) so it covers the whole page
// instead of being clipped by the chat panel.
const ImageViewer = ({ images, index, onIndexChange, onClose }) => {
  const closeRef = useRef(null);
  const image = images[index];
  const hasPrev = index > 0;
  const hasNext = index < images.length - 1;

  // Image viewer: keyboard controls, no page scrolling behind it, focus on open
  // (and back to where it was on close)
  useEffect(() => {
    const previouslyFocused = document.activeElement;
    closeRef.current?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
      previouslyFocused?.focus?.();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft" && hasPrev) onIndexChange(index - 1);
      else if (e.key === "ArrowRight" && hasNext) onIndexChange(index + 1);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [index, hasPrev, hasNext, onIndexChange, onClose]);

  if (!image) return null;

  const date = new Date(image.createdAt);
  const navButton =
    "btn btn-circle bg-black/50 border-none text-white hover:bg-black/70";

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex flex-col bg-black/95 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Image viewer"
      onClick={onClose} // Image viewer: clicking the dark background closes it
    >
      {/* Image viewer: top bar with sender, time, counter and actions */}
      <div
        className="flex items-center justify-between gap-4 px-4 py-3 text-white"
        onClick={(e) => e.stopPropagation()}>
        <div className="min-w-0">
          <p className="font-medium truncate">{image.senderName}</p>
          <p className="text-sm text-white/60">
            {formatDateGroupLabel(date)} at {formatMessageTime(date)}
            {images.length > 1 && ` · ${index + 1} / ${images.length}`}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <a
            href={image.src}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-sm bg-white/10 border-none text-white hover:bg-white/20 gap-2">
            <ExternalLink className="size-4" />
            <span className="hidden sm:inline">Open original</span>
          </a>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="btn btn-sm btn-circle bg-white/10 border-none text-white hover:bg-white/20"
            aria-label="Close image viewer">
            <X className="size-5" />
          </button>
        </div>
      </div>

      {/* Image viewer: the image, as large as fits; arrows on the sides */}
      <div className="relative flex-1 min-h-0 flex items-center justify-center px-4 pb-6 sm:px-16">
        <img
          src={image.src}
          alt={`Image from ${image.senderName}`}
          className="max-h-full max-w-full object-contain rounded-md shadow-2xl select-none"
          onClick={(e) => e.stopPropagation()} // clicking the image itself doesn't close
        />
        {hasPrev && (
          // Image viewer: centred by a full-height flex wrapper, not by translate, because
          // daisyUI's pressed-button style overrides `translate` (the arrow used to jump
          // down while clicked)
          <div className="absolute inset-y-0 left-3 flex items-center pointer-events-none">
            <button
              type="button"
              className={`${navButton} pointer-events-auto`}
              onClick={(e) => {
                e.stopPropagation();
                onIndexChange(index - 1);
              }}
              aria-label="Previous image">
              <ChevronLeft className="size-6" />
            </button>
          </div>
        )}
        {hasNext && (
          // Image viewer: centred by a full-height flex wrapper, not by translate, because
          // daisyUI's pressed-button style overrides `translate` (the arrow used to jump
          // down while clicked)
          <div className="absolute inset-y-0 right-3 flex items-center pointer-events-none">
            <button
              type="button"
              className={`${navButton} pointer-events-auto`}
              onClick={(e) => {
                e.stopPropagation();
                onIndexChange(index + 1);
              }}
              aria-label="Next image">
              <ChevronRight className="size-6" />
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
};

export default ImageViewer;
