import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pollProjectRevision, projectFilePath, projectRevision } from "@/lib/project-file";

let directory: string;
let file: string;
beforeEach(async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), "revision-"));
  vi.spyOn(process, "cwd").mockReturnValue(directory);
  file = projectFilePath();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(directory, { recursive: true, force: true });
});

describe("idle revision polls", () => {
  it("reuses one digest for a settled file and periodically checks its contents", async () => {
    await fs.writeFile(file, "one");
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 5000);
    const reads = vi.spyOn(fs, "readFile");
    const clock = vi.spyOn(performance, "now").mockReturnValue(0);
    for (let i = 0; i < 20; i++) {
      clock.mockReturnValue(i * 3000);
      expect(await pollProjectRevision()).toBe(projectRevision("one"));
    }
    expect(reads).toHaveBeenCalledTimes(1);
    clock.mockReturnValue(60_000);
    expect(await pollProjectRevision()).toBe(projectRevision("one"));
    expect(reads).toHaveBeenCalledTimes(2);
  });

  it("observes recent same-length edits, replacement with preserved mtime and deletion", async () => {
    expect(await pollProjectRevision()).toBe(projectRevision(null));
    await fs.writeFile(file, "one");
    expect(await pollProjectRevision()).toBe(projectRevision("one"));
    await fs.writeFile(file, "two");
    expect(await pollProjectRevision()).toBe(projectRevision("two"));
    const time = new Date(1_700_000_000_000);
    await fs.utimes(file, time, time);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 5000);
    expect(await pollProjectRevision()).toBe(projectRevision("two"));
    await fs.writeFile(file + ".tmp", "six");
    await fs.utimes(file + ".tmp", time, time);
    await fs.rename(file + ".tmp", file);
    expect(await pollProjectRevision()).toBe(projectRevision("six"));
    await fs.unlink(file);
    expect(await pollProjectRevision()).toBe(projectRevision(null));
  });

  it("keeps reading recent writes even on a coarse file clock", async () => {
    await fs.writeFile(file, "one");
    const reads = vi.spyOn(fs, "readFile");
    await pollProjectRevision();
    await pollProjectRevision();
    expect(reads).toHaveBeenCalledTimes(2);
  });
});
