'use strict';
const $ = (id) => document.getElementById(id);
const canvas = $('stage');
const g = canvas.getContext('2d');
const { compose, STEP_SEC } = window.Song;

let score = null;
let user = '';
let clock = null;     // seconds into the song while playing

const show = (id) => { for (const s of ['start', 'ready', 'playing', 'end']) $(s).hidden = s !== id; };
const niceDay = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function summary(s) {
  const lines = [`${plural(s.commits, 'public commit')} on ${plural(s.days, 'day')} since ${niceDay(s.since)}.`];
  if (s.partial) lines.push('You commit too much to read it all for free, so this is the most recent part.');
  if (s.repos === 1) lines.push('1 new repo, with its own instrument.');
  else if (s.repos > s.instruments) lines.push(`${s.repos} new repos, sharing ${s.instruments} instruments.`);
  else if (s.repos) lines.push(`${s.repos} new repos, each with its own instrument.`);
  if (s.fails) lines.push(`${plural(s.fails, 'CI failure')}, ${s.passes} passed later.`);
  else if (s.ciMissed) lines.push('CI data could not be read, so this is commits only.');
  else if (!s.hasCi) lines.push('No CI runs found, so this is commits only.');
  else lines.push('No CI failures in the last 90 days.');
  return lines;
}

function fill(el, lines) {
  el.replaceChildren(...lines.map((t) => Object.assign(document.createElement('p'), { textContent: t })));
}

async function make(name) {
  user = name.trim().replace(/^@/, '').replace(/^https?:\/\/github\.com\//, '').replace(/\/.*$/, '');
  if (!/^[a-z\d](?:[a-z\d-]{0,38})$/i.test(user)) {
    $('status').textContent = 'That is not a GitHub username. Use letters, numbers and hyphens.';
    return;
  }
  $('name').value = user;
  $('go').disabled = true;
  try {
    const data = await fetchYear(user, (t) => { $('status').textContent = t; });
    score = compose(data);
    if (!score) {
      $('status').textContent = `No public commits by ${user} in the last year, so there is nothing to play.`;
      return;
    }
    $('status').textContent = '';
    history.replaceState(null, '', `?u=${encodeURIComponent(user)}`);
    $('who').textContent = `${user}’s year`;
    fill($('facts'), summary(score.stats));
    show('ready');
  } catch (e) {
    $('status').textContent = e.kind === 'limit'
      ? `GitHub’s free limit is used up for your connection. Try again after ${new Date(e.reset).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`
      : e.message;
    if (!e.kind) console.error(e);
  } finally {
    $('go').disabled = false;
  }
}

function play() {
  clock = window.Audio2.play(score);
  show('playing');
  $('date').textContent = '';
  $('event').textContent = '';
}

function back(id) {
  window.Audio2.stop();
  clock = null;
  show(id);
}

$('form').addEventListener('submit', (e) => { e.preventDefault(); make($('name').value); });
$('play').addEventListener('click', play);
$('again').addEventListener('click', play);
$('stop').addEventListener('click', () => back('ready'));
for (const id of ['other', 'other2']) $(id).addEventListener('click', () => back('start'));
$('share').addEventListener('click', async () => {
  const url = location.href;
  try {
    if (navigator.share) await navigator.share({ title: `${user}’s year, as a song`, url });
    else { await navigator.clipboard.writeText(url); $('share').textContent = 'Link copied'; }
  } catch { /* share sheet closed */ }
});

// ---------- drawing ----------
let W = 0, H = 0;
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

const hue = (voice) => (245 + voice * 47) % 360;

function draw() {
  requestAnimationFrame(draw);
  g.clearRect(0, 0, W, H);
  if (!clock) return;
  g.globalAlpha = $('end').hidden ? 1 : 0.15;
  const t = clock();
  const step = t / STEP_SEC;
  const x = (s) => 16 + (s / score.endStep) * (W - 32);
  const y = (d) => H * 0.78 - (d / 14) * H * 0.55;

  for (const [a, b] of score.tense) {
    if (a > step) continue;
    g.fillStyle = 'rgba(255,90,90,0.14)';
    g.fillRect(x(a), H * 0.18, x(Math.min(b, step)) - x(a), H * 0.65);
  }
  for (const n of score.notes) {
    if (n.step > step) continue;
    const age = step - n.step;
    g.fillStyle = `hsl(${hue(n.voice)},80%,${age < 2 ? 90 : 62}%)`;
    g.beginPath();
    g.arc(x(n.step), y(n.degree), age < 2 ? 7 : 2.5, 0, Math.PI * 2);
    g.fill();
  }
  let text = '', day = '';
  for (const m of score.marks) if (m.step <= step && step - m.step < 16) text = m.text;
  for (const s of score.spans) if (s.step <= step) day = s.day;
  const done = step >= score.endStep;
  $('event').textContent = done ? '' : text;
  $('date').textContent = done || step >= score.finaleStart ? '' : niceDay(day);

  if (done && $('end').hidden) {
    fill($('recap'), summary(score.stats));
    show('end');
  }
}
requestAnimationFrame(draw);

const linked = new URLSearchParams(location.search).get('u');
if (linked) make(linked);
