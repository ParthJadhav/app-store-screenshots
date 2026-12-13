"use client";
import * as React from "react";
import { Button } from "@/components/ui/button";

/** What the editor shows in place of itself when drawing it throws. */
export function ErrorScreen({ error, retry }: { error: unknown; retry: () => void }) {
  React.useEffect(() => {
    console.error(error);
  }, [error]);
  const message = error instanceof Error ? error.message : String(error);

  return (
    <div role="alert" className="flex min-h-dvh items-center justify-center bg-background p-6 text-foreground">
      <div className="w-full max-w-md stack-4">
        <h1 className="text-lg font-semibold">The editor stopped working</h1>
        <p className="text-sm text-muted-foreground">
          Changes are written to <code className="font-mono text-xs">app-store-screenshots.json</code> as you make
          them, so at most your last edit is missing.
        </p>
        {message ? (
          <pre className="max-h-40 overflow-auto rounded-md border bg-muted p-3 text-xs whitespace-pre-wrap">{message}</pre>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button onClick={retry}>Reopen the editor</Button>
          <Button variant="outline" onClick={() => window.location.reload()}>Reload the page</Button>
        </div>
        <p className="text-xs text-muted-foreground">
          If it stops again straight away, the project file holds something the editor can&apos;t draw. Restore an
          earlier version of the file, then reload.
        </p>
      </div>
    </div>
  );
}
