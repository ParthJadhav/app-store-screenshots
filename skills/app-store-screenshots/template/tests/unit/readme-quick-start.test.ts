import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SKILL = fileURLToPath(new URL("../../../SKILL.md", import.meta.url));
const README = fileURLToPath(new URL("../../../../../README.md", import.meta.url));

const INSTALL = "```bash\nnpx skills add ParthJadhav/app-store-screenshots\n```";

/** The first text block under "## Usage", fences included. */
function usagePrompt(readme: string) {
  const section = readme.split(/^## Usage\s*$/m)[1]?.split(/^#{1,2} /m)[0];
  const block = section?.match(/^```text\n[\s\S]*?^```/m)?.[0];
  if (!block) throw new Error('README.md has no text block under "## Usage"');
  return block;
}

// Projects scaffolded from this template get this test too, but not the skill or its README.
describe.skipIf(!existsSync(SKILL) || !existsSync(README))("README quick start", () => {
  it("names the agents, the install command and a first prompt before anything else", () => {
    const readme = readFileSync(README, "utf8");
    const landmarks = {
      agents: readme.indexOf("Claude Code, Codex, Cursor and other coding agents"),
      install: readme.indexOf(INSTALL),
      prompt: readme.indexOf(usagePrompt(readme)),
      badges: readme.indexOf('<p align="center">'),
      picture: readme.indexOf("](example.png)"),
      firstSection: readme.search(/^## /m),
    };

    for (const [name, position] of Object.entries(landmarks)) {
      expect(position, `${name} is missing from README.md`).toBeGreaterThan(-1);
    }
    const order = Object.entries(landmarks).sort(([, a], [, b]) => a - b).map(([name]) => name);
    expect(order).toEqual(Object.keys(landmarks));
  });
});
