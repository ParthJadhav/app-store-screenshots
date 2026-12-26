import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UploadUnreachableError, uploadImage } from "@/lib/upload-image";

const DATA = "data:image/png;base64,AAAA";
const PATH = "/screenshots/uploaded/0123456789abcdef.png";
const saved = () => Response.json({ ok: true, path: PATH });
const dropped = () => Promise.reject(new TypeError("Failed to fetch"));
const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response> | Response>();

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => fetchMock(url, init));
  vi.stubGlobal("window", new EventTarget());
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const always = () => true;
/** Settles an upload while the clock runs, however long it waits. */
async function settle(upload: Promise<string | undefined>) {
  const result = upload.catch((error: Error) => error);
  await vi.runAllTimersAsync();
  return result;
}

describe("uploadImage", () => {
  it("returns the stored path", async () => {
    fetchMock.mockImplementation(saved);
    expect(await settle(uploadImage(DATA, always))).toBe(PATH);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps the image inline only when there is no upload endpoint", async () => {
    fetchMock.mockImplementation(() => new Response("<h1>Not found</h1>", { status: 404 }));
    expect(await settle(uploadImage(DATA, always))).toBe(DATA);
  });

  it.each([
    [400, { ok: false, error: "Unsupported data URL" }, "Unsupported data URL"],
    [413, null, "Image upload was rejected"],
    [500, { ok: false, error: "ENOSPC" }, "The server couldn't save the image (ENOSPC)"],
    [500, null, "The server couldn't save the image (HTTP 500)"],
    [501, null, "The server couldn't save the image (HTTP 501)"],
    [200, { ok: false, path: PATH }, "The server couldn't save the image (HTTP 200)"],
    [200, { ok: true, path: 42 }, "The server couldn't save the image (HTTP 200)"],
    [200, null, "The server couldn't save the image (HTTP 200)"],
  ])("fails at once on HTTP %i with %j", async (status, json, message) => {
    fetchMock.mockImplementation(() => new Response(json ? JSON.stringify(json) : "<html>", { status }));
    const error = await settle(uploadImage(DATA, always));
    expect(error).toEqual(new Error(message));
    expect(error).not.toBeInstanceOf(UploadUnreachableError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("sends the image again after a drop, a lost reply or a gateway error", async () => {
    const lostReply = new Response(new ReadableStream({ start: (stream) => stream.error(new TypeError("network error")) }));
    fetchMock.mockImplementationOnce(dropped).mockResolvedValueOnce(lostReply)
      .mockResolvedValueOnce(new Response("", { status: 503 })).mockImplementation(saved);
    const onRetry = vi.fn();
    expect(await settle(uploadImage(DATA, always, onRetry))).toBe(PATH);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("tries again as soon as the browser is back online", async () => {
    fetchMock.mockImplementation(dropped);
    const upload = uploadImage(DATA, always);
    await vi.advanceTimersByTimeAsync(20_000);
    const tries = fetchMock.mock.calls.length;
    fetchMock.mockImplementation(saved);
    window.dispatchEvent(new Event("online"));
    expect(await upload).toBe(PATH);
    expect(fetchMock).toHaveBeenCalledTimes(tries + 1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("gives up after about a minute without a connection", async () => {
    fetchMock.mockImplementation(dropped);
    const start = Date.now();
    expect(await settle(uploadImage(DATA, always))).toBeInstanceOf(UploadUnreachableError);
    expect(Date.now() - start).toBe(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(8);
  });

  it("counts time spent resending large files toward the retry window", async () => {
    fetchMock.mockImplementationOnce(dropped).mockImplementation(() =>
      new Promise((resolve) => setTimeout(() => resolve(new Response("", { status: 503 })), 31_000))
    );
    const start = Date.now();
    expect(await settle(uploadImage(DATA, always))).toBeInstanceOf(UploadUnreachableError);
    expect(Date.now() - start).toBe(65_000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("doesn't retry a rejected upload when the rejection body is lost", async () => {
    const body = new ReadableStream({ start: (stream) => stream.error(new TypeError("network error")) });
    fetchMock.mockResolvedValueOnce(new Response(body, { status: 413 }));
    expect(await settle(uploadImage(DATA, always))).toEqual(new Error("Image upload was rejected"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("stops retrying once the image is no longer wanted", async () => {
    fetchMock.mockImplementation(dropped);
    let wanted = true;
    const upload = uploadImage(DATA, () => wanted);
    await vi.advanceTimersByTimeAsync(500);
    wanted = false;
    expect(await settle(upload)).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("allows time for the image's size, then fails without inlining or resending", async () => {
    const abort = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(abort.signal);
    fetchMock.mockImplementation((_, { signal }) => new Promise((_resolve, reject) => {
      signal!.addEventListener("abort", () => reject(signal!.reason));
    }));
    // The largest image the editor accepts, on slow 4G (200 KB/s), takes 56 s.
    const upload = uploadImage(`data:image/png;base64,${"A".repeat(11_184_812)}`, always);
    expect(timeout.mock.calls[0][0]).toBeGreaterThan(4 * 56_000 * 0.9);
    expect(timeout.mock.calls[0][0]).toBeLessThan(5 * 60_000);
    abort.abort(new DOMException("timed out", "TimeoutError"));
    expect(await settle(upload)).toBeInstanceOf(UploadUnreachableError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
