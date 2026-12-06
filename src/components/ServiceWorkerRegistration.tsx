"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { listenForInstallPrompt } from "@/lib/installPrompt";
import { scheduleIdleTask } from "@/lib/idle";

const SERVICE_WORKER_URL = "/sw.js";
const SERVICE_WORKER_ENABLED = process.env.NODE_ENV === "production";

async function unregisterServiceWorkers() {
  const registrations = await navigator.serviceWorker.getRegistrations();
  await Promise.all(registrations.map((registration) => registration.unregister()));
}

const START_PATH = "/browse";
const UNREPORTED_PAGE_LIMIT = 20;
const unreportedPages: string[] = [];

function reportPage(url: string) {
  const controller = navigator.serviceWorker.controller;
  if (!controller) {
    if (!unreportedPages.includes(url)) unreportedPages.push(url);
    if (unreportedPages.length > UNREPORTED_PAGE_LIMIT) unreportedPages.shift();
    return;
  }
  controller.postMessage({ type: "cache-page", url });
}

function reportUnreportedPages() {
  const startUrl = new URL(START_PATH, window.location.origin).href;
  const pages = [startUrl, ...unreportedPages.splice(0), window.location.href];
  [...new Set(pages)].forEach(reportPage);
}

export default function ServiceWorkerRegistration() {
  const pathname = usePathname();
  const search = useSearchParams().toString();

  useEffect(() => {
    listenForInstallPrompt();
    if (!("serviceWorker" in navigator)) return;
    if (!SERVICE_WORKER_ENABLED) {
      void unregisterServiceWorkers().catch(() => undefined);
      return;
    }
    navigator.serviceWorker.addEventListener("controllerchange", reportUnreportedPages);
    const cancelRegistration = scheduleIdleTask(() => {
      void navigator.serviceWorker
        .register(SERVICE_WORKER_URL, { scope: "/", updateViaCache: "none" })
        .catch(() => undefined);
    });
    return () => {
      cancelRegistration();
      navigator.serviceWorker.removeEventListener("controllerchange", reportUnreportedPages);
    };
  }, []);

  useEffect(() => {
    if (!SERVICE_WORKER_ENABLED || !("serviceWorker" in navigator)) return;
    const url = window.location.href;
    scheduleIdleTask(() => reportPage(url));
  }, [pathname, search]);

  return null;
}
