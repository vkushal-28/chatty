import bcrypt from "bcryptjs";
import User from "../models/user.model.js";
import { cookieOptions, generateToken } from "../lib/utils.js";
import cloudinary from "../lib/cloudinary.js";

// Signup rules: keep in sync with frontend/src/constants (EMAIL_REGEX, PASSWORD_RULES),
// which shows them on the signup form. The email check used to allow only 2-3 letter
// domain endings, rejecting addresses like name@company.info.
const emailRegex = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/; // regex for email
const passwordRegex = /^(?=.*\d)(?=.*[a-z])(?=.*[A-Z]).{6,20}$/; // regex for password

// Email case: emails are stored lowercased; lookups also ignore case so accounts
// created before normalization (possibly mixed-case) still match.
const normalizeEmail = (email) =>
  typeof email === "string" ? email.trim().toLowerCase() : "";
const findUserByEmail = (email) =>
  User.findOne({ email }).collation({ locale: "en", strength: 2 });

export const signup = async (req, res) => {
  const { fullName, password } = req.body;
  const email = normalizeEmail(req.body.email);

  try {
    if (!fullName || !email || !password) {
      return res.status(400).json({ message: "All fields are required" });
    }

    // validating data from frontend
    if (fullName.trim().length < 3) {
      return res
        .status(403)
        .json({ message: "Fullname must be 3 letters long" });
    }

    if (!email.length) {
      return res.status(403).json({ message: "Enter Email" });
    }

    if (!emailRegex.test(email)) {
      return res.status(403).json({ message: "Email is invalid" });
    }

    if (!passwordRegex.test(password)) {
      return res.status(403).json({
        message:
          "Password should be 6 to 20 characters long with a numeric, 1 lowercase and 1 uppercase letters",
      });
    }

    const user = await findUserByEmail(email);
    if (user) return res.status(400).json({ message: "Email already exists" });

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    const newUser = new User({
      fullName,
      email,
      password: hashedPassword,
    });

    if (newUser) {
      // generate jwt token here
      generateToken(newUser._id, res);
      await newUser.save();

      res.status(201).json({
        _id: newUser._id,
        fullName: newUser.fullName,
        email: newUser.email,
        profilePic: newUser.profilePic,
      });
    } else {
      return res.status(400).json({ message: "Invalid User Data" });
    }
  } catch (error) {
    console.log("Error in signup controller", error.message);
    return res.status(500).json({ message: "Internal Server Error" });
  }
};

export const login = async (req, res) => {
  const { password } = req.body;
  const email = normalizeEmail(req.body.email);
  try {
    if (!email || typeof password !== "string") {
      return res.status(400).json({ message: "Email and password are required" });
    }

    const user = await findUserByEmail(email);

    if (!user) return res.status(401).json({ message: "Invalid Credentials" });

    const isPasswordCorrect = await bcrypt.compare(password, user.password);

    if (!isPasswordCorrect)
      return res.status(401).json({ message: "Invalid Credentials" });

    generateToken(user._id, res);

    res.status(200).json({
      _id: user._id,
      fullName: user.fullName,
      email: user.email,
      profilePic: user.profilePic,
    });
  } catch (error) {
    console.log("Error in login controller", error.message);
    return res.status(500).json({ message: "Internal Server Error" });
  }
};

export const logout = (req, res) => {
  try {
    res.cookie("jwt", "", { ...cookieOptions(), maxAge: 0 });
    return res.status(200).json({ message: "Logged out successfully" });
  } catch (error) {
    console.log("Error in logout controller", error.message);
    return res.status(500).json({ message: "Internal Server Error" });
  }
};

export const updateProfile = async (req, res) => {
  try {
    const { profilePic } = req.body;
    const userId = req.user._id;

    if (!profilePic) {
      return res.status(400).json({ message: "Profile pic is required" });
    }
    // Profile pic upload: accept only an image data URL (what the Profile page sends).
    // A remote URL is refused because Cloudinary would fetch any URL it is given.
    if (typeof profilePic !== "string" || !profilePic.startsWith("data:image/")) {
      return res.status(400).json({ message: "Profile pic must be an image data URL" });
    }

    // Profile pic upload: store it in its own Cloudinary folder, and remember the
    // current picture's id so it can be deleted once the new one is saved
    const uploadResponse = await cloudinary.uploader.upload(profilePic, {
      folder: "chatty/profile-pics",
    });
    const previousPicId = req.user.profilePicId;
    const updatedUser = await User.findByIdAndUpdate(
      userId,
      {
        profilePic: uploadResponse.secure_url,
        profilePicId: uploadResponse.public_id, // Profile pic upload: needed to delete it later
      },
      { new: true }
    ).select("-password -profilePicId"); // Password leak guard: never send the hash to the client

    // Profile pic upload: delete the replaced picture from Cloudinary. Best effort and not
    // awaited: a failed delete only leaves an orphaned file, so the user isn't kept waiting.
    // Pictures not uploaded through the app (seed users) have no id and are left alone.
    if (previousPicId) {
      cloudinary.uploader.destroy(previousPicId).catch((error) =>
        console.log("Failed to delete old profile pic:", error.message)
      );
    }

    res.status(200).json(updatedUser);
  } catch (error) {
    console.log("error in update profile:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};

export const checkAuth = async (req, res) => {
  try {
    return res.status(200).json(req.user);
  } catch (error) {
    console.log("Error in checkAuth controller", error.message);
    return res.status(500).json({ message: "Internal Server Error" });
  }
};
