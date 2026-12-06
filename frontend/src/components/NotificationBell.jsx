import { useState } from "react";
import { Bell, BellOff, BellRing } from "lucide-react";
import toast from "react-hot-toast";
import {
  notificationsSupported,
  requestNotificationPermission,
} from "../lib/notifications";

// ===== Tab notifications: navbar button to turn on desktop notifications =====
// Browsers only allow the permission prompt from a click, so it can't be asked
// automatically. The icon shows the current state:
//   Bell     – not decided yet: click to allow
//   BellRing – allowed
//   BellOff  – blocked: has to be changed in the browser's site settings
const NotificationBell = () => {
  const [permission, setPermission] = useState(() =>
    notificationsSupported() ? Notification.permission : "unsupported"
  );

  if (permission === "unsupported") return null;

  const handleClick = async () => {
    if (permission === "granted") {
      toast.success("Desktop notifications are on");
      return;
    }
    if (permission === "denied") {
      toast.error(
        "Notifications are blocked. Allow them for this site in your browser settings."
      );
      return;
    }
    const result = await requestNotificationPermission();
    setPermission(result);
    if (result === "granted") toast.success("Desktop notifications turned on");
  };

  const Icon =
    permission === "granted" ? BellRing : permission === "denied" ? BellOff : Bell;
  const label =
    permission === "granted"
      ? "Notifications on"
      : permission === "denied"
      ? "Notifications blocked"
      : "Enable notifications";

  return (
    <button
      type="button"
      onClick={handleClick}
      className={`btn btn-sm gap-2 ${permission === "default" ? "btn-primary" : ""}`}
      title={label}
      aria-label={label}>
      <Icon className="size-4" />
      <span className="hidden md:inline">{label}</span>
    </button>
  );
};

export default NotificationBell;
