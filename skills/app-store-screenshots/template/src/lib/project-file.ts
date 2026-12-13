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
