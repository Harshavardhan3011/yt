"use client";
import { useEffect, useState } from "react";
import { Bell, BellRing, BellOff } from "lucide-react";
import { cn } from "@/lib/utils";

function urlB64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export async function ensurePushSubscription(): Promise<PushSubscription | null> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return null;
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return null;
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    if (!key) return null;
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8Array(key) });
  }
  await fetch("/api/push/subscribe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(sub.toJSON()) });
  return sub;
}

type State = "unsupported" | "idle" | "on" | "denied" | "busy" | "ios";

export function PushButton({ className, compact, topic, label }: { className?: string; compact?: boolean; topic?: string; label?: string }) {
  const [state, setState] = useState<State>("idle");
  const [topicDone, setTopicDone] = useState(false);

  useEffect(() => {
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone;
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      setState(isIos && !standalone ? "ios" : "unsupported");
      return;
    }
    if (Notification.permission === "denied") return setState("denied");
    navigator.serviceWorker.getRegistration().then(async (reg) => {
      const sub = await reg?.pushManager.getSubscription();
      if (sub && Notification.permission === "granted") setState("on");
    });
    if (topic) setTopicDone(localStorage.getItem(`notify:${topic}`) === "1");
  }, [topic]);

  async function enable() {
    setState("busy");
    try {
      const sub = await ensurePushSubscription();
      if (!sub) {
        setState(Notification.permission === "denied" ? "denied" : "idle");
        return;
      }
      if (topic) {
        await fetch("/api/push/topic", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ topic, endpoint: sub.endpoint }) });
        localStorage.setItem(`notify:${topic}`, "1");
        setTopicDone(true);
      }
      setState("on");
    } catch {
      setState("idle");
    }
  }

  if (state === "ios")
    return (
      <p className={cn("text-xs text-muted", className)}>
        On iPhone: tap <b>Share → Add to Home Screen</b>, open the app, then enable notifications.
      </p>
    );
  if (state === "unsupported") return compact ? null : <p className={cn("text-xs text-muted", className)}>Notifications aren't supported in this browser.</p>;
  if (state === "denied")
    return (
      <span className={cn("btn btn-ghost btn-sm cursor-default opacity-70", className)}>
        <BellOff className="size-4" /> Blocked in browser settings
      </span>
    );
  const done = topic ? topicDone : state === "on";
  return (
    <button onClick={enable} disabled={state === "busy" || done} className={cn("btn", done ? "btn-ghost" : "btn-fire", compact && "btn-sm", className)}>
      {done ? <BellRing className="size-4 text-ember" /> : <Bell className="size-4" />}
      {done ? (topic ? "You'll be notified" : "Notifications on") : state === "busy" ? "Enabling…" : label || (topic ? "Notify me" : "Enable notifications")}
    </button>
  );
}
