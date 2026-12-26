import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Orbit",
    lang: "en",
    description: "Time, money, and knowledge in one place",
    short_name: "Orbit",
    start_url: "/",
    display: "standalone",
    theme_color: "#0b6b5c",
    background_color: "#f4f6f5",
    icons: [192, 512].map((size) => ({
      src: "/orbit-" + size + ".png",
      sizes: size + "x" + size,
      type: "image/png",
    })),
  };
}
