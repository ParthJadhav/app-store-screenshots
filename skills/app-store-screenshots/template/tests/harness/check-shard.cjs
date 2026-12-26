// Each harness registers checks in the same order on every runner. Count before
// applying any name filter so a filtered rerun keeps the original assignment.
module.exports = function checkShard(shard) {
  if (shard === undefined) return () => true;
  const match = /^(\d+)\/(\d+)$/.exec(shard);
  if (!match) throw new Error(`Invalid BUG_BASH_SHARD: ${shard}`);
  const index = Number(match[1]);
  const total = Number(match[2]);
  if (index < 1 || index > total || !Number.isSafeInteger(total)) {
    throw new Error(`Invalid BUG_BASH_SHARD: ${shard}`);
  }
  let next = 0;
  return () => next++ % total === index - 1;
};
