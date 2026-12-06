// ===== Signup rules: the server's checks for new accounts =====
// Keep in sync with frontend/src/constants (EMAIL_REGEX, PASSWORD_RULES), which shows
// them on the signup form; test/signup-rules.test.js fails if the two drift apart.
// The email check used to allow only 2-3 letter domain endings, rejecting addresses
// like name@company.info.
export const emailRegex = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/;
export const passwordRegex = /^(?=.*\d)(?=.*[a-z])(?=.*[A-Z]).{6,20}$/;
