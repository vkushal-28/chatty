import MessageReactions from "./MessageReactions";

// ===== Photo albums: several photos sent back to back, shown as one grid bubble =====
// `messages` (oldest -> newest, 2 or more) come from lib/utils.js#groupIntoAlbums.
// Layouts: 2 photos side by side; 3 as one wide photo on top and two below; 4 or more as
// a 2×2 grid whose last tile shows "+N" for the photos that don't fit (they open in the
// image viewer from there).
//
// Every photo is still its own message, so each visible tile is its own hover "group"
// with its own toolbar (Reply, React, Delete…), reaction pill and long-press handlers,
// all passed in by ChatContainer (renderActions, touchHandlers). The album wrapper is
// deliberately NOT a "group": hovering the album would otherwise show every tile's toolbar.
// Each tile has id "message-<_id>" so reply quotes can jump to a photo; photos hidden
// behind "+N" get an empty anchor inside that tile instead.
const MAX_TILES = 4;

const PhotoAlbum = ({
  tailClass = "", // Bubble tails: "no-tail" unless this album ends a row from one person
  messages,
  isOwn,
  myId,
  otherName,
  highlightId, // Replies: the photo to flash after jumping to it from a quote
  openImage,
  renderActions,
  touchHandlers,
  onReact,
}) => {
  const shown = messages.slice(0, MAX_TILES);
  const hidden = messages.slice(MAX_TILES);

  // Photo albums: tile shape per layout (the first of three spans the full width)
  const tileClass = (i) =>
    messages.length === 3 && i === 0 ? "col-span-2 aspect-[2/1]" : "aspect-square";

  return (
    <div
      className={`chat-bubble grid w-64 max-w-[70vw] grid-cols-2 gap-1 p-1 ${
        isOwn ? "chat-bubble-primary" : ""
      } ${tailClass}`}
      aria-label={`${messages.length} photos`}>
      {shown.map((message, i) => {
        const isLast = i === shown.length - 1;
        const flashed =
          highlightId === message._id ||
          (isLast && hidden.some((m) => m._id === highlightId));
        return (
          <div
            key={message._id}
            id={`message-${message._id}`}
            {...touchHandlers(message)}
            // Photo albums: each tile is its own hover group (shows only its toolbar);
            // Mobile touch: no iOS "save image" callout on long-press
            className={`group relative min-w-0 [-webkit-touch-callout:none] ${tileClass(i)} ${
              flashed
                ? "rounded-md ring-2 ring-warning ring-offset-2 ring-offset-base-100"
                : ""
            }`}>
            {renderActions(message)}

            {/* Image viewer: click a tile to open that photo full screen */}
            <button
              type="button"
              onClick={() => openImage(message._id)}
              className="block size-full cursor-zoom-in overflow-hidden rounded-md"
              aria-label={
                isLast && hidden.length
                  ? `Open image (${hidden.length} more)`
                  : "Open image"
              }>
              <img
                src={message.image}
                alt="Attachment"
                loading="lazy"
                className="size-full object-cover"
              />
            </button>

            {/* Photo albums: "+N" over the last tile for the photos that don't fit,
            plus jump anchors for those photos (reply quotes can point at them) */}
            {isLast && hidden.length > 0 && (
              <>
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-md bg-black/55 text-2xl font-semibold text-white">
                  +{hidden.length}
                </div>
                {hidden.map((m) => (
                  <span
                    key={m._id}
                    id={`message-${m._id}`}
                    className="pointer-events-none absolute inset-0"
                  />
                ))}
              </>
            )}

            {/* Reactions: this photo's pill, inside the tile's corner */}
            <MessageReactions
              reactions={message.reactions}
              myId={myId}
              otherName={otherName}
              isOwn={isOwn}
              onReact={(emoji) => onReact(message._id, emoji)}
              inside
            />
          </div>
        );
      })}
    </div>
  );
};

export default PhotoAlbum;
