import express from "express";
import dotenv from "dotenv";
import cookieParser from "cookie-parser";
import { connectDB } from "./src/lib/db.js";
import authRoutes from "./src/routes/auth.route.js";
import messageRoutes from "./src/routes/message.route.js";
import cors from "cors";
import { app, server, allowedOrigins } from "./src/lib/socket.js";
import path from "path";

dotenv.config();

const port = process.env.PORT || 5001;
const __dirname = path.resolve();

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
server.listen(port, () => {
  console.log(`server is running on port ${port}`);
  connectDB();
});
