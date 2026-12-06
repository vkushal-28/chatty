import { useEffect, useState } from "react";
import { Bell, BellOff, BellRing } from "lucide-react";
import toast from "react-hot-toast";
import {
  getNotificationPermission,
  getNotificationsEnabled,
  requestNotificationPermission,
  setNotificationsEnabled,
} from "../lib/notifications";

// ===== Tab notifications: Profile page card with an on/off switch =====
// The switch combines two things:
// - the browser's permission (asked the first time it's switched on; a site can't
//   revoke it, and once denied only the browser's site settings can change it)
// - the app's own on/off choice (saved in localStorage), so it can be switched off
// It's "on" only when both allow it. The status badge says which state applies.
const STATUS = {
  on: {
    label: "Enabled",
    badge: "badge-success",
    icon: BellRing,
    hint: "You'll get a pop-up and a sound for new messages while you're in another chat or tab.",
  },
  off: {
    label: "Disabled",
    badge: "badge-neutral badge-outline",
    icon: Bell,
    hint: "Turn on to get a pop-up and a sound for new messages.",
  },
  blocked: {
    label: "Blocked by browser",
    badge: "badge-error",
    icon: BellOff,
    hint: "Notifications are blocked for this site. Allow them in your browser's site settings (click the icon left of the address bar), then come back here.",
  },
  unsupported: {
    label: "Not supported",
    badge: "badge-neutral badge-outline",
    icon: BellOff,
    hint: "This browser doesn't support desktop notifications.",
  },
};

const NotificationSettings = () => {
  const [permission, setPermission] = useState(getNotificationPermission);
  const [enabled, setEnabled] = useState(getNotificationsEnabled);
  const [isRequesting, setIsRequesting] = useState(false);

  // Tab notifications: follow permission changes made in the browser's settings while
  // this page is open (where the Permissions API supports it)
  useEffect(() => {
    let status;
    const update = () => setPermission(getNotificationPermission());
    navigator.permissions
      ?.query({ name: "notifications" })
      .then((s) => {
        status = s;
        status.addEventListener("change", update);
      })
      .catch(() => {});
    return () => status?.removeEventListener("change", update);
  }, []);

  const state =
    permission === "unsupported"
      ? "unsupported"
      : permission === "denied"
        ? "blocked"
        : enabled && permission === "granted"
          ? "on"
          : "off";
  const { label, badge, icon: Icon, hint } = STATUS[state];
  const isOn = state === "on";
  const canToggle = state === "on" || state === "off";

  const handleToggle = async () => {
    if (isOn) {
      setNotificationsEnabled(false);
      setEnabled(false);
      toast.success("Notifications turned off");
      return;
    }

    // Tab notifications: ask the browser the first time (this click counts as the user
    // gesture browsers require)
    let result = permission;
    if (result !== "granted") {
      setIsRequesting(true);
      result = await requestNotificationPermission();
      setIsRequesting(false);
      setPermission(result);
    }
    if (result !== "granted") {
      toast.error("Notifications weren't allowed by the browser");
      return;
    }
    setNotificationsEnabled(true);
    setEnabled(true);
    toast.success("Notifications turned on");
  };

  return (
    <div className="mt-6 bg-base-200 rounded-xl p-6">
      <h2 className="text-lg font-medium mb-4">Notifications</h2>

      <div className="flex items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`size-10 shrink-0 rounded-full flex items-center justify-center ${
              isOn
                ? "bg-success/15 text-success"
                : "bg-base-100 text-base-content/60"
            }`}>
            <Icon className="size-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">Message notifications</span>
              <span className={`badge badge-sm ${badge}`}>{label}</span>
            </div>
            <p className="text-sm text-base-content/70 mt-1">{hint}</p>
          </div>
        </div>

        <input
          type="checkbox"
          role="switch"
          className="toggle toggle-success shrink-0"
          checked={isOn}
          disabled={!canToggle || isRequesting}
          onChange={handleToggle}
          aria-checked={isOn}
          aria-label="Message notifications"
        />
      </div>
    </div>
  );
};

export default NotificationSettings;
