#!/usr/bin/env node
// Level creation and play counts from the offline archive (the SQLite file level-search.mjs --sqlite reads: every level
// published up to 2018-11-26). No network.
//
//   node tools/archive-stats.mjs happywheels.sqlite3 [--out DIR]
//
// Prints a table by year and writes DIR/monthly.csv (default: the current directory).
//
// Level ids are handed out one at a time when a level is first saved, and an id is never reused, so the ids of the
// levels in the archive have gaps: deleted levels and levels that were saved but never published. Counting the archive's
// rows by publish date counts only the survivors. "ids used" counts every level made: each block of 1,000 ids goes to
// the month of its levels' median publish date (a few levels are published long after they were saved, so the median
// is used, not the first or last date).
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const outIndex = args.indexOf('--out');
const outDir = outIndex >= 0 ? args[outIndex + 1] : '.';
if (!file) {
  console.error('usage: node tools/archive-stats.mjs happywheels.sqlite3 [--out DIR]');
  process.exit(1);
}

const BLOCK = 1000;
const db = new DatabaseSync(file, { readOnly: true });
const month = (dp) => dp.slice(0, 7);
const quantile = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : 0);

// One pass in id order: the rows of each 1,000-id block, and each level's plays by publish month.
const byMonth = new Map(); // month -> { published, plays: [], votes, idsUsed, survivorsOfThoseIds }
const entry = (m) => byMonth.get(m) ?? byMonth.set(m, { published: 0, plays: [], votes: 0, idsUsed: 0, survivorsOfThoseIds: 0 }).get(m);
let block = -1, blockDates = [], maxId = 0, levels = 0, totalPlays = 0;
// The last block is only used up to the archive's highest id; ids start at 1.
const closeBlock = (last = false) => {
  if (block < 0) return;
  blockDates.sort();
  const m = entry(month(blockDates[blockDates.length >> 1]));
  m.idsUsed += (last ? maxId + 1 - block * BLOCK : BLOCK) - (block === 0 ? 1 : 0);
  m.survivorsOfThoseIds += blockDates.length;
};
const emptyBlocks = [];
for (const r of db.prepare('SELECT id, dp, ps, vs FROM levels ORDER BY id').iterate()) {
  const id = Number(r.id), dp = String(r.dp), plays = Number(r.ps ?? 0);
  if (Math.floor(id / BLOCK) !== block) {
    closeBlock();
    for (let b = block + 1; b < Math.floor(id / BLOCK); b++) emptyBlocks.push(b);
    block = Math.floor(id / BLOCK);
    blockDates = [];
  }
  maxId = id;
  blockDates.push(dp);
  const m = entry(month(dp));
  m.published++;
  m.plays.push(plays);
  m.votes += Number(r.vs ?? 0);
  levels++;
  totalPlays += plays;
}
closeBlock(true);

const months = [...byMonth.keys()].sort();
const rows = months.map((key) => {
  const m = byMonth.get(key);
  const plays = m.plays.sort((a, b) => a - b);
  const total = plays.reduce((a, b) => a + b, 0);
  return { month: key, idsUsed: m.idsUsed, survivorsOfThoseIds: m.survivorsOfThoseIds, published: m.published, plays: total,
    meanPlays: m.published ? total / m.published : 0, p10: quantile(plays, 0.1), median: quantile(plays, 0.5), p90: quantile(plays, 0.9),
    p99: quantile(plays, 0.99), maxPlays: plays.at(-1) ?? 0, votes: m.votes };
});

fs.mkdirSync(outDir, { recursive: true });
const csv = path.join(outDir, 'monthly.csv');
const columns = ['month', 'idsUsed', 'survivorsOfThoseIds', 'published', 'plays', 'meanPlays', 'p10', 'median', 'p90', 'p99', 'maxPlays', 'votes'];
fs.writeFileSync(csv, columns.join(',') + '\n' + rows.map((r) => columns.map((c) => (c === 'meanPlays' ? r[c].toFixed(1) : r[c])).join(',')).join('\n') + '\n');

console.log(`${levels} levels, ids 1 to ${maxId}: ${(100 * levels / maxId).toFixed(1)}% of ids have a published level`);
console.log(`${totalPlays} plays; ${emptyBlocks.length} blocks of ${BLOCK} ids with no level at all${emptyBlocks.length ? ` (ids ${emptyBlocks[0] * BLOCK} to ${(emptyBlocks.at(-1) + 1) * BLOCK - 1})` : ''}`);
console.log('\nyear   ids used   survived   published (by date)   plays   plays per level');
const years = new Map();
for (const r of rows) {
  const y = years.get(r.month.slice(0, 4)) ?? years.set(r.month.slice(0, 4), { ids: 0, survived: 0, published: 0, plays: 0 }).get(r.month.slice(0, 4));
  y.ids += r.idsUsed; y.survived += r.survivorsOfThoseIds; y.published += r.published; y.plays += r.plays;
}
for (const [y, v] of years) {
  console.log(`${y} ${String(v.ids).padStart(10)} ${(v.ids ? `${Math.round(100 * v.survived / v.ids)}%` : '').padStart(10)} ${String(v.published).padStart(21)} ${(v.plays / 1e6).toFixed(0).padStart(6)}M ${String(Math.round(v.plays / v.published)).padStart(17)}`);
}
console.log(`\nby month: ${csv}`);
