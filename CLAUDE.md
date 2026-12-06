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

`backend/.env` (not committed; do not read it) must define: `PORT`, `MONGODB_URI`, `JWT_SECRET`, `NODE_ENV`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_SECRET_KEY`.

## Architecture

- **Single HTTP server for REST + sockets**: `backend/src/lib/socket.js` creates the Express `app`, the `http` server and the Socket.IO `io`. `backend/index.js` imports `app`/`server` from there and adds middleware/routes — do not create another `express()` instance.
- **Hardcoded origins**: CORS (`index.js`) and Socket.IO CORS (`socket.js`) allow only `http://localhost:5173`; the frontend hardcodes `http://localhost:5001` in dev (`frontend/src/lib/axios.js`, `BASE_URL` in `useAuthStore.js`) and uses relative `/api` in production.
- **Auth**: JWT stored in an httpOnly `jwt` cookie (`lib/utils.js#generateToken`); `middleware/auth.middleware.js#protectRoute` decodes it and attaches `req.user`. Cookie is `secure` unless `NODE_ENV=development`, so local dev over http needs `NODE_ENV=development`. Axios uses `withCredentials: true`.
- **Realtime**: the client connects with `query.userId`; the server keeps an in-memory `userSocketMap` (userId → socketId), broadcasts `getOnlineUsers`, and `sendMessages` emits `newMessage` to the receiver's socket. Sender adds its own message from the REST response.
- **Messages & pagination**: `GET /api/messages/:id?page=&limit=` returns `{ messages, pagination }` sorted **newest first**. The frontend store keeps messages newest-first (new/incoming messages are prepended), and `ChatContainer` renders with a `column-reverse` scroll container + `react-infinite-scroll-component` (`inverse`) to load older pages; `lib/utils.js#groupMessagesByDate` groups by day label.
- **Images**: sent as base64 data URLs in JSON (body limit 10mb) and uploaded to Cloudinary server-side (profile pics and message images).
- **State**: Zustand stores in `frontend/src/store/` — `useAuthStore` (auth user, socket, online users), `useChatStore` (users, selected user, messages, pagination; reads socket via `useAuthStore.getState()`), `useThemeStore` (daisyUI theme persisted in localStorage, applied via `data-theme` in `App.jsx`).
- **Models quirk**: the User model is registered as `"users"` (collection name), not `"User"`.
- **Seed script**: `src/seeds/user.seed.js` bcrypt-hashes passwords and skips existing emails. Credentials match those shown in the UI: `firstname.lastname@example.com` / `firstname@123`, plus `testuser@example.com` / `Testuser@123`.
- **Node version**: Node 26 removed `buffer.SlowBuffer`; `jsonwebtoken` must stay ≥ 9.0.3 (older versions pull `jwa@1` → `buffer-equal-constant-time`, which crashes on import).
