import type { MetadataRoute } from "next";

/**
 * The maskable icon lets Android fit the artwork to its launcher shape.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ZYRAVA",
    short_name: "ZYRAVA",
    description:
      "Browse music by region — pick a language, search anything, and listen with your own equalizer.",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "fullscreen",
    orientation: "any",
    launch_handler: {
      client_mode: ["focus-existing", "auto"],
    },
    background_color: "#17111c",
    theme_color: "#17111c",
    categories: ["music", "entertainment"],
    /* Long-press on the app icon on Android/iOS lands here — the OS lists
       these as the app's own quick actions. */
    shortcuts: [
      { name: "Liked songs", short_name: "Liked", url: "/?tab=liked" },
      { name: "Downloads", short_name: "Downloads", url: "/?tab=downloads" },
      { name: "Offline files", short_name: "Offline", url: "/?tab=offline" },
    ],
    icons: [
      { src: "/icons/pwa-192x192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/pwa-512x512.png", sizes: "512x512", type: "image/png" },
      {
        src: "/icons/maskable-512x512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
