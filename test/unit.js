'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { compose, ciEvents, STEP_SEC } = require('../song.js');
const { getCommits } = require('../github.js');

const day = (n) => new Date(Date.UTC(2026, 0, 1) + n * 86400000).toISOString().slice(0, 10);
const commits = (days, repo = 'me/a') => days.map((n) => ({ day: day(n), repo }));
const run = (n, result, extra) => ({ repo: 'me/a', flow: 1, branch: 'main', result, at: `${day(n)}T1${n % 10}:00:00Z`, ...extra });
const data = (over) => ({ commits: [], repos: [], runs: [], partialFrom: null, ciMissed: false, ...over });
const busy = Array.from({ length: 300 }, (_, i) => i).filter((i) => i % 7 < 5 && (i < 120 || i > 180));

test('a full year lasts about 90 seconds', () => {
  const s = compose(data({ commits: commits(busy) }));
  assert.ok(s.seconds > 80 && s.seconds < 100, `${s.seconds}s`);
});

test('the longest gap is silent', () => {
  const s = compose(data({ commits: commits(busy) }));
  const drop = s.marks.find((m) => m.kind === 'drop');
  const resume = s.spans.find((x) => x.day === day(182));
  assert.ok(drop && (resume.step - drop.step) * STEP_SEC >= 2);
  assert.ok(!s.notes.some((n) => n.step >= drop.step && n.step < resume.step));
});

test('a failure hangs until the same branch passes', () => {
  const events = ciEvents([
    run(1, 'failure'), run(2, 'failure'), run(3, 'success', { branch: 'other' }), run(4, 'success'), run(5, 'success'),
  ]);
  assert.deepStrictEqual(events.map((e) => e.kind), ['fail', 'pass']);
});

test('no CI data means no struggle', () => {
  const s = compose(data({ commits: commits(busy) }));
  assert.deepStrictEqual(s.tense, []);
  assert.ok(!s.marks.some((m) => m.kind === 'fail' || m.kind === 'pass'));
});

test('a failure that never passed is never resolved', () => {
  const s = compose(data({ commits: commits(busy), runs: [run(10, 'failure')] }));
  assert.ok(s.marks.some((m) => m.kind === 'fail'));
  assert.ok(!s.marks.some((m) => m.kind === 'pass'));
});

test('new repos bring new instruments, old ones do not', () => {
  const s = compose(data({
    commits: [...commits(busy), ...commits([200, 201], 'me/b')],
    repos: [{ name: 'a', full: 'me/a', created: day(-100) }, { name: 'b', full: 'me/b', created: day(199) }],
  }));
  assert.strictEqual(s.stats.repos, 1);
  assert.ok(s.notes.some((n) => n.voice === 1));
});

test('ten new repos get ten different instruments and one caption', () => {
  const repos = Array.from({ length: 10 }, (_, i) => ({ name: `r${i}`, full: `me/r${i}`, created: day(50) }));
  const s = compose(data({ commits: commits(busy), repos }));
  assert.strictEqual(s.stats.instruments, 10);
  assert.strictEqual(s.marks.filter((m) => m.kind === 'repo').length, 1);
});

test('thin and empty histories', () => {
  assert.strictEqual(compose(data({})), null);
  const one = compose(data({ commits: commits([3]) }));
  assert.ok(one.seconds > 15 && one.seconds < 30, `${one.seconds}s`);
});

test('reads past one page without losing or repeating commits', async () => {
  const all = Array.from({ length: 250 }, (_, i) => ({ sha: `s${i}`, commit: { author: { date: `${day(200 - Math.floor(i / 3))}T00:00:00Z` } }, repository: { full_name: 'me/a' } }));
  global.fetch = async (url) => {
    const end = decodeURIComponent(url).match(/\.\.(\d{4}-\d\d-\d\d)/)[1];
    const match = all.filter((c) => c.commit.author.date.slice(0, 10) <= end);
    return { ok: true, json: async () => ({ total_count: match.length, items: match.slice(0, 100) }) };
  };
  const out = await getCommits('me', day(0), day(365), () => {});
  assert.strictEqual(out.commits.length, 250);
  assert.strictEqual(out.partialFrom, null);
});
