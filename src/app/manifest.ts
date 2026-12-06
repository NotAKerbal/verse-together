import type { MetadataRoute } from "next";
import { APP_BACKGROUND_LIGHT } from "@/lib/appChrome";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Verse Together",
    short_name: "Verse Together",
    description: "Share verses, bear testimony, and learn together.",
    start_url: "/browse",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: APP_BACKGROUND_LIGHT,
    theme_color: APP_BACKGROUND_LIGHT,
    categories: ["books", "education", "lifestyle"],
    icons: [
      { src: "/brand/icons/light/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/brand/icons/light/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/brand/icons/light/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Browse", url: "/browse", icons: [{ src: "/brand/icons/light/icon-192.png", sizes: "192x192" }] },
      { name: "Journal", url: "/notes", icons: [{ src: "/brand/icons/light/icon-192.png", sizes: "192x192" }] },
      {
        name: "Come Follow Me",
        url: "/come-follow-me",
        icons: [{ src: "/brand/icons/light/icon-192.png", sizes: "192x192" }],
      },
    ],
  };
}
