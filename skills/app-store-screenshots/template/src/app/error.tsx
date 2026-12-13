"use client";
import { ErrorScreen } from "@/components/editor/error-screen";

export default function EditorError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorScreen error={error} retry={retry} />;
}
