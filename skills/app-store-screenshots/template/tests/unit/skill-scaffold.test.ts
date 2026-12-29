import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// Runs the copy commands agents take from SKILL.md and migration.md. Scaffolded
// projects ship this test without the skill, so there is nothing to check there.
const SKILL_FILE = fileURLToPath(new URL("../../../SKILL.md", import.meta.url));
const MIGRATION_FILE = fileURLToPath(new URL("../../../migration.md", import.meta.url));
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

/** Runs the first bash block after `anchor` in `file` in the project folder. */
function runBlock(file: string, anchor: string, env: Record<string, string> = {}) {
  const block = readFileSync(file, "utf8").split(anchor)[1]?.match(/```bash\n([\s\S]*?)\n```/)?.[1];
  if (!block) throw new Error(`${path.basename(file)} has no bash block after "${anchor}"`);
  const script = block.replaceAll("/tmp/", `${root}/backups/`).replaceAll("<SKILL_DIR>", skillDir);
  const result = spawnSync("bash", ["-c", `${script}\nprintf '\\n%s\\n%s' "$PWD" "$BACKUP_DIR"`], { cwd: project, env: { ...process.env, ...env }, encoding: "utf8" });
  expect(result.stderr).toBe("");
  const lines = result.stdout.split("\n");
  const [cwd, backup] = lines.splice(-2);
  return { output: lines.join("\n"), cwd, backup };
}

