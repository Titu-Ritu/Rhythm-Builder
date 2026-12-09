// TweenService + task.delay + os.clock, enough of them for the RhythmWork script.
export const clock = () => performance.now() / 1000; // os.clock()

export type Style = 'Linear' | 'Quad' | 'Back' | 'Bounce' | 'Elastic' | 'Sine';
export type Dir = 'In' | 'Out' | 'InOut';
export interface TweenInfo { time: number; style?: Style; dir?: Dir; delay?: number }
/** TweenInfo.new(time, style = Quad, dir = Out, repeat, reverses, delay) */
export const TI = (time: number, style: Style = 'Quad', dir: Dir = 'Out', delay = 0): TweenInfo => ({ time, style, dir, delay });

const outBounce = (t: number) => {
  const n = 7.5625, d = 2.75;
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
  if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
  return n * (t -= 2.625 / d) * t + 0.984375;
};
// "In" versions; Out and InOut are derived from them
const IN: Record<Style, (t: number) => number> = {
  Linear: (t) => t,
  Quad: (t) => t * t,
  Sine: (t) => 1 - Math.cos((t * Math.PI) / 2),
  Back: (t) => { const c = 1.70158; return (c + 1) * t * t * t - c * t * t; },
  Bounce: (t) => 1 - outBounce(1 - t),
  Elastic: (t) => (t === 0 || t === 1 ? t : -Math.pow(2, 10 * t - 10) * Math.sin(((t * 10 - 10.75) * 2 * Math.PI) / 3)),
};
function ease(style: Style, dir: Dir, t: number) {
  const f = IN[style];
  if (dir === 'In') return f(t);
  if (dir === 'Out') return 1 - f(1 - t);
  return t < 0.5 ? f(t * 2) / 2 : 1 - f((1 - t) * 2) / 2;
}

type Val = number | number[];
interface Active { obj: any; key: string; from: Val; to: Val; start: number; dur: number; style: Style; dir: Dir; dead: boolean }
const active: Active[] = [];
const owners = new WeakMap<object, Map<string, Active>>();

/** TweenService:Create(obj, info, goal):Play() — a new tween on the same property replaces the old one */
export function tween(obj: object, info: TweenInfo, goal: Record<string, Val>) {
  let map = owners.get(obj);
  if (!map) { map = new Map(); owners.set(obj, map); }
  const start = clock() + (info.delay ?? 0);
  for (const key of Object.keys(goal)) {
    const prev = map.get(key);
    if (prev) prev.dead = true;
    const a: Active = { obj, key, from: null as any, to: goal[key], start, dur: Math.max(info.time, 1e-6), style: info.style ?? 'Quad', dir: info.dir ?? 'Out', dead: false };
    map.set(key, a);
    active.push(a);
  }
}

export function updateTweens() {
  const now = clock();
  for (let i = active.length - 1; i >= 0; i--) {
    const a = active[i];
    if (a.dead || a.obj.destroyed) { active.splice(i, 1); continue; }
    if (now < a.start) continue;
    if (a.from === null) { const v = a.obj[a.key]; a.from = Array.isArray(v) ? [...v] : v; } // read when the tween starts (after its delay)
    const t = Math.min(1, (now - a.start) / a.dur);
    const k = t >= 1 ? 1 : ease(a.style, a.dir, t);
    if (Array.isArray(a.to)) {
      const f = a.from as number[], to = a.to;
      a.obj[a.key] = to.map((v, j) => f[j] + (v - f[j]) * k);
    } else {
      a.obj[a.key] = (a.from as number) + (a.to - (a.from as number)) * k;
    }
    if (t >= 1) {
      a.dead = true;
      active.splice(i, 1);
      const map = owners.get(a.obj);
      if (map?.get(a.key) === a) map.delete(a.key);
    }
  }
}

// task.delay
interface Timer { at: number; fn: () => void }
let timers: Timer[] = [];
export function delay(seconds: number, fn: () => void) { timers.push({ at: clock() + seconds, fn }); }
export function runTimers() {
  const now = clock();
  if (!timers.some((t) => t.at <= now)) return;
  const due = timers.filter((t) => t.at <= now).sort((a, b) => a.at - b.at);
  timers = timers.filter((t) => t.at > now);
  for (const t of due) { try { t.fn(); } catch (e) { console.error(e); } }
}
