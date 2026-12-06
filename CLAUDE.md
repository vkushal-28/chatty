# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Chatty: a real-time 1:1 chat app. MERN stack — Express + Mongoose + Socket.IO backend (`backend/`), React 19 + Vite + Tailwind v4 + daisyUI + Zustand frontend (`frontend/`). Two independent npm packages; the root `package.json` only orchestrates production builds.

## Commands

```bash
# Backend (port from PORT env var; frontend expects 5001)
cd backend && npm install && npm run dev      # nodemon
cd backend && npm start                         # plain node
node backend/src/seeds/user.seed.js             # seed users (run from backend/ so dotenv finds .env)

# Frontend (Vite dev server on http://localhost:5173)
cd frontend && npm install && npm run dev
cd frontend && npm run lint
cd frontend && npm run build

# Production (root): installs both, builds frontend; backend serves frontend/dist when NODE_ENV=production
npm run build && npm start
```

There is no test suite.

## Environment

`backend/.env` (not committed; do not read it) must define: `PORT`, `MONGODB_URI`, `JWT_SECRET`, `NODE_ENV`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_SECRET_KEY`. Optional: `CLIENT_URL` (comma-separated frontend origins allowed by CORS, for a separately hosted frontend).

Frontend (optional, build-time): `VITE_API_URL` — backend origin when hosted separately (e.g. `https://api.example.com`, no `/api`).

## Architecture

Convention: label every code spot belonging to a feature with a comment prefixed by the feature name (e.g. `// Typing indicator: ...`, `// Read receipts: ...`) so grepping the name finds it all.


