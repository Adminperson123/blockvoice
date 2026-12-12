import type { MetadataRoute } from "next";

// Lets a phone add BlockVoice to its home screen and open it full screen.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "BlockVoice",
    short_name: "BlockVoice",
    description: "Snap a photo of a street problem. It is sent to the city and tracked in public until it is fixed.",
    start_url: "/",
    display: "standalone",
    background_color: "#fafaf5",
    theme_color: "#126043",
    icons: [{ src: "/apple-icon.png", sizes: "180x180", type: "image/png" }],
  };
}
