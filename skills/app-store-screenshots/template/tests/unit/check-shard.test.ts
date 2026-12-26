import { expect, it } from "vitest";
import checkShard from "../harness/check-shard.cjs";

it("runs every check by default", () => {
  const selected = checkShard(undefined);
  expect([selected(), selected(), selected()]).toEqual([true, true, true]);
});

it.each([1, 4, 5])("assigns each check to exactly one of %i shards in rotation", (total) => {
  const shards = Array.from({ length: total }, (_, i) => checkShard(`${i + 1}/${total}`));
  for (let i = 0; i < 71; i++) {
    expect(shards.map((selected) => selected())).toEqual(shards.map((_, j) => j === i % total));
  }
});

it.each(["", "1", "0/4", "5/4", "1/0", "1/2.5"])("rejects an invalid shard %j", (shard) => {
  expect(() => checkShard(shard)).toThrow("Invalid BUG_BASH_SHARD");
});
