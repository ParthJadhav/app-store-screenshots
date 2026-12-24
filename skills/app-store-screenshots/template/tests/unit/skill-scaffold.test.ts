import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// Runs the copy commands agents take from SKILL.md. Scaffolded projects ship
// this test without the skill, so there is nothing to check there.
const SKILL_FILE = fileURLToPath(new URL("../../../SKILL.md", import.meta.url));
const FIXTURE_FILE = fileURLToPath(new URL("../harness/migration-fixture.cjs", import.meta.url));

const TEMPLATE = {
  ".github/workflows/e2e.yml": "template workflow",
  ".gitignore": "template ignore",
  "README.md": "template readme",
  "app-store-screenshots.json": "template deck",
  "package.json": "template package",
  "src/app/page.tsx": "template page",
};

let root: string;
let skillDir: string;
let project: string;

function write(dir: string, files: Record<string, string>) {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), text);
  }
}

function files(dir: string) {
  const entries = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  return Object.fromEntries(
    entries.map((entry) => {
      const file = path.join(entry.parentPath, entry.name);
      return [path.relative(dir, file), readFileSync(file, "utf8")];
    }),
  );
}

/** Runs the first bash block after `anchor` in the project folder. */
function runBlock(anchor: string, env: Record<string, string> = {}) {
  const block = readFileSync(SKILL_FILE, "utf8").split(anchor)[1]?.match(/```bash\n([\s\S]*?)\n```/)?.[1];
  if (!block) throw new Error(`SKILL.md has no bash block after "${anchor}"`);
  const script = block.replaceAll("/tmp/", `${root}/backups/`).replaceAll("<SKILL_DIR>", skillDir);
  const result = spawnSync("bash", ["-c", `${script}\nprintf '\\n%s\\n%s' "$PWD" "$BACKUP_DIR"`], { cwd: project, env: { ...process.env, ...env }, encoding: "utf8" });
  expect(result.stderr).toBe("");
  const lines = result.stdout.split("\n");
  const [cwd, backup] = lines.splice(-2);
  return { output: lines.join("\n"), cwd, backup };
}

