import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "PAVANI GAMING FF",
    short_name: "PAVANI GAMING",
    description: "Live streams, videos, guild and fan community of PAVANI GAMING.",
    start_url: "/?source=pwa",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#07060b",
    theme_color: "#07060b",
    categories: ["entertainment", "games", "social"],
    icons: [
      { src: "/api/brand/icon?size=192", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/api/brand/icon?size=512", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/api/brand/icon?size=512&maskable=1", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Live", url: "/live" },
      { name: "Videos", url: "/videos" },
      { name: "Dashboard", url: "/dashboard" },
    ],
  };
}
