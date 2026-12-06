import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true, // Email case: always stored lowercased
      trim: true,
    },
    fullName: {
      type: String,
      required: true,
    },
    password: {
      type: String,
      required: true,
      minlength: 6,
    },
    profilePic: {
      type: String,
      default: "",
    },
    // Last seen: when the user's last open tab disconnected (null if never recorded)
    lastSeen: {
      type: Date,
      default: null,
    },
    // Profile pic upload: Cloudinary public_id of profilePic, used to delete the old
    // picture when it's replaced (empty for pictures not uploaded through the app)
    profilePicId: {
      type: String,
      default: "",
    },
  },
  {
    timestamps: true,
    // Password leak guard: whenever a user document is turned into JSON (res.json), drop
    // the password hash and the internal Cloudinary id, even if a query forgot .select()
    toJSON: {
      transform: (_doc, ret) => {
        delete ret.password;
        delete ret.profilePicId;
        return ret;
      },
    },
  }
);

const User = mongoose.model("users", userSchema);
export default User;