describe.skipIf(!existsSync(SKILL_FILE))("skill copy commands", () => {
  beforeEach(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), "skill scaffold-")));
    skillDir = path.join(root, "skill");
    project = path.join(root, "project");
    write(path.join(skillDir, "template"), TEMPLATE);
    mkdirSync(project);
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  describe("new scaffold", () => {
    const scaffold = () => runBlock(SKILL_FILE, "### Copy the Template");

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
    it("is described in the file SKILL.md tells agents to read first", () => {
      const section = readFileSync(SKILL_FILE, "utf8").split("### Migration Path")[1]?.split(/^#{1,3} /m)[0];
      expect(section).toContain(`\`${path.basename(MIGRATION_FILE)}\``);
      expect(existsSync(MIGRATION_FILE)).toBe(true);
    });

    const migrate = () => runBlock(MIGRATION_FILE, "Recommended migration sequence:");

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

  describe("probe for an existing project", () => {
    const probe = () => {
      const block = readFileSync(SKILL_FILE, "utf8").match(/Run lightweight probes:\s+```bash\n([\s\S]*?)\n```/)?.[1] ?? "";
      return spawnSync("bash", ["-c", block], { cwd: project, encoding: "utf8" }).stdout;
    };

    it("names the canvas markers of a current project", () => {
      write(project, { "src/components/editor/slide-canvas.tsx": "export function DeckCanvas() {}\nuse(DeckCanvas);" });
      expect(probe().match(/^.*:DeckCanvas$/gm)).toEqual(["src/components/editor/slide-canvas.tsx:DeckCanvas"]);
    });

    it("shows an older generator's lines and no canvas markers", () => {
      write(project, {
        "src/app/page.tsx": 'import { toPng } from "html-to-image";\nconst PHONE_SCREEN = {};',
        "src/components/editor/screenshot-editor.tsx": 'import { toPng } from "html-to-image";',
        "app/node_modules/html-to-image/index.js": "toPng",
      });
      const output = probe();
      expect(output).toContain('src/app/page.tsx:1:import { toPng } from "html-to-image";\nsrc/app/page.tsx:2:const PHONE_SCREEN = {};');
      expect(output).toContain("src/components/editor/screenshot-editor.tsx\n");
      expect(output).not.toMatch(/DeckCanvas|connectedCanvas|node_modules/);
    });
  });

  describe("current project", () => {
    const TEMPLATE_PACKAGE = fileURLToPath(new URL("../../package.json", import.meta.url));
    const template = (added: Record<string, string>) => write(path.join(skillDir, "template"), added);
    const checkVersion = () => runBlock(SKILL_FILE, "First check whether the installed skill has a newer editor").output;
    const update = (env?: Record<string, string>) => runBlock(SKILL_FILE, "### Update Path", env);

    it.each([
      ["0.1.0", "0.2.0", "Editor update available: 0.1.0 -> 0.2.0"],
      ["0.9.0", "0.10.0", "Editor update available: 0.9.0 -> 0.10.0"],
      [undefined, "0.2.0", "Editor update available: 0 -> 0.2.0"],
      ["0.2.0", "0.2.0", "Editor is up to date"],
      ["0.10.0", "0.9.0", "Editor is up to date"],
      ["1.0.0", "0.9.9", "Editor is up to date"],
    ])("compares a project at %s with a skill at %s", (version, installed, expected) => {
      write(project, { "package.json": JSON.stringify({ version }) });
      template({ "package.json": JSON.stringify({ version: installed }) });
      expect(checkVersion().trim()).toBe(expected);
    });

    it("offers this template to projects scaffolded before its version was ever raised", () => {
      write(project, { "package.json": JSON.stringify({ version: "0.1.0" }) });
      template({ "package.json": readFileSync(TEMPLATE_PACKAGE, "utf8") });
      expect(checkVersion()).toContain("Editor update available");
    });

    it("replaces the editor but keeps the deck, assets and project files, and backs everything up", () => {
      const kept = {
        "README.md": "my readme",
        ".gitignore": "my ignore",
        ".github/workflows/app.yml": "my workflow",
        "app-store-screenshots.json": "my deck",
        "notes/release.md": "my notes",
        "public/app-icon.png": "my icon",
        "public/fonts/imported/font.woff2": "my font",
        "public/frames/mac.png": "my frame",
        "public/screenshots/uploaded/01.png": "my capture",
      };
      const replaced = { "package.json": "old package", "src/app/page.tsx": "old page" };
      const unsaved = { ".git/HEAD": "ref", ".next/build": "build", "node_modules/next/index.js": "next" };
      write(project, { ...kept, ...replaced, ...unsaved });
      template({ "public/frames/mac.png": "template frame", "public/frames/tv.png": "new frame" });

      const { output, backup } = update();
      expect(output).toContain(`Backup: ${backup}`);
      expect(files(project)).toEqual({
        ...kept,
        ...unsaved,
        "package.json": "template package",
        "src/app/page.tsx": "template page",
        "public/frames/tv.png": "new frame",
      });
      expect(files(backup)).toEqual({ ...kept, ...replaced });
    });

    it("is up to date once package.json is merged, with the project's own dependencies kept", () => {
      write(project, { "package.json": JSON.stringify({ version: "0.1.0", dependencies: { next: "15", mine: "1" } }) });
      template({ "package.json": JSON.stringify({ version: "0.2.0", dependencies: { next: "16" } }) });
      const { backup } = update();
      runBlock(SKILL_FILE, "If `package.json` existed before the template copy", { BACKUP_DIR: backup });
      expect(JSON.parse(readFileSync(path.join(project, "package.json"), "utf8")).dependencies).toEqual({ next: "16", mine: "1" });
      expect(checkVersion()).toContain("up to date");
    });

    it("changes nothing when the backup fails", () => {
      const existing = { "app-store-screenshots.json": "my deck", "public/app-icon.png": "my icon", "src/app/page.tsx": "old page" };
      write(project, existing);
      // Copies the files but reports a failure, as cp does when it can't read one of them.
      const bin = path.join(root, "bin");
      mkdirSync(bin);
      writeFileSync(path.join(bin, "cp"), '#!/bin/sh\n/bin/cp "$@"\nexit 1\n', { mode: 0o755 });
      expect(update({ PATH: `${bin}:${process.env.PATH}` }).output).toContain("Nothing updated");
      expect(files(project)).toEqual(existing);
    });
  });

  describe.each([
    ["migration.md", (backup: string) => runBlock(MIGRATION_FILE, "Use a small JSON script like this", { BACKUP_DIR: backup })],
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
      const { backup } = runBlock(MIGRATION_FILE, "Recommended migration sequence:");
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
