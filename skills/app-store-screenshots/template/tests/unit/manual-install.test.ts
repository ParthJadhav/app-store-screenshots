import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const SKILL = fileURLToPath(new URL("../../../SKILL.md", import.meta.url));
const README = fileURLToPath(new URL("../../../../../README.md", import.meta.url));

// Stands in for `git clone <url> <dir>`: lays out the repository without the network.
const GIT_STUB = `#!/usr/bin/env bash
set -e
[ "$1" = clone ] && [ "$#" -eq 3 ] || { echo "unexpected: git $*" >&2; exit 1; }
mkdir -p "$3/skills/app-store-screenshots"
cp "$SKILL_SOURCE" "$3/skills/app-store-screenshots/SKILL.md"
`;

/** The first bash block under "### Manual install". */
function manualInstallCommands() {
  const section = readFileSync(README, "utf8").split(/^### Manual install\s*$/m)[1]?.split(/^#{1,3} /m)[0];
  const block = section?.match(/^```bash\n([\s\S]*?)^```/m)?.[1];
  if (!block) throw new Error('README.md has no bash block under "### Manual install"');
  return block;
}

let root = "";
afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = "";
});

// Projects scaffolded from this template get this test too, but not the skill or its README.
describe.skipIf(!existsSync(SKILL) || !existsSync(README))("README manual install", () => {
  it("puts SKILL.md where Claude Code looks for it", () => {
    root = mkdtempSync(join(tmpdir(), "manual-install-"));
    const home = join(root, "home");
    const bin = join(root, "bin");
    mkdirSync(home);
    mkdirSync(bin);
    writeFileSync(join(bin, "git"), GIT_STUB, { mode: 0o755 });

    const run = spawnSync("bash", ["-e", "-c", manualInstallCommands()], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH}`, SKILL_SOURCE: SKILL },
    });
    expect(run.status, run.stderr).toBe(0);

    const installed = join(home, ".claude/skills/app-store-screenshots/SKILL.md");
    expect(existsSync(installed), `${installed} is missing`).toBe(true);
    expect(readFileSync(installed, "utf8")).toBe(readFileSync(SKILL, "utf8"));
  });
});
