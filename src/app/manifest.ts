import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Orbit",
    short_name: "Orbit",
    start_url: "/",
    display: "standalone",
    theme_color: "#14181f",
    background_color: "#f2f4f7",
    icons: [192, 512].map((size) => ({
      src: "/orbit-" + size + ".png",
      sizes: size + "x" + size,
      type: "image/png",
    })),
  };
}
