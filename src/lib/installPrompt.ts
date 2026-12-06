"use client";

import { useSyncExternalStore } from "react";

type InstallChoice = { outcome: "accepted" | "dismissed"; platform: string };

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<InstallChoice>;
};

export type InstallAvailability = "unknown" | "installed" | "prompt" | "ios" | "unavailable";

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installedThisSession = false;
let listening = false;
const subscribers = new Set<() => void>();

function notify() {
  subscribers.forEach((subscriber) => subscriber());
}

export function listenForInstallPrompt() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("beforeinstallprompt", (event) => {
    deferredPrompt = event as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    installedThisSession = true;
    notify();
  });
}

export function isStandaloneDisplay() {
  if (typeof window === "undefined") return false;
  const navigatorStandalone = (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return navigatorStandalone || window.matchMedia("(display-mode: standalone)").matches;
}

export function isAppleTouchDevice(userAgent: string, maxTouchPoints: number) {
  if (/iPhone|iPad|iPod/.test(userAgent)) return true;
  return /Macintosh/.test(userAgent) && maxTouchPoints > 1;
}

function currentAvailability(): InstallAvailability {
  if (installedThisSession || isStandaloneDisplay()) return "installed";
  if (deferredPrompt) return "prompt";
  if (isAppleTouchDevice(window.navigator.userAgent, window.navigator.maxTouchPoints)) return "ios";
  return "unavailable";
}

function subscribe(subscriber: () => void) {
  listenForInstallPrompt();
  subscribers.add(subscriber);
  return () => {
    subscribers.delete(subscriber);
  };
}

export function useInstallAvailability(): InstallAvailability {
  return useSyncExternalStore(subscribe, currentAvailability, () => "unknown");
}

export async function promptInstall(): Promise<InstallChoice["outcome"] | null> {
  const event = deferredPrompt;
  if (!event) return null;
  deferredPrompt = null;
  notify();
  await event.prompt();
  const choice = await event.userChoice;
  return choice.outcome;
}
