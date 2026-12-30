import { createHash } from "node:crypto";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DEFAULT_PROJECT } from "@/lib/defaults";
import { useProject } from "@/lib/storage";

const POLL_MS = 3000;
const SAVE_MS = 600;

const wait = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));

let container: EventTarget;

beforeEach(() => {
  // The hook renders no DOM. React only needs a root and event targets in Node.
  const window = Object.assign(new EventTarget(), { HTMLIFrameElement: class {} });
  const document = Object.assign(new EventTarget(), { defaultView: window, hidden: false });
  container = Object.assign(new EventTarget(), { nodeType: 1, tagName: "DIV", ownerDocument: document });
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", document);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Opens the editor's project hook, runs `body` against it, then unmounts. */
async function withEditor(body: (editor: () => ReturnType<typeof useProject>) => Promise<void>) {
  let project!: ReturnType<typeof useProject>;
  function Editor() {
    project = useProject(() => {});
    return null;
  }
  const root = createRoot(container as unknown as HTMLElement);
  try {
    await act(async () => root.render(createElement(Editor)));
    await body(() => project);
  } finally {
    await act(async () => root.unmount());
  }
}

it("retries the same disk revision after a transient project read failure", async () => {
  const project = (appName: string) =>
    Response.json({ ok: true, state: { ...DEFAULT_PROJECT, appName } }, { headers: { etag: appName } });
  const read = vi.fn()
    .mockResolvedValueOnce(project("Before"))
    .mockResolvedValueOnce(Response.json({ ok: false }, { status: 503 }))
    .mockResolvedValueOnce(project("After"));
  vi.stubGlobal("fetch", async (url: string) =>
    url === "/api/project/revision" ? Response.json({ revision: "After" }) : read());

  await withEditor(async (editor) => {
    expect(editor().state.appName).toBe("Before");
    await wait(POLL_MS);
    expect(read).toHaveBeenCalledTimes(2);
    expect(editor().state.appName).toBe("Before");
    await wait(POLL_MS);
    expect(editor().state.appName).toBe("After");
  });
});

/** A project file served like the real API: its revision is a hash of its contents. */
function fakeDisk(appName: string) {
  const file = (name: string) => JSON.stringify({ ...DEFAULT_PROJECT, appName: name });
  const disk = {
    contents: file(appName),
    write: (name: string) => { disk.contents = file(name); },
    revision: () => `"${createHash("sha256").update(disk.contents).digest("hex")}"`,
    appName: () => (JSON.parse(disk.contents) as { appName: string }).appName,
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url === "/api/project/revision") return Response.json({ revision: disk.revision() });
    if (init?.method === "POST") {
      if (new Headers(init.headers).get("if-match") !== disk.revision()) {
        return Response.json({ ok: false, error: "conflict" }, { status: 412 });
      }
      disk.contents = String(init.body);
      return Response.json({ ok: true }, { headers: { etag: disk.revision() } });
    }
    return Response.json({ ok: true, state: JSON.parse(disk.contents) }, { headers: { etag: disk.revision() } });
  });
  return disk;
}

it.each([
  {
    change: "an edit",
    saved: "Edited",
    apply: (project: ReturnType<typeof useProject>) => project.setState((prev) => ({ ...prev, appName: "Edited" })),
  },
  {
    change: "Undo",
    saved: "Original",
    apply: (project: ReturnType<typeof useProject>) => project.undo(),
  },
])("reloads a restored disk version after $change was saved over it", async ({ saved, apply }) => {
  const disk = fakeDisk("Original");

  await withEditor(async (editor) => {
    expect(editor().state.appName).toBe("Original");

    disk.write("Agent");
    const agentVersion = disk.contents;
    const agentRevision = disk.revision();
    await wait(POLL_MS);
    expect(editor().state.appName).toBe("Agent");

    await act(async () => apply(editor()));
    await wait(SAVE_MS);
    expect(disk.appName()).toBe(saved);
    expect(editor().state.appName).toBe(saved);
    expect(editor().savedAt).not.toBeNull();

    disk.contents = agentVersion;
    expect(disk.revision()).toBe(agentRevision);
    await wait(POLL_MS);
    expect(editor().state.appName).toBe("Agent");

    // The restored version is the one the next edit saves over, without a conflict.
    await act(async () => editor().setState((prev) => ({ ...prev, appName: "Next" })));
    await wait(SAVE_MS);
    expect(editor().conflict).toBe(false);
    expect(disk.appName()).toBe("Next");
  });
});
