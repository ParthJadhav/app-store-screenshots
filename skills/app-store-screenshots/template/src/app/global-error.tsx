"use client";
import { ErrorScreen } from "@/components/editor/error-screen";
// This replaces the root layout, so it brings the stylesheet itself.
import "./globals.css";

export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body>
        <title>App Store Screenshots</title>
        <ErrorScreen error={error} retry={retry} />
      </body>
    </html>
  );
}
