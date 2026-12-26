// The project file on disk, as the API routes see it. Server only.
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";

const PROJECT_FILE = "app-store-screenshots.json";

export function projectFilePath() {
  return path.join(process.cwd(), PROJECT_FILE);
}

/** The file's text, or null when the project has never been saved. */
export async function readProjectFile(): Promise<string | null> {
  try {
    return await fs.readFile(projectFilePath(), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return null;
  }
}

/** ETag of the file's exact contents. Any writer changing the file changes it. */
export function projectRevision(raw: string | null) {
  return `"${raw === null ? "missing" : createHash("sha256").update(raw).digest("hex")}"`;
}

// Only for the editor's idle change hint. Reads and If-Match checks still
// hash the exact text being loaded or replaced.
let lastPoll: { stamp: string; revision: string; expires: number } | undefined;

async function fileStamp() {
  const file = projectFilePath();
  try {
    const stat = await fs.stat(file, { bigint: true });
    // Let even coarse filesystem clocks tick past an in-progress edit.
    if (Number(stat.ctimeMs) > Date.now() - 2000) return null;
    return [file, stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(":");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    return null;
  }
}

export async function pollProjectRevision(): Promise<string> {
  const stamp = await fileStamp();
  if (stamp && lastPoll?.stamp === stamp && performance.now() < lastPoll.expires) return lastPoll.revision;

  lastPoll = undefined;
  const raw = await readProjectFile();
  const revision = projectRevision(raw);
  // Never associate a read with a different file after a concurrent write.
  // Periodically verify the contents even on filesystems with stale metadata.
  if (raw !== null && stamp && stamp === await fileStamp()) {
    lastPoll = { stamp, revision, expires: performance.now() + 60_000 };
  }
  return revision;
}
