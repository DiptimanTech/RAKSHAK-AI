"use client";

import { useEffect } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { api } from "../../lib/api";
import { auth } from "../../lib/firebase";

const SESSION_ID_KEY = "rakshak_presence_session_id";
const HEARTBEAT_INTERVAL_MS = 30_000;

function createSessionId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (character) => {
    const random = Math.floor(Math.random() * 16);
    return (character === "x" ? random : (random & 0x3) | 0x8).toString(16);
  });
}

function getSessionId() {
  const existing = window.sessionStorage.getItem(SESSION_ID_KEY);
  if (existing) return existing;
  const sessionId = createSessionId();
  window.sessionStorage.setItem(SESSION_ID_KEY, sessionId);
  return sessionId;
}

export function SessionPresence() {
  useEffect(() => {
    let heartbeatTimer: number | undefined;

    const sendHeartbeat = () => {
      if (document.visibilityState !== "visible" || !auth.currentUser) return;
      void api.post("/auth/presence", { session_id: getSessionId() }).catch(() => undefined);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") sendHeartbeat();
    };

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (heartbeatTimer !== undefined) window.clearInterval(heartbeatTimer);
      heartbeatTimer = undefined;
      if (!user) return;

      sendHeartbeat();
      heartbeatTimer = window.setInterval(sendHeartbeat, HEARTBEAT_INTERVAL_MS);
    });

    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (heartbeatTimer !== undefined) window.clearInterval(heartbeatTimer);
    };
  }, []);

  return null;
}
