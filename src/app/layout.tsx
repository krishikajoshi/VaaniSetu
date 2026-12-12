import type { Metadata } from "next";
import "@fontsource-variable/manrope/wght.css";
import "@fontsource/dm-serif-display/latin-400.css";
import "@fontsource/noto-sans-devanagari/devanagari-400.css";
import "@fontsource/noto-sans-gujarati/gujarati-400.css";
import "@fontsource/noto-sans-kannada/kannada-400.css";
import "@fontsource/noto-sans-tamil/tamil-400.css";
import "@fontsource/noto-sans-telugu/telugu-400.css";
import "leaflet/dist/leaflet.css";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "VaaniSetu · Speak. Verify. Resolve.", template: "%s · VaaniSetu" },
  description: "A multilingual civic reporting prototype from Team Breaking Bad for Build for Bharat.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en-IN" data-scroll-behavior="smooth"><body>{children}</body></html>;
}
