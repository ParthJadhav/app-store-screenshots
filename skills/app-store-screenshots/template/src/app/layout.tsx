import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { APPEARANCE_SCRIPT } from "@/lib/appearance";
import "./globals.css";

// next/font's default fallback is a resized local Arial, which the exporter
// cannot embed: Arabic or Hebrew copy would wrap differently in the PNGs.
const font = Inter({ subsets: ["latin"], adjustFontFallback: false, fallback: ["system-ui", "sans-serif"] });

export const metadata: Metadata = {
  title: "App Store Screenshots",
  description: "Design and export App Store + Google Play screenshots.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The script below may add `dark` before React hydrates.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: APPEARANCE_SCRIPT }} />
      </head>
      <body className={font.className}>{children}</body>
    </html>
  );
}
