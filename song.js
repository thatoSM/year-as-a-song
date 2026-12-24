'use strict';
// Turns a year of GitHub data into a score. No sound or screen code here.
(() => {
const STEP_SEC = 0.25;
const BODY_STEPS = 288;      // 72 seconds of history
const FINALE_STEPS = 48;     // 12 seconds with everything playing
const TAIL_SEC = 6;          // "You kept going."
const MAX_DAY_STEPS = 12;    // a very thin history makes a shorter song, not a padded one
const MAX_GAP_STEPS = 24;    // no silence longer than 6 seconds
const DROP_DAYS = 7;         // the longest gap counts as the dropout from this length
const TENSION_STEPS = 16;

const VOICES = [
  { name: 'keys', type: 'triangle', dur: 0.9, gain: 0.2 },
  { name: 'bell', type: 'sine', dur: 1.6, gain: 0.17, octave: 12 },
  { name: 'pluck', type: 'square', dur: 0.25, gain: 0.07 },
  { name: 'strings', type: 'sawtooth', dur: 1.2, gain: 0.06, attack: 0.15 },
  { name: 'flute', type: 'sine', dur: 0.7, gain: 0.2, attack: 0.08, octave: 12 },
  { name: 'marimba', type: 'sine', dur: 0.35, gain: 0.26 },
  { name: 'organ', type: 'square', dur: 0.6, gain: 0.05, attack: 0.05, octave: -12 },
  { name: 'glass', type: 'triangle', dur: 1.4, gain: 0.09, octave: 24 },
  { name: 'harp', type: 'triangle', dur: 0.45, gain: 0.18, octave: 12 },
  { name: 'vibes', type: 'sine', dur: 1.1, gain: 0.18, attack: 0.04 },
  { name: 'reed', type: 'sawtooth', dur: 0.4, gain: 0.07, attack: 0.04, octave: -12 },
  { name: 'chime', type: 'sine', dur: 0.9, gain: 0.08, octave: 24 },
];
const FAILED = new Set(['failure', 'timed_out', 'startup_failure']);

const dayNum = (day) => Math.round(Date.parse(`${day}T00:00:00Z`) / 86400000);
const dayStr = (n) => new Date(n * 86400000).toISOString().slice(0, 10);

// A failure opens a chord; the next pass of the same workflow on the same branch closes it.
function ciEvents(runs) {
  const open = new Set();
  const events = [];
  for (const r of [...runs].sort((a, b) => a.at.localeCompare(b.at))) {
    const key = `${r.repo} ${r.flow} ${r.branch}`;
    const day = dayNum(r.at.slice(0, 10));
    if (FAILED.has(r.result) && !open.has(key)) {
      open.add(key);
      events.push({ day, kind: 'fail', key, repo: r.repo });
    } else if (r.result === 'success' && open.delete(key)) {
      events.push({ day, kind: 'pass', key, repo: r.repo });
    }
  }
  return events;
}

function compose(data) {
  const perDay = new Map();      // day -> {repo: commits}
  for (const c of data.commits) {
    const d = dayNum(c.day);
    if (!perDay.has(d)) perDay.set(d, {});
    perDay.get(d)[c.repo] = (perDay.get(d)[c.repo] || 0) + 1;
  }
  if (!perDay.size) return null;

  const first = Math.min(...perDay.keys());
  const last = Math.max(...perDay.keys());
  const ci = ciEvents(data.runs).filter((e) => e.day >= first && e.day <= last);
  const active = [...new Set([...perDay.keys(), ...ci.map((e) => e.day)])].sort((a, b) => a - b);

  let longest = { days: 0 };
  for (let i = 1; i < active.length; i++) {
    const days = active[i] - active[i - 1] - 1;
    if (days > longest.days) longest = { days, before: active[i] };
  }
  const drop = longest.days >= DROP_DAYS ? longest : null;

  // Silences are sized first, then the active days share what is left.
  const perCalendarDay = Math.min(BODY_STEPS / (last - first + 1), MAX_DAY_STEPS);
  const gapSteps = active.map((d, i) => {
    if (!i) return 0;
    const days = d - active[i - 1] - 1;
    let steps = Math.min(days * perCalendarDay, MAX_GAP_STEPS);
    if (drop && d === drop.before) steps = Math.max(steps, 10);
    return steps;
  });
  const silent = gapSteps.reduce((a, b) => a + b, 0);
  const squeeze = Math.min(1, (BODY_STEPS * 0.5) / (silent || 1));
  const daySteps = Math.min((BODY_STEPS - silent * squeeze) / active.length, MAX_DAY_STEPS);

  const born = data.repos
    .filter((r) => dayNum(r.created) >= first && dayNum(r.created) <= last)
    .sort((a, b) => a.created.localeCompare(b.created));
  const voiceOf = new Map();
  born.forEach((r, i) => voiceOf.set(r.full, 1 + (i % (VOICES.length - 1))));

  const notes = [];
  const marks = [];             // captions and chords, in step order
  const spans = [];             // which step each active day starts on
  let pos = 0;
  let nextBorn = 0;
  let used = -1;
  active.forEach((d, i) => {
    const gap = gapSteps[i] * squeeze;
    if (drop && d === drop.before) marks.push({ step: Math.round(pos), kind: 'drop', text: `${drop.days} quiet days` });
    pos += gap;
    const start = Math.max(Math.round(pos), used + 1);
    const end = Math.max(Math.round(pos + daySteps), start + 1);
    pos += daySteps;
    spans.push({ day: dayStr(d), step: start });
    const joining = [];
    while (nextBorn < born.length && dayNum(born[nextBorn].created) <= d) joining.push(born[nextBorn++]);
    if (joining.length) {
      const one = joining.length === 1 && `New repo ${joining[0].name}: ${VOICES[voiceOf.get(joining[0].full)].name} joins`;
      marks.push({ step: start, kind: 'repo', text: one || `${joining.length} new repos: ${joining.map((r) => r.name).join(', ')}` });
    }
    const repos = perDay.get(d);
    if (!repos) return;          // a CI-only day: the chord speaks for it
    const top = Object.entries(repos).sort((a, b) => b[1] - a[1]);
    const total = top.reduce((a, [, n]) => a + n, 0);
    const height = Math.min(Math.floor(Math.log2(total)), 4) * 2;
    for (let s = start; s < end && s < BODY_STEPS; s++) {
      const degree = height + [0, 2, 1, 4, 2, 3][s % 6];
      const repo = top[(s - start) % top.length][0];
      notes.push({ step: s, degree, voice: voiceOf.get(repo) || 0, day: dayStr(d), count: total });
      used = s;
    }
  });
  const bodyEnd = used + 1;

  const stepOfDay = new Map(spans.map((s) => [dayNum(s.day), s.step]));
  const openAt = new Map();
  let free = 0;
  for (const e of ci) {
    const repo = e.repo.split('/')[1];
    let step = Math.max(stepOfDay.get(e.day), free);
    if (e.kind === 'fail') {
      openAt.set(e.key, step);
      marks.push({ step, kind: 'fail', text: `CI failed in ${repo}` });
    } else {
      step = Math.max(step, openAt.get(e.key) + 4);
      openAt.delete(e.key);
      marks.push({ step, kind: 'pass', text: `CI passing again in ${repo}` });
    }
    free = step + 1;
  }
  marks.sort((a, b) => a.step - b.step);

  // Which steps sit under a suspended chord: until the pass, at most four seconds.
  const tense = [];
  marks.forEach((m, i) => {
    if (m.kind !== 'fail') return;
    const pass = marks.slice(i + 1).find((n) => n.kind === 'pass');
    tense.push([m.step, Math.min(pass ? pass.step : Infinity, m.step + TENSION_STEPS)]);
  });

  const finaleStart = Math.max(bodyEnd, ...marks.map((m) => m.step + 4)) + 2;
  const voices = [0, ...new Set(born.map((r) => voiceOf.get(r.full)))];
  for (let k = 0; k < FINALE_STEPS; k++) {
    const voice = voices[k % voices.length];
    const degree = 4 + [0, 2, 3, 5, 4, 6, 7, 9][k % 8] + (k >= 32 ? 1 : 0);
    notes.push({ step: finaleStart + k, degree: Math.min(degree, 14), voice });
  }
  const endStep = finaleStart + FINALE_STEPS;
  marks.push({ step: finaleStart, kind: 'finale', text: voices.length > 1 ? `${voices.length} instruments together` : 'All together' });

  const fails = ci.filter((e) => e.kind === 'fail').length;
  return {
    notes, marks, tense, spans, bodyEnd, finaleStart, endStep,
    seconds: endStep * STEP_SEC + TAIL_SEC,
    stats: {
      commits: data.commits.length,
      days: perDay.size,
      repos: born.length,
      instruments: voices.length - 1,
      fails,
      passes: ci.filter((e) => e.kind === 'pass').length,
      longestGap: longest.days,
      since: data.partialFrom || dayStr(first),
      partial: Boolean(data.partialFrom),
      hasCi: data.runs.length > 0,
      ciMissed: data.ciMissed,
    },
  };
}

const api = { compose, ciEvents, VOICES, STEP_SEC };
if (typeof module !== 'undefined') module.exports = api;
else window.Song = api;
})();
