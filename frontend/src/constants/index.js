export const THEMES = [
  "light",
  "dark",
  "cupcake",
  // "bumblebee",
  "emerald",
  "corporate",
  "synthwave",
  "retro",
  // "cyberpunk",
  // "valentine",
  "halloween",
  "garden",
  "forest",
  // "aqua",
  "lofi",
  "pastel",
  "fantasy",
  // "wireframe",
  "black",
  "luxury",
  "dracula",
  "cmyk",
  "autumn",
  "business",
  // "acid",
  // "lemonade",
  "night",
  "coffee",
  "winter",
  "dim",
  // "nord",
  "sunset",
];

// ===== Signup rules: the same rules the server enforces (backend auth.controllers.js) =====
// Keep both in sync; checking them here lets the form explain problems before submitting.
export const FULL_NAME_MIN_LENGTH = 3;
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/;
// Signup rules: each password rule with its checklist label, shown live under the field
export const PASSWORD_RULES = [
  { label: "6 to 20 characters", test: (p) => p.length >= 6 && p.length <= 20 },
  { label: "A number", test: (p) => /\d/.test(p) },
  { label: "A lowercase letter", test: (p) => /[a-z]/.test(p) },
  { label: "An uppercase letter", test: (p) => /[A-Z]/.test(p) },
];

// ===== Reactions: the emojis offered in the picker under a message =====
// Must match the server's list (backend/src/lib/reactions.js), which rejects any other;
// backend/test/reactions.test.js checks the two are the same.
export const REACTION_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

// ===== Edit messages: minutes after sending during which "Edit" is offered =====
// Must match the server (backend/src/lib/messageRules.js), which refuses later edits;
// backend/test/delete-edit.test.js checks the two are the same.
export const EDIT_WINDOW_MINUTES = 15;

// Chat search: the search box's maxLength. Must match the server
// (backend/src/lib/messageRules.js), which refuses longer text;
// backend/test/search.test.js checks the two are the same.
export const SEARCH_MAX_QUERY_LENGTH = 100;
