import jwt from "jsonwebtoken";

// A frontend on a different domain than the API only receives the cookie
// with SameSite=None (which requires Secure, already set outside development).
export const cookieOptions = () => ({
  httpOnly: true,
  sameSite: process.env.NODE_ENV === "development" ? "strict" : "none",
  secure: process.env.NODE_ENV !== "development",
});

export const generateToken = async (userId, res) => {
  const token = jwt.sign({ userId }, process.env.JWT_SECRET, {
    expiresIn: "7d",
  });

  res.cookie("jwt", token, {
    ...cookieOptions(),
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days in ms
  });

  return token;
};
