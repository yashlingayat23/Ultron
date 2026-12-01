import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ULTRON // Personal Voice AI",
    short_name: "ULTRON",
    description:
      "Futuristic personal voice AI assistant powered by Gemini & ElevenLabs with Memory, Google Workspace & Morning Brief.",
    start_url: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#030306",
    theme_color: "#ff3046",
    categories: ["productivity", "utilities"],
    icons: [
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
