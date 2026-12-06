import express from "express";
import dotenv from "dotenv";
import cookieParser from "cookie-parser";
import { connectDB } from "./src/lib/db.js";
import authRoutes from "./src/routes/auth.route.js";
import messageRoutes from "./src/routes/message.route.js";
import cors from "cors";
import helmet from "helmet"; // Security headers
import { app, server, allowedOrigins } from "./src/lib/socket.js";
import path from "path";

dotenv.config();

const port = process.env.PORT || 5001;
const __dirname = path.resolve();

// Rate limiting: in production the app runs behind a reverse proxy; trust its
// X-Forwarded-For so limits apply per real client IP instead of per proxy
if (process.env.NODE_ENV === "production") app.set("trust proxy", 1);

// Security headers: helmet sets protective HTTP headers on every response (e.g. no MIME
// sniffing, no framing by other sites, HSTS). Its Content-Security-Policy matters when
// this server serves the built frontend; images are also allowed from https hosts
// (Cloudinary, seed avatars) and from data:/blob: URLs (image previews before upload).
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        "img-src": ["'self'", "data:", "blob:", "https:"],
        // Security headers: off so a local production run over http (npm start) still works
        "upgrade-insecure-requests": null,
      },
    },
  })
);

app.use(
  express.json({
    limit: "10mb",
  })
);
app.use(cookieParser());
app.use(cors({ origin: allowedOrigins, credentials: true }));

app.use("/api/auth", authRoutes);
app.use("/api/messages", messageRoutes);

// required this condition to give the path on the server
if (process.env.NODE_ENV === "production") {
  app.use(express.static(path.join(__dirname, "../frontend/dist")));

  app.get("*", (req, res) => {
    res.sendFile(path.join(__dirname, "../frontend", "dist", "index.html"));
  });
}
// Image compression: a request body over the 10mb JSON limit (e.g. a huge image from an
// old client) gets a readable JSON error instead of Express's default HTML error page
app.use((err, req, res, next) => {
  if (err.type === "entity.too.large") {
    return res.status(413).json({ message: "This image is too large to send." });
  }
  next(err);
});

server.listen(port, () => {
  console.log(`server is running on port ${port}`);
  connectDB();
});
