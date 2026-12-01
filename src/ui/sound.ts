// Tiny synthesized sound kit, no audio files needed.
let ctx: AudioContext | null = null;
let muted = false;
try {
  muted = localStorage.getItem('uni-muted') === '1';
} catch {
  /* storage blocked */
}

export const isMuted = () => muted;
export function setMuted(m: boolean) {
  muted = m;
  try {
    localStorage.setItem('uni-muted', m ? '1' : '0');
  } catch {
    /* ignore */
  }
}

function ac(): AudioContext | null {
  if (muted) return null;
  try {
    if (!ctx) ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, dur: number, type: OscillatorType = 'sine', vol = 0.15, when = 0, slide?: number) {
  const a = ac();
  if (!a) return;
  const t = a.currentTime + when;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(dur: number, vol = 0.12, when = 0, hp = 1200) {
  const a = ac();
  if (!a) return;
  const t = a.currentTime + when;
  const buf = a.createBuffer(1, Math.floor(a.sampleRate * dur), a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const s = a.createBufferSource();
  s.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = 'highpass';
  f.frequency.value = hp;
  const g = a.createGain();
  g.gain.value = vol;
  s.connect(f).connect(g).connect(a.destination);
  s.start(t);
}

export const sfx = {
  click: () => tone(660, 0.05, 'triangle', 0.06),
  roll: () => {
    for (let i = 0; i < 6; i++) noise(0.05, 0.12, i * 0.06, 1800 + i * 200);
    tone(220, 0.08, 'square', 0.04, 0.38);
  },
  coin: (i = 0) => {
    tone(1320, 0.12, 'triangle', 0.08, i * 0.07);
    tone(1760, 0.18, 'triangle', 0.06, i * 0.07 + 0.05);
  },
  build: () => {
    tone(140, 0.18, 'sine', 0.25, 0, 70);
    noise(0.08, 0.08, 0, 400);
  },
  unicorn: () => {
    [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.22, 'triangle', 0.09, i * 0.08));
  },
  hack: () => {
    for (let i = 0; i < 8; i++) tone(80 + Math.random() * 900, 0.05, 'square', 0.05, i * 0.04);
    noise(0.3, 0.06, 0.05, 3000);
  },
  steal: () => tone(900, 0.2, 'sawtooth', 0.05, 0, 200),
  trade: () => {
    tone(587, 0.1, 'triangle', 0.08);
    tone(880, 0.14, 'triangle', 0.08, 0.09);
  },
  rd: () => {
    tone(392, 0.12, 'sine', 0.1);
    tone(784, 0.2, 'sine', 0.08, 0.1);
  },
  /** "Your quarter": a short, soft two-note chime (a fifth up, with a quiet octave shimmer). */
  turn: () => {
    tone(659, 0.32, 'sine', 0.07);
    tone(1318, 0.22, 'sine', 0.018);
    tone(988, 0.45, 'sine', 0.065, 0.13);
    tone(1976, 0.3, 'sine', 0.014, 0.13);
  },
  bad: () => tone(200, 0.2, 'sawtooth', 0.06, 0, 120),
  ipo: () => {
    const seq = [523, 659, 784, 1046, 784, 1046, 1318, 1568];
    seq.forEach((f, i) => tone(f, 0.3, 'triangle', 0.1, i * 0.11));
    seq.forEach((f, i) => tone(f / 2, 0.3, 'sine', 0.06, i * 0.11));
    for (let i = 0; i < 10; i++) noise(0.04, 0.05, 0.9 + i * 0.05, 4000);
  },
};
