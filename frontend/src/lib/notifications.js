// ===== Tab notifications: desktop notifications and a short sound for new messages =====

// Tab notifications: whether this browser supports desktop notifications at all
export const notificationsSupported = () => typeof Notification !== "undefined";

// Tab notifications: the browser's permission ("default" = not asked yet, "granted",
// "denied") or "unsupported"
export const getNotificationPermission = () =>
  notificationsSupported() ? Notification.permission : "unsupported";

// ===== Tab notifications: the user's on/off choice (Profile page switch) =====
// Browsers let a site ask for permission but never revoke it, so turning notifications
// off is an app setting, saved in localStorage. If it was never set, it follows the
// permission (people who allowed notifications before this switch existed stay on).
const PREFERENCE_KEY = "chat-notifications";

export const getNotificationsEnabled = () => {
  const saved = localStorage.getItem(PREFERENCE_KEY);
  if (saved === null) return getNotificationPermission() === "granted";
  return saved === "on";
};

export const setNotificationsEnabled = (enabled) => {
  localStorage.setItem(PREFERENCE_KEY, enabled ? "on" : "off");
};

// Tab notifications: ask for permission. Must be called from a click (Safari and
// Firefox ignore requests that don't come from a user gesture). Returns the result.
export const requestNotificationPermission = async () => {
  if (!notificationsSupported()) return "denied";
  return Notification.requestPermission();
};

// Tab notifications: a short two-tone "ping" made with the Web Audio API, so no sound
// file is needed. Browsers may block audio until the user has interacted with the page;
// then it stays silent, which is fine.
let audioContext = null;
const playPing = () => {
  try {
    audioContext ??= new (window.AudioContext || window.webkitAudioContext)();
    const now = audioContext.currentTime;
    [880, 1320].forEach((frequency, i) => {
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, now + i * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.15, now + i * 0.12 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.12 + 0.18);
      oscillator.connect(gain).connect(audioContext.destination);
      oscillator.start(now + i * 0.12);
      oscillator.stop(now + i * 0.12 + 0.2);
    });
  } catch {
    // audio unavailable: notify silently
  }
};

// Tab notifications: called for a message the user isn't currently looking at.
// Does nothing unless notifications are switched on (Profile page) and allowed by the
// browser; then plays the ping and shows a desktop notification with the sender's name
// and avatar. One notification per sender (tag), so a burst of
// messages replaces the previous one instead of stacking. Clicking it focuses the
// tab and runs onClick (opens that chat).
export const notifyNewMessage = ({ message, sender, onClick }) => {
  if (!getNotificationsEnabled() || getNotificationPermission() !== "granted")
    return;
  playPing();

  const notification = new Notification(sender?.fullName || "New message", {
    body: message.text || (message.image ? "📷 Photo" : ""),
    icon: sender?.profilePic || "/avatar.png",
    tag: `chatty-${message.senderId}`,
  });
  notification.onclick = () => {
    window.focus();
    onClick?.();
    notification.close();
  };
};
