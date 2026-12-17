import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Kheti Lens",
    short_name: "Kheti Lens",
    description: "Nepali-English crop support for farmers.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f6f4ed",
    theme_color: "#0f3d2e",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