- **Single HTTP server for REST + sockets**: `backend/src/lib/socket.js` creates the Express `app`, the `http` server and the Socket.IO `io`. `backend/index.js` imports `app`/`server` from there and adds middleware/routes — do not create another `express()` instance.
- **Origins**: `socket.js` exports `allowedOrigins` = `http://localhost:5173` + `CLIENT_URL` entries (trailing slashes stripped); both Express CORS (`index.js`) and Socket.IO CORS use it. Backend origin for the browser is `lib/axios.js#API_ORIGIN` (also used for the socket in `useAuthStore.js`). In **development** it is always same-origin: the Vite dev server proxies `/api` and `/socket.io` to `VITE_API_URL` (else `http://localhost:5001`) and rewrites `Set-Cookie` to first-party (drops `Secure`/`Domain`, `SameSite=None`→`Lax`) so the `jwt` cookie is never third-party. Safari blocks third-party cookies, and calling a backend on another site directly made login "succeed" while every later request got 401. In **production** it is `VITE_API_URL` if set (separately hosted backend: Safari users will hit the third-party cookie problem unless frontend and API share a site), else relative (backend serves `frontend/dist`). After login/signup, `useAuthStore#confirmSession` calls `/auth/check` and only then sets `authUser` (otherwise it shows a "cookie blocked" message). Session expiry: an axios interceptor turns any 401 from a non-auth endpoint into a single local logout plus message (`setUnauthorizedHandler`); `useChatStore#toastError` skips its own toast for those.
- **Auth**: JWT stored in an httpOnly `jwt` cookie (`lib/utils.js#generateToken`); `middleware/auth.middleware.js#protectRoute` decodes it and attaches `req.user`. Cookie options live in `lib/utils.js#cookieOptions` (shared with logout's clear): `secure` + `SameSite=None` unless `NODE_ENV=development` (then `SameSite=Strict`, not secure), so local dev over http needs `NODE_ENV=development` and cross-domain deploys work in production. Axios uses `withCredentials: true`. Login/signup are rate-limited per IP (`middleware/rateLimit.middleware.js`: 10 failed logins / 15 min, 5 signups / hour; in-memory, so a restart resets them); `index.js` sets `trust proxy` in production so limits use the real client IP, and adds `helmet` security headers (CSP allows https/data/blob images).
- **Realtime**: an `io.use` middleware in `socket.js` authenticates each connection from the `jwt` cookie and sets `socket.userId` (never trust a client-supplied userId; the client connects with `withCredentials: true` only); each socket joins a room named after its userId (several tabs per user are supported) and the server keeps an in-memory `userSockets` (userId → Set of socketIds) for the `getOnlineUsers` broadcast; server-side events go through `socket.js#emitToUser(userId, event, payload)` (emits to the user's room), e.g. `sendMessages` emits `newMessage` to the receiver. Sender adds its own message from the REST response. Typing indicator: client emits `typing`/`stopTyping` with `{ receiverId }` (`useChatStore#notifyTyping`/`stopTyping`, debounced); the server relays them to the receiver as `{ senderId }` (from `socket.userId`); the receiver shows "typing…" in `ChatHeader` (`isSelectedUserTyping`, auto-expires). Read receipts: `Message.seen`; the receiver calls `PATCH /api/messages/seen/:senderId` (`useChatStore#markMessagesAsSeen`, which does nothing while the tab is hidden and clears the sidebar badge on success) when opening a chat, receiving a message in the open chat, or returning to the tab (`visibilitychange` listener in `ChatContainer`); the server then emits `messagesSeen` `{ by }` to the sender, whose store flips its messages to seen; `ChatContainer` shows ✓ sent / grey ✓✓ delivered / coloured ✓✓ seen on own messages. Delivery status: `Message.delivered`, set at send time if the receiver is online (`socket.js#isUserOnline`), otherwise when they next connect (`socket.js#deliverPendingMessages`, which emits `messagesDelivered` `{ to }` to each sender); marking seen also sets delivered. Last seen: `User.lastSeen` is saved when a user's last socket disconnects (`socket.js#recordLastSeen`) and broadcast as `userLastSeen` `{ userId, lastSeen }`; the sidebar listener updates `users` and `selectedUser`, and `ChatHeader` shows `lib/utils.js#formatLastSeen` when offline. Tab notifications: `HomePage` puts the total unread count in `document.title`; the sidebar `newMessage` listener calls `lib/notifications.js#notifyNewMessage` (Web Audio ping + desktop `Notification`, click opens that chat) for messages not in the open, visible chat; `NotificationBell` in the navbar requests permission (browsers require a click). Contact search: `Sidebar` filters the already-loaded `users` by name or email (case/accent-insensitive), combined with "Show online only". Unread counts: `GET /api/messages/users` returns each user with `unreadCount` and `lastMessage`, sorted by most recent conversation; `Sidebar` subscribes its own `newMessage` listener (`useChatStore#subscribeToSidebar`) to bump counts/previews live, and `setSelectedUser` clears a badge. Chat and sidebar listeners are removed individually (`chatHandlers`, `sidebarHandlers`), never with a bare `socket.off("newMessage")`, so the sidebar listener survives leaving a chat.
- **Messages & pagination**: `GET /api/messages/:id?before=<messageId>&limit=` (cursor-based; `limit` default 25, max 100) returns `{ messages, pagination: { hasNextPage, nextCursor } }` sorted **newest first**; without `before` it returns the latest page. The client passes the oldest loaded message's id as `before`. `POST /api/messages/send/:id` requires a valid, existing receiver other than the sender, and non-empty text or an image data URL. The frontend store keeps messages newest-first (new/incoming messages are prepended), and `ChatContainer` renders with a `column-reverse` scroll container + `react-infinite-scroll-component` (`inverse`) to load older pages; `lib/utils.js#groupMessagesByDate` groups by day label.
- **Images**: compressed in the browser first (`frontend/src/lib/imageCompression.js#compressImage`: longest side 1600px for chat / 512px for profile pics, JPEG ~80%, small PNGs stay PNG, GIFs unchanged; throws `ImageError` with a user-facing message), then sent as base64 data URLs in JSON (body limit 10mb; an oversized body gets a JSON 413 from the error handler in `index.js`) and uploaded to Cloudinary server-side (profile pics and message images); the server rejects anything that isn't a `data:image/` URL. Profile pics go to the `chatty/profile-pics` folder, their `public_id` is stored as `User.profilePicId`, and the previous one is deleted from Cloudinary on change.
- **State**: Zustand stores in `frontend/src/store/` — `useAuthStore` (auth user, socket, online users), `useChatStore` (users, selected user, messages, pagination; reads socket via `useAuthStore.getState()`), `useThemeStore` (daisyUI theme persisted in localStorage, applied via `data-theme` in `App.jsx`).
- **Models quirk**: the User model is registered as `"users"` (collection name), not `"User"`. Its `toJSON` always drops `password` and `profilePicId` (still use `.select("-password")`; `.lean()` results bypass `toJSON`). `Message` has indexes `{senderId, receiverId, createdAt: -1}` and `{receiverId, seen}`. Emails are stored lowercased (`lowercase: true`); `auth.controllers.js#findUserByEmail` also matches case-insensitively (collation) for older mixed-case accounts.
- **Seed script**: `src/seeds/user.seed.js` bcrypt-hashes passwords and skips existing emails. Credentials match those shown in the UI: `firstname.lastname@example.com` / `firstname@123`, plus `testuser@example.com` / `Testuser@123`.
- **Node version**: Node 26 removed `buffer.SlowBuffer`; `jsonwebtoken` must stay ≥ 9.0.3 (older versions pull `jwa@1` → `buffer-equal-constant-time`, which crashes on import).
