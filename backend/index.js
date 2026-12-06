import dotenv from "dotenv";
import { connectDB } from "./src/lib/db.js";
import { server } from "./src/app.js"; // Automated tests: the app is set up in src/app.js

dotenv.config();

const port = process.env.PORT || 5001;

server.listen(port, () => {
  console.log(`server is running on port ${port}`);
  connectDB();
});
