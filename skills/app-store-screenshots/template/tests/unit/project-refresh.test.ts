import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { DEFAULT_PROJECT } from "@/lib/defaults";
import { useProject } from "@/lib/storage";

it("retries the same disk revision after a transient project read failure", async () => {
  // The hook renders no DOM. React only needs a root and event targets in Node.
  const window = Object.assign(new EventTarget(), { HTMLIFrameElement: class {} });
  const document = Object.assign(new EventTarget(), { defaultView: window, hidden: false });
  const container = Object.assign(new EventTarget(), { nodeType: 1, tagName: "DIV", ownerDocument: document });
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", document);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();

  const project = (appName: string) =>
    Response.json({ ok: true, state: { ...DEFAULT_PROJECT, appName } }, { headers: { etag: appName } });
  const read = vi.fn()
    .mockResolvedValueOnce(project("Before"))
    .mockResolvedValueOnce(Response.json({ ok: false }, { status: 503 }))
    .mockResolvedValueOnce(project("After"));
  vi.stubGlobal("fetch", async (url: string) =>
    url === "/api/project/revision" ? Response.json({ revision: "After" }) : read());

  let name = "";
  function Editor() {
    name = useProject(() => {}).state.appName;
    return null;
  }

  const root = createRoot(container as unknown as HTMLElement);
  try {
    await act(async () => root.render(createElement(Editor)));
    expect(name).toBe("Before");
    await act(async () => vi.advanceTimersByTimeAsync(3000));
    expect(read).toHaveBeenCalledTimes(2);
    expect(name).toBe("Before");
    await act(async () => vi.advanceTimersByTimeAsync(3000));
    expect(name).toBe("After");
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