describe.skipIf(!existsSync(SKILL_FILE))("SKILL.md copy commands", () => {
  beforeEach(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), "skill scaffold-")));
    skillDir = path.join(root, "skill");
    project = path.join(root, "project");
    write(path.join(skillDir, "template"), TEMPLATE);
    mkdirSync(project);
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  describe("new scaffold", () => {
    const scaffold = () => runBlock("### Copy the Template");

    it("fills an empty folder with the whole template", () => {
      expect(scaffold().cwd).toBe(project);
      expect(files(project)).toEqual(TEMPLATE);
    });

    it("treats a folder holding only .git and .DS_Store as empty", () => {
      const existing = { ".git/HEAD": "ref", ".DS_Store": "" };
      write(project, existing);
      expect(scaffold().cwd).toBe(project);
      expect(files(project)).toEqual({ ...existing, ...TEMPLATE });
    });

    it("leaves an app repo's own files alone and scaffolds into a subfolder", () => {
      const app = { "README.md": "app readme", ".gitignore": "app ignore", "App/App.swift": "app" };
      write(project, app);
      const target = path.join(project, "app-store-screenshots");
      expect(scaffold().cwd).toBe(target);
      expect(files(target)).toEqual(TEMPLATE);
      rmSync(target, { recursive: true });
      expect(files(project)).toEqual(app);
    });

    it("copies nothing when the subfolder is already in use", () => {
      const app = { "README.md": "app readme", "app-store-screenshots/README.md": "earlier readme" };
      write(project, app);
      const { cwd, output } = scaffold();
      expect(files(project)).toEqual(app);
      expect(cwd).toBe(project);
      expect(output).toContain("Nothing copied");
    });
  });

  describe("in-place migration", () => {
    const migrate = () => runBlock("Recommended migration sequence:");

    it("updates the editor but keeps the project's README, .gitignore and workflows", () => {
      const kept = {
        "README.md": "app readme",
        ".gitignore": "app ignore",
        ".github/workflows/app.yml": "app workflow",
        "app-store-screenshots.json": "app deck",
        "public/screenshots/en/01.png": "app capture",
      };
      write(project, { ...kept, "package.json": "old package", "src/app/page.tsx": "old page" });
      const { cwd, backup } = migrate();
      expect(cwd).toBe(project);
      expect(files(project)).toEqual({ ...kept, "package.json": "template package", "src/app/page.tsx": "template page" });
      expect(files(backup)).toMatchObject({ "README.md": "app readme", ".gitignore": "app ignore", "src/app/page.tsx": "old page" });
    });

    it("adds the template's README and .gitignore only when they are missing, and never its workflow", () => {
      write(project, { "src/app/page.tsx": "old page" });
      migrate();
      const { ".github/workflows/e2e.yml": _workflow, ...expected } = TEMPLATE;
      expect(files(project)).toEqual(expected);
    });
  });

  describe.each([
    ["SKILL.md", (backup: string) => runBlock("Use a small JSON script like this", { BACKUP_DIR: backup })],
    [
      "migration-fixture.cjs",
      (backup: string) =>
        execFileSync(process.execPath, [FIXTURE_FILE], { cwd: project, env: { ...process.env, BACKUP_DIR: backup } }),
    ],
  ])("project state after a migration with the script in %s", (_name, coerce) => {
    const slide = (id: string) => ({ id, layout: "hero", label: {}, headline: { en: id }, screenshot: "" });
    const samples = { iphone: [slide("sample")], ipad: [slide("sample-ipad")] };
    const readState = () => JSON.parse(readFileSync(path.join(project, "app-store-screenshots.json"), "utf8"));

    /** Migrates a project; `extracted` is what the agent adds to the project file after the copy. */
    function migrateState(original: object | null, extracted: object = {}) {
      const template = { schemaVersion: 3, connectedCanvas: true, slidesByDevice: samples };
      write(path.join(skillDir, "template"), { "app-store-screenshots.json": JSON.stringify(template) });
      write(project, { "src/app/page.tsx": "old page" });
      if (original) write(project, { "app-store-screenshots.json": JSON.stringify(original) });
      const { backup } = runBlock("Recommended migration sequence:");
      write(project, { "app-store-screenshots.json": JSON.stringify({ ...readState(), ...extracted }) });
      coerce(backup);
      return readState();
    }

    it("isolates a project that had no project file and keeps the starter slides", () => {
      expect(migrateState(null)).toMatchObject({ schemaVersion: 2, connectedCanvas: false, slidesByDevice: samples });
    });

    it("replaces the template's samples with extracted slides", () => {
      const state = migrateState(null, { slides: [slide("extracted")] });
      expect(state.connectedCanvas).toBe(false);
      expect(state.slidesByDevice).toEqual({ iphone: [slide("extracted")] });
    });

    it("keeps device decks extracted into the project file", () => {
      const slidesByDevice = { android: [slide("extracted")] };
      const state = migrateState(null, { slidesByDevice });
      expect(state.connectedCanvas).toBe(false);
      expect(state.slidesByDevice).toEqual(slidesByDevice);
    });

    it("keeps extracted device decks when a features list was carried over too", () => {
      const slidesByDevice = { iphone: [slide("extracted")], ipad: [slide("extracted-ipad")] };
      const state = migrateState(null, { slidesByDevice, features: ["Offline", "Sync"] });
      expect(state.connectedCanvas).toBe(false);
      expect(state.slidesByDevice).toEqual(slidesByDevice);
    });

    it("keeps an original's connected canvas and its decks over a leftover slides list", () => {
      const slidesByDevice = { android: [slide("original")] };
      const state = migrateState({ connectedCanvas: true, slidesByDevice, slides: [slide("leftover")] });
      expect(state.connectedCanvas).toBe(true);
      expect(state.slidesByDevice).toEqual(slidesByDevice);
    });

    it("isolates an original without the flag and keeps its decks", () => {
      const slidesByDevice = { android: [slide("original")] };
      const state = migrateState({ slidesByDevice });
      expect(state.connectedCanvas).toBe(false);
      expect(state.slidesByDevice).toEqual(slidesByDevice);
    });
  });
});
