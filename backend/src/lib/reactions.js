// ===== Reactions: the emojis people can react to a message with =====
// Keep in sync with frontend/src/constants (REACTION_EMOJIS), which shows them in the
// picker; test/reactions.test.js fails if the two lists drift apart. The server only
// accepts these, so a client can't store arbitrary text as a "reaction".
export const REACTION_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];
