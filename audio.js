'use strict';
// Half a Song's engine: C major pentatonic synth with echo and a generated reverb.
(() => {
const { STEP_SEC, VOICES } = window.Song;
const PENTA = [0, 2, 4, 7, 9];
const CHORDS = [[48, 55, 62, 64], [45, 52, 55, 60], [50, 57, 60, 64], [43, 50, 57, 62]];
const SUSPENDED = [43, 50, 53, 60];   // G7sus4: wants to land on C
const HOME = [48, 55, 64, 72];

const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);
const degreeMidi = (d) => 48 + 12 * Math.floor(d / 5) + PENTA[d % 5];

let ctx, master, dry, echoSend, verbSend, timer;

function init() {
  if (ctx) return;
  // Lets iPhones play even with the silent switch on (iOS 16.4+).
  if (navigator.audioSession) navigator.audioSession.type = 'playback';
  ctx = new (window.AudioContext || window.webkitAudioContext)();
}

// A fresh chain for every play, so nothing left over can sound.
function chain() {
  const comp = ctx.createDynamicsCompressor();
  comp.connect(ctx.destination);
  master = ctx.createGain();
  master.gain.value = 0.9;
  master.connect(comp);
  dry = ctx.createGain();
  dry.connect(master);

  echoSend = ctx.createGain();
  echoSend.gain.value = 0.25;
  const delay = ctx.createDelay(2);
  delay.delayTime.value = STEP_SEC * 3;
  const feedback = ctx.createGain();
  feedback.gain.value = 0.3;
  echoSend.connect(delay);
  delay.connect(feedback).connect(delay);
  delay.connect(master);

  verbSend = ctx.createGain();
  verbSend.gain.value = 0.3;
  const verb = ctx.createConvolver();
  const len = Math.floor(ctx.sampleRate * 2.4);
  const impulse = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  }
  verb.buffer = impulse;
  verbSend.connect(verb).connect(master);
}

function tone(note, when, dur, { type = 'triangle', gain = 0.2, attack = 0.01, echo = true } = {}) {
  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  osc.type = type;
  osc.frequency.value = midi(note);
  env.gain.setValueAtTime(0, when);
  env.gain.linearRampToValueAtTime(gain, when + attack);
  env.gain.exponentialRampToValueAtTime(0.0001, when + dur);
  osc.connect(env);
  env.connect(dry);
  env.connect(verbSend);
  if (echo) env.connect(echoSend);
  osc.start(when);
  osc.stop(when + dur + 0.05);
}

const chord = (notes, when, dur, opts) => notes.forEach((n) => tone(n, when, dur, { type: 'sine', gain: 0.05, echo: false, ...opts }));

// Quiet at first, fuller as the history goes on, everything in the finale.
function levelAt(score, step) {
  if (step >= score.finaleStart) return 4;
  const p = step / score.bodyEnd;
  return p < 0.2 ? 0 : p < 0.45 ? 1 : p < 0.72 ? 2 : 3;
}

function scheduleStep(score, byStep, step, when) {
  const level = levelAt(score, step);
  const sounding = byStep.get(step) || [];
  const marks = score.marks.filter((m) => m.step === step);
  const tense = score.tense.some(([a, b]) => step >= a && step < b);

  for (const m of marks) {
    if (m.kind === 'fail') chord(SUSPENDED, when, 3.5, { type: 'sawtooth', gain: 0.04, attack: 0.05 });
    if (m.kind === 'pass') chord(HOME, when, 3, { type: 'triangle', gain: 0.09 });
  }
  for (const n of sounding) {
    const v = VOICES[n.voice];
    const note = degreeMidi(n.degree) + (v.octave || 0);
    tone(note, when, v.dur, { type: v.type, gain: v.gain * (level === 0 ? 0.55 : 1), attack: v.attack });
    if (level >= 4) tone(degreeMidi(Math.max(0, n.degree - 3)), when, 0.6, { type: 'sine', gain: 0.08 });
  }
  // Backing only plays where there are notes, so a gap stays silent.
  if (!sounding.length) return;
  const bar = step >= score.finaleStart ? step - score.finaleStart : step;
  const prog = CHORDS[Math.floor(bar / 16) % CHORDS.length];
  if (level >= 1 && bar % 8 === 0 && !tense) chord(prog, when, STEP_SEC * 9, { attack: 0.4, gain: 0.03 + level * 0.008 });
  if (level >= 2 && bar % 8 === 0) tone((tense ? SUSPENDED[0] : prog[0]) - 12, when, STEP_SEC * 6, { type: 'sine', gain: 0.2, attack: 0.03, echo: false });
  if (level >= 3 && bar % 4 === 0) tone(31, when, 0.18, { type: 'sine', gain: 0.35, echo: false });
  if (level >= 4 && bar % 4 === 2) tone(prog[(bar >> 2) % 4] + 24, when, 0.5, { type: 'sine', gain: 0.05 });
}

function play(score) {
  init();
  stop();
  ctx.resume();
  chain();
  const byStep = new Map();
  for (const n of score.notes) {
    if (!byStep.has(n.step)) byStep.set(n.step, []);
    byStep.get(n.step).push(n);
  }
  const start = ctx.currentTime + 0.1;
  let step = 0;
  const tick = () => {
    while (step <= score.endStep && start + step * STEP_SEC < ctx.currentTime + 0.3) {
      if (step === score.endStep) chord([36, ...HOME, 76], start + step * STEP_SEC, 5.5, { type: 'triangle', gain: 0.1, attack: 0.03 });
      else scheduleStep(score, byStep, step, start + step * STEP_SEC);
      step++;
    }
  };
  tick();
  timer = setInterval(tick, 25);
  return () => Math.max(0, ctx.currentTime - start);
}

function stop() {
  clearInterval(timer);
  if (!master) return;
  const old = master;
  old.gain.setValueAtTime(old.gain.value, ctx.currentTime);
  old.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.15);
  setTimeout(() => old.disconnect(), 250);
  master = null;
}

document.addEventListener('visibilitychange', () => {
  if (!ctx) return;
  if (document.hidden) ctx.suspend();
  else ctx.resume();
});

window.Audio2 = { play, stop, init };
})();
