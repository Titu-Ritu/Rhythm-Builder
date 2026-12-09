// SoundService.RhythmWorkSounds: the same 25 sounds (public/sounds/*.wav) with each one's
// default Volume from Studio. play(name, speed, vol, stopAfter) works like the Luau play():
// PlaybackSpeed re-pitches the sample, stopAfter cuts it off.
export const BANK_VOLUME: Record<string, number> = {
  Whoosh: 0.7, Spray: 0.8, Clang: 0.7, Snare: 0.3, Bass: 0.55, Clap: 0.55, Beep: 0.55, Thud: 0.6, TaDa: 0.6,
  Piano: 0.2, HatO: 0.18, HatC: 0.22, Ding: 0.55, Crash: 0.3, Boing: 0.5, Kick: 0.85, BrickSet: 0.6, Guiro: 0.3,
  SawBuzz: 0.5, CongaMute: 0.45, CongaOpen: 0.4, Keys: 0.3, CongaLow: 0.5, Cowbell: 0.25, Ratchet: 0.35,
};

const ctx = new AudioContext({ latencyHint: 'interactive' });
const master = ctx.createGain();
master.gain.value = 0.9;
const comp = ctx.createDynamicsCompressor(); // keeps big chords + drums from clipping
comp.threshold.value = -10; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.15;
master.connect(comp).connect(ctx.destination);

const buffers: Record<string, AudioBuffer> = {};
export async function loadSounds() {
  const base = import.meta.env.BASE_URL;
  await Promise.all(Object.keys(BANK_VOLUME).map(async (name) => {
    const r = await fetch(`${base}sounds/${name}.wav`);
    buffers[name] = await ctx.decodeAudioData(await r.arrayBuffer());
  }));
}
/** browsers only start audio after a click/key press */
export function unlockAudio() { if (ctx.state !== 'running') void ctx.resume(); }

export function play(name: string, speed = 1, vol?: number, stopAfter?: number) {
  const buf = buffers[name];
  if (!buf || ctx.state !== 'running') return;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = speed;
  const g = ctx.createGain();
  const v = vol ?? BANK_VOLUME[name];
  const t = ctx.currentTime;
  g.gain.setValueAtTime(v, t);
  src.connect(g).connect(master);
  src.start(t);
  if (stopAfter !== undefined) {
    g.gain.setValueAtTime(v, t + stopAfter);
    g.gain.linearRampToValueAtTime(0, t + stopAfter + 0.015); // Sound:Stop(), without a click
    src.stop(t + stopAfter + 0.02);
  }
}
