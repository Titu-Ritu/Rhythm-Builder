// RHYTHM WORK: a line-by-line port of StarterPlayerScripts.RhythmWork (the Roblox LocalScript).
// Same tuning, chart, songs, judging and anti-spam. Only the engine calls changed:
//   TweenService -> tween(), task.delay -> delay(), os.clock -> clock(), Sound -> play().
//   Part 1 NAIL IT        : ding -> a nail rides in, hammer it 2 beats later (ding-ding = two nails)
//   Part 2 PAINT PUNCH    : boing -> small can lands 1 beat later; low boing -> big bucket bounces, lands 2 beats later
//   Part 3 MEASURE UP     : a flag drops -> press & hold to pull the tape, let go right on the flag
//   Part 4 BRICK BY BRICK : your buddy tosses a brick -> set it 1.5 beats later (heavy block: 3 beats)
//   Part 5 SAW IT         : red chalk marks slide toward the saw -> cut on each mark (read the spacing!)
//   Part 6 RAISE THE ROOF : your buddy hammers ON the beat -> you hammer right after, on the "and"
import { gui, S, type Gui, type Modifier, type RGB, type UD } from '../ui/gui';
import { tween, TI, delay, clock } from '../engine/tween';
import { play as rawPlay, BANK_VOLUME, unlockAudio } from '../engine/audio';

const rand = (m?: number, n?: number) => (m === undefined ? Math.random() : Math.floor(Math.random() * (n! - m + 1)) + m); // math.random
const clamp = (x: number, a: number, b: number) => Math.min(Math.max(x, a), b);
const lerpC = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const params = new URLSearchParams(location.search);

// ------------------------------------------------------------------ tuning
let BPM = 96;
let BEAT = 60 / BPM; // length of the CURRENT beat in seconds (changes if the song slows down for the roof)
// tempo map: the song plays at SONG_BEAT, then from beat SLOW_FROM on at ROOF_BEAT (Hard slows down for the roof)
let SONG_BEAT = BEAT, ROOF_BEAT = BEAT, SLOW_FROM = Infinity;
const beatToTime = (b: number) => (b <= SLOW_FROM ? b * SONG_BEAT : SLOW_FROM * SONG_BEAT + (b - SLOW_FROM) * ROOF_BEAT);
const timeToBeat = (t: number) => { const edge = SLOW_FROM * SONG_BEAT; return t <= edge ? t / SONG_BEAT : SLOW_FROM + (t - edge) / ROOF_BEAT; };
const PERFECT_WIN = 0.065, OK_WIN = 0.135; // seconds
const EARLY_WIN = 0.3; // a press this far before a beat (outside OK_WIN) counts as an EARLY miss
const WHIFF_LOCKOUT = 0.25; // seconds your tool "stumbles" after a whiff (presses ignored)
const WHIFF_COST = 0.5; // points lost per whiff
let END_BEAT = 206;
// DIFFICULTY: changes the pace (BPM) and the length of every part (beats per part). Easy is the original game exactly.
type ModeName = 'Easy' | 'Medium' | 'Hard';
const MODES: Record<ModeName, { bpm: number; partLen: number; hint: string; roofBpm?: number }> = {
  Easy: { bpm: 96, partLen: 32, hint: 'The original shift' },
  Medium: { bpm: 108, partLen: 48, hint: 'Faster song · longer parts with new patterns' },
  Hard: { bpm: 140, roofBpm: 108, partLen: 64, hint: 'Way faster · double-length parts with new patterns' }, // roofBpm: Raise the Roof slows down
};
const MODE_ORDER: ModeName[] = ['Easy', 'Medium', 'Hard'];
let PART_LEN = 32;
// i = 0..5 is nail..roof, partStart(6) = the finale. Parts 1-5 are PART_LEN long; the roof is always 32.
const partStart = (i: number) => 8 + PART_LEN * Math.min(i, 5) + 32 * Math.max(i - 5, 0);
const TAPE_PRESS_OK = 0.18;
const TAPE_HOLD_OK = 0.22, TAPE_HOLD_PERFECT = 0.04; // perfect = tip within ~0.04s of the flag

type Part = 'nail' | 'paint' | 'tape' | 'brick' | 'saw' | 'roof';
const SCENE_NAMES: Part[] = ['nail', 'paint', 'tape', 'brick', 'saw', 'roof'];
let SCENE_TIMELINE: [number, Part][] = []; // rebuilt for the chosen difficulty
const BANNER_TEXT = [ // one per part, then the finale
  ['PART 1 · NAIL IT', '🔔 Ding = hammer the nail 2 beats later'],
  ['PART 2 · PAINT PUNCH', 'Small can: punch 1 beat after the boing · Big bucket: 2 beats (it bounces)'],
  ['PART 3 · MEASURE UP', 'Flag drops: press & HOLD to pull the tape, let go right on the flag'],
  ['PART 4 · BRICK BY BRICK', 'Hup! = the brick lands 1½ beats later · Heavy block: 3 beats'],
  ['PART 5 · SAW IT', 'Cut when each red mark reaches the saw'],
  ['PART 6 · RAISE THE ROOF', 'Hammer when the gold ring closes on your spot (right after your buddy)'],
  ['HOUSE COMPLETE!', 'Nailed, painted, measured, bricked, sawed and roofed!'],
];
// The CHART is written for 32-beat parts (part i starts at beat 8 + 32*i).
// N/D = nail single/double, s/b = small can / big bucket, T = tape measure [beat, holdLengthInBeats]
type Ev = [string, number, number?];
const CHART: Ev[] = [
  ['N', 8], ['N', 12], ['N', 16], ['N', 18], ['N', 20], ['D', 22], ['N', 26],
  ['D', 28], ['N', 31], ['D', 34], ['N', 36],
  ['s', 42], ['s', 44], ['s', 46], ['s', 47], ['b', 48], ['b', 52], ['s', 54], ['s', 55],
  ['b', 56], ['s', 58.5], ['s', 60], ['b', 62], ['s', 64], ['s', 65], ['s', 66], ['b', 68],
  ['T', 74, 1], ['T', 78, 2], ['T', 83, 1], ['T', 87, 0.5], ['T', 90, 2], ['T', 95, 1], ['T', 98, 3],
  // K = brick (lands +1.5), H = heavy block (lands +3)
  ['K', 106], ['K', 108], ['K', 110], ['H', 112], ['K', 116], ['K', 117], ['K', 120],
  ['K', 122], ['H', 124], ['K', 128], ['K', 129], ['K', 130], ['K', 132],
  // C = saw cut mark (the beat it reaches the saw)
  ['C', 140], ['C', 142], ['C', 144], ['C', 145], ['C', 146], ['C', 148], ['C', 148.5], ['C', 150],
  ['C', 150.5], ['C', 152], ['C', 154], ['C', 155], ['C', 155.5], ['C', 156], ['C', 158], ['C', 159],
  ['C', 160], ['C', 160.5], ['C', 161.5], ['C', 162], ['C', 163], ['C', 164],
  // R = buddy hammers on beat b, you hammer at b + 0.5
  ['R', 170], ['R', 171], ['R', 172], ['R', 173], ['R', 174], ['R', 176], ['R', 177], ['R', 178],
  ['R', 180], ['R', 181], ['R', 182], ['R', 183], ['R', 184], ['R', 186], ['R', 187], ['R', 188],
  ['R', 189], ['R', 190], ['R', 191], ['R', 192], ['R', 194], ['R', 195], ['R', 196],
];
// EXTRA: new, harder patterns that come AFTER a part's normal pattern on Medium/Hard.
// Beats are counted from the end of the normal pattern (0 = the first beat after it).
const EXTRA: Record<number, Ev[]> = {
  0: [ // nails: off-beat singles and quick doubles
    ['N', 0], ['D', 2], ['N', 4.5], ['D', 6], ['N', 8], ['N', 9], ['D', 10], ['N', 12.5],
    ['D', 16], ['N', 18.5], ['D', 20], ['N', 22], ['N', 23], ['D', 24], ['N', 26.5], ['D', 28],
  ],
  1: [ // paint: one can at a time (the next only drops once the last one is punched), off-beat timing
    ['s', 0], ['s', 1], ['b', 2], ['s', 4], ['s', 5.5], ['s', 6.5], ['b', 8],
    ['s', 10], ['s', 11], ['s', 12],
    ['b', 16], ['s', 18], ['s', 19.5], ['b', 21], ['s', 23], ['s', 24], ['s', 25.5], ['b', 27],
  ],
  2: [ // tape: half-beat lengths and flags closer together
    ['T', 0, 1.5], ['T', 3, 0.5], ['T', 5, 2], ['T', 9, 1], ['T', 11.5, 0.5], ['T', 13, 1],
    ['T', 16, 2.5], ['T', 20, 0.5], ['T', 22, 1.5], ['T', 25, 1], ['T', 27.5, 2],
  ],
  3: [ // bricks: heavy blocks mixed into fast tosses
    ['K', 0], ['K', 2], ['H', 3], ['K', 5], ['K', 7], ['K', 7.5], ['K', 9], ['H', 10], ['K', 12],
    ['K', 16], ['K', 17.5], ['H', 18], ['K', 20], ['K', 22], ['K', 24], ['H', 25], ['K', 27],
  ],
  4: [ // saw: syncopated cuts
    ['C', 0], ['C', 0.5], ['C', 1.5], ['C', 2], ['C', 3], ['C', 4], ['C', 4.5], ['C', 5.5], ['C', 6],
    ['C', 7], ['C', 8], ['C', 9], ['C', 9.5], ['C', 10], ['C', 11.5], ['C', 12], ['C', 13], ['C', 14],
    ['C', 16], ['C', 17], ['C', 17.5], ['C', 18.5], ['C', 19], ['C', 20], ['C', 20.5], ['C', 21],
    ['C', 22], ['C', 23.5], ['C', 24], ['C', 25], ['C', 25.5], ['C', 26], ['C', 27], ['C', 28],
    ['C', 28.5], ['C', 29.5], ['C', 30],
  ],
};

// ------------------------------------------------------------------ sounds
// the song's own sounds (drums, bass, riff) play at MUSIC_VOL; set while a song cue is running
const MUSIC_VOL = 0.8;
let musicScale = 1;
const play = (name: string, speed?: number, vol?: number, stopAfter?: number) =>
  rawPlay(name, speed, (vol ?? BANK_VOLUME[name]) * musicScale, stopAfter);
const semis = (n: number) => 2 ** (n / 12);
// sounds YOUR presses make (hit effects, miss/whiff thuds, tape whoosh) are turned way down so they sit under the music.
const SFX_VOL = 1.3; // your hit / miss / whiff effects: about as loud as the song's kick and bass (measured)
const CUE_VOL = 0.5; // the cue sounds that tell you what's coming (ding, boing, toss, buddy's hammer)
const HIT_MUSIC_VOL = 1.02; // the chord your hit plays (0.6 in Roblox)
const sfx = (name: string, speed?: number, vol?: number, stopAfter?: number) => play(name, speed, (vol ?? BANK_VOLUME[name]) * SFX_VOL, stopAfter);
// Measure Up and Saw It effects stay at the earlier, softer level
const SOFT_SFX_VOL = 0.42;
const softSfx = (name: string, speed?: number, vol?: number, stopAfter?: number) => play(name, speed, (vol ?? BANK_VOLUME[name]) * SOFT_SFX_VOL, stopAfter);
const cueSfx = (name: string, speed?: number, vol?: number, stopAfter?: number) => play(name, speed, (vol ?? BANK_VOLUME[name]) * CUE_VOL, stopAfter);

// ------------------------------------------------------------------ UI references (StarterGui.RhythmWork)
const T = gui.c('Templates');
const stage = gui.c('Stage');
const nailScene = stage.c('NailScene'), paintScene = stage.c('PaintScene'), tapeScene = stage.c('TapeScene');
const brickScene = stage.c('BrickScene'), sawScene = stage.c('SawScene'), roofScene = stage.c('RoofScene');
const scenes: Record<Part, Gui> = { nail: nailScene, paint: paintScene, tape: tapeScene, brick: brickScene, saw: sawScene, roof: roofScene };
const nailLive = nailScene.c('Live'), paintLive = paintScene.c('Live'), tapeLive = tapeScene.c('Live');
const splatFolder = paintScene.c('Splats');
const brickLive = brickScene.c('Live'), wallFolder = brickScene.c('Wall'), sawLive = sawScene.c('Live'), roofLive = roofScene.c('Live');

const pivot = nailScene.c('HammerRig').c('HammerPivot');
const gloveArm = paintScene.c('GloveRig').c('GloveArm');
const tape = tapeScene.c('Tape');
const lockLight = tapeScene.c('TapeRig').c('Case').c('LockLight');
const BOPPERS = [nailScene.c('HammerRig'), paintScene.c('GloveRig'), tapeScene.c('TapeRig'), brickScene.c('BuddyRig'), roofScene.c('PartnerRig')]; // bob on every beat
const strips = stage.GetDescendants().filter((d) => d.Name === 'BeatStrip') as Gui[]; // every BeatStrip flashes on the beat

const streakLabel = gui.c('StreakLabel');
const judgeLabel = stage.c('JudgeLabel'), judgeScale = judgeLabel.c<Modifier>('UIScale'), judgeStroke = judgeLabel.c<Modifier>('UIStroke');
const countLabel = stage.c('CountLabel'), countScale = countLabel.c<Modifier>('UIScale'), countStroke = countLabel.c<Modifier>('UIStroke');
const banner = stage.c('Banner');
const wipe = stage.c('Wipe');
const tapCatcher = gui.c('TapCatcher');
const startScreen = gui.c('StartScreen');
const logo = startScreen.c('Logo'), logoScale = logo.c<Modifier>('UIScale');
const startBtn = startScreen.c('StartButton'), startScale = startBtn.c<Modifier>('UIScale');
const results = gui.c('Results');

// the stage keeps its 16:9 shape but always COVERS the whole screen (edges get trimmed, no black bars).
function fitStage() {
  const [sx, sy] = [innerWidth, innerHeight];
  const s = Math.max(sx / 16, sy / 9);
  const W = 16 * s, H = 9 * s;
  stage.Size = [0, W, 0, H];
  // zoom every scene so its view box (ViewMin/ViewMax attributes, scene 0..1 coords) fills the screen
  for (const sc of Object.values(scenes)) {
    const mn = sc.GetAttribute('ViewMin') as [number, number] | undefined, mx = sc.GetAttribute('ViewMax') as [number, number] | undefined;
    if (mn && mx) {
      const Z = Math.max(1, Math.min(sx / ((mx[0] - mn[0]) * W), sy / ((mx[1] - mn[1]) * H)));
      const hw = sx / (2 * W * Z), hh = sy / (2 * H * Z); // half of what's visible, in scene units
      const cx = clamp((mn[0] + mx[0]) / 2, hw, 1 - hw); // never show past the scene's edges
      const cy = clamp((mn[1] + mx[1]) / 2, hh, 1 - hh);
      sc.Size = S(Z, Z);
      sc.Position = S(0.5 - cx * Z, 0.5 - cy * Z);
    }
  }
  // the results card is a fixed 480x420 px in Roblox: shrink it on small screens
  results.extraScale = Math.min(1, (sx - 24) / 480, (sy - 24) / 420);
}
addEventListener('resize', fitStage);
fitStage();

// gameplay positions are read from the UI, so moving things in Studio keeps the game lined up
const PLANK_TOP = nailScene.c('Plank').Position[2];
const HIT_X = 0.56; // where the hammer head lands
const NAIL_START_X = 0.08; // just off the left edge of the zoomed-in view
const NAIL_SPEED = (HIT_X - NAIL_START_X) / 2; // reaches the hammer in exactly 2 beats
const HAMMER_REST = pivot.Rotation, HAMMER_STRIKE = -22.6;
const PAD_X = paintScene.c('Pad').Position[0], PAD_TOP = paintScene.c('Pad').Position[2];
const CHUTE_Y = paintScene.c('ChuteLip').Position[2];
const GLOVE_REST = gloveArm.Position[0], GLOVE_Y = gloveArm.Position[2], GLOVE_HIT = 0.465;
const TAPE_X0 = tapeScene.c('Ruler').Position[0], BOARD_TOP = tapeScene.c('Ruler').Position[2];
const TAPE_Y = tape.Position[2], TAPE_H = tape.Size[2];
const TAPE_UNIT = 0.12; // ruler width of one beat (matches the RulerMarks)
// Part 4: the wall is 5 bricks per row, sitting on the Foundation
const FOUNDATION = brickScene.c('Foundation');
const WALL_X0 = FOUNDATION.Position[0] + 0.05; // center of the first brick
const WALL_TOP = FOUNDATION.Position[2];
const BRICK_STEP_X = 0.075, BRICK_STEP_Y = 0.064, WALL_COLS = 5;
const TOSS_FROM = [0.25, 0.55]; // buddy's hand
// Part 5: marks slide toward the blade
const SAW_X = sawScene.c('SawRig').c('Blade').Position[0], SAW_SPEED = 0.2; // speed in scene widths per beat
const SAW_PLANK_TOP = sawScene.c('Plank').Position[2];
const SAW_PLANK_BOTTOM = SAW_PLANK_TOP + sawScene.c('Plank').Size[2];
// Part 6: shingle slots, read from the roof rows (Row1 = bottom)
const SHINGLE_STEP = 0.052;
const ROOF_SLOTS: [number, number][] = [];
for (let r = 1; r <= 6; r++) {
  const row = roofScene.c('Roof').c('Row' + r);
  const w = row.Size[0];
  const x0 = row.Position[0] - w / 2;
  const n = Math.floor(w / SHINGLE_STEP);
  const pad = (w - n * SHINGLE_STEP) / 2;
  for (let i = 0; i < n; i++) ROOF_SLOTS.push([x0 + pad + SHINGLE_STEP / 2 + i * SHINGLE_STEP, row.Position[2] + row.Size[2] / 2]);
}

const INK: RGB = [35, 22, 40];
const GOLD: RGB = [255, 210, 60], SCRAP: RGB = [110, 105, 105];
const WHITE: RGB = [245, 245, 248];
const PAINTS: RGB[] = [[255, 90, 120], [255, 210, 60], [120, 230, 120], [110, 170, 255], [200, 120, 255], [255, 150, 60]];

function spawn(name: string, parent: Gui): Gui {
  const c = T.c(name).Clone() as Gui;
  c.Visible = true;
  c.Parent = parent;
  return c;
}

// ------------------------------------------------------------------ little effects
function fadeOut(lbl: Gui, stroke: Modifier, d: number) {
  const info = TI(0.3, 'Linear', 'In', d);
  lbl.TextTransparency = 0; stroke.Transparency = 0;
  tween(lbl, info, { TextTransparency: 1 });
  tween(stroke, info, { Transparency: 1 });
}
function judge(msg: string, color: RGB) {
  judgeLabel.Text = msg;
  judgeLabel.TextColor3 = color;
  judgeScale.Scale = 1.6;
  judgeLabel.Rotation = rand(-14, 14);
  tween(judgeScale, TI(0.25, 'Back', 'Out'), { Scale: 1 });
  tween(judgeLabel, TI(0.3, 'Elastic', 'Out'), { Rotation: 0 });
  fadeOut(judgeLabel, judgeStroke, 0.3);
}
function showCount(text: string) {
  countLabel.Text = text;
  countLabel.TextColor3 = text === 'GO!' ? [120, 255, 140] : WHITE;
  countScale.Scale = 1.5;
  tween(countScale, TI(0.25, 'Back', 'Out'), { Scale: 1 });
  fadeOut(countLabel, countStroke, BEAT * 0.4);
}
function burst(parent: Gui, pos: UD, n: number, colors: RGB | RGB[], spread = 1) {
  for (let i = 1; i <= n; i++) {
    const p = spawn('Spark', parent);
    p.BackgroundColor3 = Array.isArray(colors[0]) ? (colors as RGB[])[(i - 1) % (colors as RGB[]).length] : (colors as RGB);
    p.Position = pos;
    const a = (rand(0, 360) * Math.PI) / 180;
    const d = (rand(4, 10) / 100) * spread;
    tween(p, TI(0.35, 'Quad', 'Out'), { Position: S(pos[0] + Math.cos(a) * d, pos[2] + Math.sin(a) * d * 1.6), BackgroundTransparency: 1 });
    delay(0.4, () => p.Destroy());
  }
}
function shake(amount: number) {
  stage.Position = [0.5, rand(-amount, amount), 0.5, amount];
  tween(stage, TI(0.12), { Position: S(0.5, 0.5) });
}

// ------------------------------------------------------------------ state
let playing = false;
let songStart = 0;
interface Cue { beat: number; fn: () => void }
interface Target { time: number; beat: number; part: Part; kind: string; onHit: (p: boolean) => void; onMiss: () => void; judged?: boolean; isRelease?: boolean; len?: number; flagBeat?: number }
let cues: Cue[] = [], targets: Target[] = [];
let nails: any[] = [], cans: any[] = [], bricks: any[] = [], marks: any[] = [];
let nextCue = 0, lastBeat = -1;
let currentScene: Part = 'nail';
let stats: any;
let streak = 0, bestStreak = 0;
// Measure Up state machine:
//   locked  (red light)   : no flag up, pressing is a whiff
//   ready   (green light) : a flag dropped, ONE press starts pulling the tape
//   running (green light) : holding, the tape runs out
//   stopped (red light)   : you let go, the tape stays where it stopped until the next flag retracts it
let holding = false;
let tapeTarget: Target | null = null, tapeState: 'locked' | 'ready' | 'running' | 'stopped' = 'locked', runStart = 0;

function showScene(name: Part) {
  currentScene = name;
  for (const [n, f] of Object.entries(scenes)) f.Visible = n === name;
}
function wipeTo(name: Part) {
  wipe.Position = S(-1.1, 0);
  tween(wipe, TI(BEAT * 0.25, 'Quad', 'In'), { Position: S(-0.05, 0) });
  delay(BEAT * 0.25, () => {
    showScene(name);
    tween(wipe, TI(BEAT * 0.3, 'Quad', 'Out'), { Position: S(1.1, 0) });
  });
}
function showBanner(title: string, sub: string) {
  banner.c('Title').Text = title; banner.c('Subtitle').Text = sub;
  banner.Position = S(0.5, -0.2);
  tween(banner, TI(0.35, 'Back', 'Out'), { Position: S(0.5, 0.03) });
  delay(BEAT * 7, () => tween(banner, TI(0.3, 'Quad', 'In'), { Position: S(0.5, -0.2) }));
}

// ------------------------------------------------------------------ press animations
function swingHammer() {
  pivot.Rotation = HAMMER_STRIKE;
  tween(pivot, TI(0.22, 'Back', 'Out'), { Rotation: HAMMER_REST });
}
function throwPunch() {
  gloveArm.Position = S(GLOVE_HIT, GLOVE_Y);
  tween(gloveArm, TI(0.22, 'Back', 'Out'), { Position: S(GLOVE_REST, GLOVE_Y) });
}
const trowel = brickScene.c('TrowelRig').c('Trowel');
let trowelDipUntil = 0; // the trowel taps down briefly when you press
const trowelTap = () => { trowelDipUntil = clock() + 0.15; };
let trowelSlot = 0, trowelAt: [number, number] | null = null; // the wall slot the trowel waits over, and where it's drawn (it glides there)
const tossArm = brickScene.c('BuddyRig').c('TossArm');
function tossAnim() {
  tossArm.Rotation = -60;
  tween(tossArm, TI(0.35, 'Back', 'Out'), { Rotation: 40 });
}
const sawRig = sawScene.c('SawRig');
const sawBlade = sawRig.c('Blade');
function sawDown() {
  sawRig.Position = S(0, 0.05);
  tween(sawRig, TI(0.18, 'Quad', 'Out'), { Position: S(0, 0) });
}
const partnerHammer = roofScene.c('PartnerRig').c('PartnerHammer');
function partnerSwing() {
  partnerHammer.Rotation = 20;
  tween(partnerHammer, TI(0.22, 'Back', 'Out'), { Rotation: -40 });
}
const roofHammer = roofScene.c('RoofHammerRig').c('HammerPivot');
function roofSwing() {
  roofHammer.Rotation = -25;
  tween(roofHammer, TI(0.22, 'Back', 'Out'), { Rotation: 40 });
}
const PRESS_ANIM: Record<Part, () => void> = {
  nail: swingHammer, paint: throwPunch, tape: () => {},
  brick: trowelTap, saw: sawDown, roof: roofSwing,
};

// ------------------------------------------------------------------ music: backing = drums + bass
// cumbia villera-style: Am - Dm - E7 - Am (minor i - iv - V7 - i), semitones from A4
const ROOTS = [0, -7, -5, 0];
const CHORDS = [[0, 3, 7], [-7, -4, 0], [-5, -1, 2, 5], [0, 3, 7]];
// original 4-bar keyboard riff (16th step -> semitones from A4), one table per bar of the loop
const LEAD: Record<number, number>[] = [
  { 0: 0, 2: 3, 4: 7, 6: 5, 7: 3, 8: 2, 10: 3, 12: 0 },
  { 0: 5, 2: 8, 4: 12, 6: 10, 7: 8, 8: 7, 10: 8, 12: 5 },
  { 0: 7, 2: 11, 4: 14, 6: 12, 7: 11, 8: 8, 10: 7, 12: 5, 14: -1 },
  { 0: 0, 6: 7, 7: 5, 8: 3, 10: 2, 12: 0, 14: -5 },
];
const BASS_STEPS: Record<number, number> = { 0: -12, 6: -12, 8: -5, 14: -5 }; // bouncy root / fifth
let SECTION_STARTS: Record<number, boolean> = {}; // [beat] = true where a new part (or the finale) begins

const chordAt = (beat: number) => CHORDS[((Math.floor(beat / 4) % 4) + 4) % 4];
const note = (n: number, vol: number, len?: number) => play('Piano', semis(n - 15), vol, len ?? BEAT * 0.7);
const stab = (beat: number, octave: number, vol: number) => { for (const n of chordAt(beat)) note(n + octave, vol); };

// Hard Hat Cumbia's own original riff
const HARDHAT_LEAD: Record<number, number>[] = [
  { 0: 12, 3: 10, 6: 7, 8: 8, 10: 7, 12: 3, 14: 5 },
  { 0: 5, 2: 8, 4: 12, 6: 8, 8: 10, 10: 8, 12: 5, 14: 3 },
  { 0: 2, 2: 5, 4: 8, 6: 11, 8: 14, 10: 11, 12: 8, 14: 7 },
  { 0: 0, 4: 3, 6: 7, 8: 12, 12: 7, 14: 3 },
];

// SONGS: picked with the "Song" attribute on StarterGui.RhythmWork in Studio ("HardHat" or "Original"),
// which is baked into layout.json when you export. (?song=Original in the URL overrides it.)
interface Song {
  lead: Record<number, number>[]; leadNote: (n: number) => void; scrape: (long: boolean) => void;
  hand: (open: boolean, soft?: boolean) => void; bell: (down: boolean) => void; roll: (step: number) => void;
  flam: (step: number) => void; partStart: () => void; finale: (n: number) => void;
}
const SONGS: Record<string, Song> = {
  Original: { // cumbia villera: accordion lead, güiro, congas, cowbell, timbales
    lead: LEAD,
    leadNote: (n) => play('Keys', semis(n + 4), 0.42, 0.14), // Keys = accordion F4
    scrape: (long) => { if (long) play('Guiro', 1.5, 0.3, 0.11); else play('Guiro', 1.8, 0.2, 0.05); },
    hand: (open, soft) => { if (open) play('CongaOpen', 1, soft ? 0.2 : undefined); else play('CongaMute'); },
    bell: (down) => play('Cowbell', down ? 1 : 1.15, 0.2, 0.1),
    roll: (step) => { play('CongaMute', step % 2 === 0 ? 1.9 : 1.5, 0.55); play('Snare', 1.6, 0.15); },
    flam: (step) => play('CongaMute', step === 14 ? 1.9 : 1.5, 0.45),
    partStart: () => play('Crash'),
    finale: (n) => play('Keys', semis(n + 4), 0.25, 0.3),
  },
  HardHat: { // Hard Hat Cumbia: the percussion is tools, buzzing synth lead
    lead: HARDHAT_LEAD,
    leadNote: (n) => play('Bass', semis(n), 0.32, 0.16), // the synth bass (an A4) played high = saw-blade lead
    scrape: (long) => play('Ratchet', long ? 1 : 1.25, long ? 0.35 : 0.25, long ? 0.11 : 0.05),
    hand: (open, soft) => play('CongaMute', open ? 1.35 : 1.7, soft ? 0.2 : 0.45), // woodblocks
    bell: (down) => play('Clang', down ? 1.7 : 1.9, 0.16, 0.12), // hammer on steel
    roll: (step) => { play('CongaMute', step % 2 === 0 ? 1.9 : 1.5, 0.55); play('Snare', 1.6, 0.15); }, // drum roll into each part
    flam: (step) => play('CongaMute', step === 14 ? 1.8 : 1.5, 0.45),
    partStart: () => play('Crash'),
    finale: (n) => play('Bass', semis(n), 0.25, 0.4),
  },
};
let SONG_NAME = params.get('song') ?? (gui.GetAttribute('Song') as string);
if (!SONGS[SONG_NAME]) { console.warn(`RhythmWork: unknown Song '${SONG_NAME}' - use HardHat or Original. Playing Original.`); SONG_NAME = 'Original'; }
const song = SONGS[SONG_NAME];

function addMusic(cue: (b: number, fn: () => void) => void) {
  for (let bar = 0; bar <= Math.floor(partStart(6) / 4) - 1; bar++) {
    const b0 = bar * 4;
    const chord = CHORDS[bar % 4];
    const root = ROOTS[bar % 4];
    const intro = bar < 2;
    const riff = song.lead[bar % 4];
    const leadOn = Math.floor(bar / 4) % 2 === 0; // the keyboard riff answers the gameplay every other 4-bar phrase
    const hype = b0 >= partStart(5); // busier congas for the roof finale
    const fillBar = SECTION_STARTS[b0 + 4];
    const phraseEnd = bar % 4 === 3;
    for (let step = 0; step <= 15; step++) {
      const t = b0 + step / 4;
      const inBeat = step % 4;
      // güiro: long-short-short on every beat (the cumbia "chk-chikka")
      if (inBeat === 0) cue(t, () => song.scrape(true));
      else if (inBeat >= 2) cue(t, () => song.scrape(false));
      if (step === 0 || step === 8) cue(t, () => play('Kick'));
      if (!intro) {
        if (step === 4 || step === 12) cue(t, () => { play('Snare', 1, 0.35); play('Clap', 1, 0.3); });
        if (step === 2 || step === 10) cue(t, () => song.hand(false));
        if (step === 6 || step === 14) cue(t, () => song.hand(true));
        if (step === 7 || step === 15) cue(t, () => song.hand(true, true));
        if (hype && (step === 3 || step === 11)) cue(t, () => play('CongaLow', 1, 0.35));
        // campana (timbal cowbell) on every beat
        if (inBeat === 0) cue(t, () => song.bell(step % 8 === 0));
        // rhythm keyboard "chucu" chord on every offbeat (Piano sample is a C6)
        if (inBeat === 2) cue(t, () => { for (const n of chord) play('Piano', semis(n - 15), 0.12, 0.09); });
      }
      // the lead keyboard riff, punchy and staccato
      if (leadOn && riff[step] !== undefined) { const n = riff[step]; cue(t, () => song.leadNote(n)); }
      // timbales: a roll into every new part, a quick flam at the end of every phrase
      if (fillBar && step >= 8) cue(t, () => song.roll(step));
      else if (phraseEnd && step >= 14) cue(t, () => song.flam(step));
      if (bar >= 1 && BASS_STEPS[step] !== undefined) {
        const n = root + BASS_STEPS[step];
        cue(t, () => play('Bass', semis(n), undefined, BEAT * 0.4));
      }
    }
  }
  for (let i = 0; i <= 5; i++) cue(partStart(i), () => song.partStart());
  cue(partStart(6), () => { // big finish
    play('Crash'); play('Kick'); play('Clap');
    play('Bass', semis(-12), undefined, 2);
    for (const n of CHORDS[0]) { note(n, 0.25, 2); song.finale(n); }
  });
}

// runs fn(beat) on the song's nearest half-beat that hasn't passed yet (a hair late still counts as on it),
// so notes from presses that can happen any time (the tape) still land in time with the song
function onGrid(fn: (q: number) => void) {
  const now = clock() - songStart;
  let q = Math.floor(timeToBeat(now) * 2 + 0.5) / 2;
  if (beatToTime(q) < now - 0.06) q += 0.5;
  delay(Math.max(beatToTime(q) - now, 0), () => fn(q));
}

// your hits answer the cues musically
const HIT_MUSIC: Record<string, (t: Target, v: number) => void> = {
  nail: (t, v) => { stab(t.beat, 0, 0.32 * v); note(chordAt(t.beat)[0] - 12, 0.4 * v); sfx('Clap', 1.1, 0.4 * v); },
  paint: (t, v) => { stab(t.beat, 12, 0.24 * v); note(chordAt(t.beat)[0], 0.4 * v); sfx('Kick', 1.4, 0.5 * v); },
  tapeEnd: (_t, v) => { // you let go whenever the tip reaches the flag, so snap the answer onto the beat
    onGrid((q) => { stab(q, 12, 0.28 * v); note(chordAt(q)[0] - 12, 0.4 * v); softSfx('Clap', 1.2, 0.45 * v); });
  },
  brick: (t, v) => { stab(t.beat, 0, 0.3 * v); sfx('CongaLow', 1, 0.5 * v); },
  saw: (t, v) => { note(chordAt(t.beat)[0] + 12, 0.4 * v); softSfx('Guiro', 1.2, 0.35 * v, 0.12); },
  roof: (t, v) => { stab(t.beat, 12, 0.26 * v); sfx('Cowbell', 1.3, 0.3 * v, 0.1); },
};

// ------------------------------------------------------------------ spawned objects (cloned from Templates)
function makeNail(): [Gui, Gui, Gui] {
  const n = spawn('Nail', nailLive);
  n.Position = S(NAIL_START_X, PLANK_TOP);
  return [n, n.c('Shaft'), n.c('Head')];
}
function makeCan(big: boolean): [Gui, Gui, RGB] {
  const w = big ? 0.075 : 0.05;
  const color = PAINTS[rand(1, PAINTS.length) - 1];
  const f = spawn('PaintCan', paintLive);
  f.Size = S(w, (w * 16) / 9);
  f.Position = S(PAD_X, CHUTE_Y);
  f.BackgroundColor3 = color;
  f.c('Lid').BackgroundColor3 = lerpC(color, INK, 0.3);
  return [f, f.c('Face'), color];
}
const MAX_SPLATS = 14;
function splat(color: RGB, big: boolean) {
  const splats = splatFolder.GetChildren();
  if (splats.length >= MAX_SPLATS) splats[0].Destroy(); // oldest splat goes
  const s = spawn('Splat', splatFolder);
  const side = Math.random() < 0.5 ? -1 : 1;
  const w = (big ? 0.045 : 0.03) + Math.random() * 0.015;
  s.Position = S(PAD_X + side * (0.08 + Math.random() * 0.12), 0.16 + Math.random() * 0.32);
  s.Size = S(w, (w * 16) / 9);
  s.Rotation = rand(0, 359);
  s.BackgroundColor3 = color;
  for (const d of s.GetChildren()) if (d.ClassName === 'Frame') (d as Gui).BackgroundColor3 = color;
  const pop = s.c<Modifier>('Pop');
  pop.Scale = 0.2;
  tween(pop, TI(0.25, 'Back', 'Out'), { Scale: 1 });
}
function makeFlag(len: number): [Gui, Gui[]] {
  const f = spawn('Flag', tapeLive);
  f.Position = S(TAPE_X0 + len * TAPE_UNIT, BOARD_TOP);
  const whole = Math.floor(len);
  f.c('Cloth').c('Number').Text = len % 1 === 0 ? String(len) : (whole > 0 ? String(whole) : '') + '½';
  const pop = f.c<Modifier>('Pop');
  pop.Scale = 0;
  tween(pop, TI(0.3, 'Back', 'Out'), { Scale: 1 });
  return [f, [f.c('Pole'), f.c('Cloth')]];
}
function wallSlotPos(i: number): [number, number] { // center of wall slot i (0-based): 5 per row, odd rows staggered
  const row = Math.floor(i / WALL_COLS), col = i % WALL_COLS;
  const x = WALL_X0 + col * BRICK_STEP_X + (row % 2 === 1 ? BRICK_STEP_X / 2 : 0);
  return [x, WALL_TOP - 0.031 - row * BRICK_STEP_Y];
}
function placeShingle(i: number, color: RGB) {
  const p = ROOF_SLOTS[i % ROOF_SLOTS.length];
  if (!p) return;
  const s = spawn('Shingle', roofLive);
  s.Position = S(p[0], p[1]);
  s.BackgroundColor3 = color;
  s.c('Edge').BackgroundColor3 = lerpC(color, INK, 0.3);
  const pop = s.c<Modifier>('Pop');
  pop.Scale = 0.2;
  tween(pop, TI(0.2, 'Back', 'Out'), { Scale: 1 });
}

// ------------------------------------------------------------------ difficulty -> chart + timeline
// how many beats after its cue each kind of event still needs (the hit, the landing, the tape pull)
const EXTENT: Record<string, number> = { N: 2, D: 2.5, s: 1, b: 2, K: 1.5, H: 3, C: 0, R: 0.5 };
let activeChart = CHART;
function chartFor(len: number): Ev[] {
  if (len === 32) return CHART;
  const out: Ev[] = [];
  const add = (ev: Ev, part: number, off: number) => { const e = [...ev] as Ev; e[1] = partStart(part) + off; out.push(e); };
  // every part's normal pattern, moved to where that part now starts
  for (const ev of CHART) {
    const part = clamp(Math.floor((ev[1] - 8) / 32), 0, 5);
    add(ev, part, ev[1] - (8 + 32 * part));
  }
  // then the new patterns, as many as fit in the longer part (the roof has none)
  for (const [part, list] of Object.entries(EXTRA)) {
    for (const ev of list) {
      const need = ev[1] + (ev[0] === 'T' ? 1 + ev[2]! : EXTENT[ev[0]]);
      if (need <= len - 32 - 1.5) add(ev, Number(part), 32 + ev[1]);
    }
  }
  return out.sort((a, c) => a[1] - c[1]);
}

const attrMode = (params.get('mode') ?? gui.GetAttribute('Difficulty')) as ModeName;
let mode: ModeName = MODES[attrMode] ? attrMode : 'Easy';
function setMode(name: ModeName) {
  mode = name;
  const m = MODES[name];
  BPM = m.bpm; BEAT = 60 / m.bpm; PART_LEN = m.partLen;
  SONG_BEAT = BEAT; ROOF_BEAT = 60 / (m.roofBpm ?? m.bpm);
  SLOW_FROM = m.roofBpm ? partStart(5) : Infinity;
  END_BEAT = partStart(6) + 6;
  activeChart = chartFor(PART_LEN);
  SCENE_TIMELINE = []; SECTION_STARTS = {};
  SCENE_NAMES.forEach((sc, i) => {
    SCENE_TIMELINE.push([i === 0 ? 0 : partStart(i), sc]);
    SECTION_STARTS[partStart(i + 1)] = true;
  });
}
setMode(mode);

// ------------------------------------------------------------------ chart -> cues + targets
let Tape: { retract: () => void; stop: () => void; newFlag: (t: Target) => void };
function buildChart() {
  cues = []; targets = []; nails = []; cans = []; bricks = []; marks = [];
  const cue = (beat: number, fn: () => void) => { cues.push({ beat, fn }); };
  const target = (beat: number, part: Part, kind: string, onHit: (p: boolean) => void, onMiss: () => void): Target => {
    const t: Target = { time: beatToTime(beat), beat, part, kind, onHit, onMiss };
    targets.push(t);
    return t;
  };

  addMusic((b, fn) => cue(b, () => { musicScale = MUSIC_VOL; try { fn(); } finally { musicScale = 1; } }));
  ['1', '2', '3', 'GO!'].forEach((txt, i) => cue(3 + i + 1, () => showCount(txt)));
  for (const [b, sc] of SCENE_TIMELINE) if (b > 0) cue(b - 0.25, () => wipeTo(sc));
  BANNER_TEXT.forEach((bn, i) => cue(i === 0 ? 4 : partStart(i), () => showBanner(bn[0], bn[1])));

  // PART 1: nails
  const nailAt = (b: number) => {
    const n: any = { spawnBeat: b };
    target(b + 2, 'nail', 'nail', (perfect) => {
      if (!n.frame) return;
      sfx('Clang', perfect ? 1.15 : 0.9, 0.5);
      n.shaft.Visible = false;
      n.frame.Size = S(0.03, 0.022);
      n.head.Size = S(1, 1);
      n.head.BackgroundColor3 = perfect ? GOLD : [150, 155, 175];
      burst(nailScene, S(HIT_X, PLANK_TOP - 0.02), perfect ? 12 : 5, perfect ? GOLD : WHITE);
    }, () => {
      if (!n.frame) return;
      n.shaft.BackgroundColor3 = SCRAP;
      tween(n.frame, TI(0.25, 'Bounce', 'Out'), { Rotation: 65 }); // bent nail
    });
    cue(b, () => {
      cueSfx('Ding', 1, 0.25);
      note(chordAt(b)[2] + 12, 0.32);
      [n.frame, n.shaft, n.head] = makeNail();
      nails.push(n);
    });
  };

  // PART 2: paint cans
  const canAt = (b: number, big: boolean) => {
    const c: any = { spawnBeat: b, big };
    target(b + (big ? 2 : 1), 'paint', 'paint', (perfect) => {
      c.done = true;
      if (!c.frame) return;
      const f = c.frame;
      sfx('Spray', perfect ? 1.1 : 0.85, 0.6);
      splat(c.color, perfect);
      burst(paintScene, S(PAD_X, PAD_TOP - 0.06), perfect ? 14 : 6, c.color, 1.4);
      c.face.Text = 'x o';
      tween(f, TI(0.35, 'Quad', 'Out'), { Position: S(-0.15, PAD_TOP - 0.25), Rotation: -200 });
      delay(0.4, () => f.Destroy());
    }, () => {
      c.done = true;
      if (!c.frame) return;
      const f = c.frame;
      c.face.Text = '-_-';
      tween(f, TI(0.3, 'Bounce', 'Out'), { Rotation: -90 });
      delay(0.35, () => tween(f, TI(0.4, 'Quad', 'In'), { Position: S(-0.15, PAD_TOP + 0.05) }));
      delay(0.8, () => f.Destroy());
    });
    cue(b, () => {
      cueSfx('Boing', big ? 0.7 : 1.3, 0.35);
      note(chordAt(b)[1] + (big ? 0 : 12), 0.32);
      [c.frame, c.face, c.color] = makeCan(big);
      cans.push(c);
    });
  };

  // PART 3: tape measure (flag drops -> press & hold to pull, let go to stop on the flag)
  const tapeBeats = activeChart.filter((ev) => ev[0] === 'T').map((ev) => ev[1]).sort((a, b) => a - b);
  const tapeAt = (b: number, len: number) => {
    const nextFlag = tapeBeats.find((x) => x > b);
    const deadline = nextFlag !== undefined ? nextFlag - 0.1 : Math.min(b + 2 + len + 3, partStart(3) - 0.5); // must measure before this (and before Part 4)
    let flag: { frame: Gui; parts: Gui[] } | null = null;
    const fade = (color: RGB) => {
      if (!flag) return;
      const f = flag;
      flag = null;
      for (const p of f.parts) p.BackgroundColor3 = color;
      tween(f.frame.c<Modifier>('Pop'), TI(0.4, 'Back', 'In', 0.3), { Scale: 0 });
      delay(0.75, () => f.frame.Destroy());
    };
    // one judged target per flag: where you stop the tape (its time = the deadline, used only for ordering)
    const t = target(deadline, 'tape', 'tapeEnd', (perfect) => {
      fade(perfect ? [90, 220, 110] : [255, 200, 60]);
      burst(tapeScene, S(TAPE_X0 + len * TAPE_UNIT, TAPE_Y), perfect ? 14 : 6, [GOLD, WHITE], 1.2);
    }, () => fade(SCRAP));
    t.isRelease = true; // not judged by the normal beat-timing loop
    t.len = len;
    t.flagBeat = b;
    cue(b, () => {
      cueSfx('Ding', 1.5, 0.25);
      note(chordAt(b)[1] + 12, 0.32);
      const [f, parts] = makeFlag(len);
      flag = { frame: f, parts };
      Tape.newFlag(t);
    });
    cue(b + 1, () => { if (flag) note(chordAt(b)[2] + 12, 0.25); }); // "ready..."
  };

  // PART 4: bricks (each one gets the next wall slot; a miss leaves a hole)
  let wallSlot = 0;
  const brickAt = (b: number, heavy: boolean) => {
    const k: any = { cueBeat: b, landBeat: b + (heavy ? 3 : 1.5), slot: wallSlot, heavy };
    wallSlot += 1;
    target(k.landBeat, 'brick', 'brick', (perfect) => {
      k.done = true;
      if (!k.frame) return;
      const p = wallSlotPos(k.slot);
      k.frame.Position = S(p[0], p[1]);
      k.frame.Rotation = 0;
      k.frame.Parent = wallFolder; // it's part of the house now
      trowelSlot = Math.max(trowelSlot, k.slot + 1); // move on to where the next brick goes
      sfx('BrickSet', perfect ? 1.1 : 0.9, 0.6, 0.3);
      burst(brickScene, S(p[0], p[1] + 0.03), perfect ? 10 : 4, perfect ? GOLD : [210, 200, 180]);
    }, () => {
      k.done = true;
      trowelSlot = Math.max(trowelSlot, k.slot + 1); // a missed brick leaves a hole; the trowel moves on
      if (!k.frame) return;
      const f = k.frame;
      tween(f, TI(0.5, 'Quad', 'In'), { Position: S(f.Position[0] + 0.08, 0.95), Rotation: 120 });
      delay(0.6, () => f.Destroy());
    });
    cue(b, () => {
      tossAnim();
      cueSfx('Whoosh', heavy ? 0.7 : 1, 0.4);
      note(chordAt(b)[1] + (heavy ? 0 : 12), 0.32);
      k.frame = spawn(heavy ? 'CinderBlock' : 'Brick', brickLive);
      bricks.push(k);
    });
  };

  // PART 5: saw marks (appear 3 beats early so you can read the rhythm from their spacing)
  const markAt = (b: number) => {
    const m: any = { beat: b };
    target(b, 'saw', 'saw', (perfect) => {
      if (!m.frame) return;
      m.frame.c('Line').BackgroundColor3 = INK;
      m.frame.c('Tag').BackgroundColor3 = perfect ? [90, 220, 110] : [255, 200, 60];
      softSfx('SawBuzz', 1.6, 0.45, 0.22);
      burst(sawScene, S(SAW_X, SAW_PLANK_TOP), perfect ? 12 : 5, [235, 200, 140], 1.2);
    }, () => {
      if (!m.frame) return;
      m.frame.c('Line').BackgroundColor3 = SCRAP;
      m.frame.c('Tag').BackgroundColor3 = SCRAP;
    });
    cue(b - 3, () => {
      m.frame = spawn('CutMark', sawLive);
      marks.push(m);
    });
  };

  // PART 6: roof (buddy places a shingle on the beat, yours goes in the next slot on the "and")
  let roofSlot = 0;
  const shingleAt = (b: number) => {
    const partnerSlot = roofSlot, mySlot = roofSlot + 1;
    roofSlot += 2;
    let ring: Gui | null = null; // gold ring over YOUR slot (Templates.RoofCue) that closes in right when you should hammer
    const clearRing = (color: RGB) => {
      if (!ring) return;
      const r = ring;
      ring = null;
      const stroke = r.c<Modifier>('Ring');
      stroke.Color = color;
      tween(r.c<Modifier>('Pop'), TI(0.2, 'Quad', 'Out'), { Scale: 1.5 });
      tween(stroke, TI(0.2), { Transparency: 1 });
      tween(r, TI(0.2), { BackgroundTransparency: 1 });
      delay(0.25, () => r.Destroy());
    };
    target(b + 0.5, 'roof', 'roof', (perfect) => {
      clearRing(WHITE);
      placeShingle(mySlot, perfect ? [220, 95, 60] : [235, 160, 120]);
      sfx('Clang', perfect ? 1.3 : 1.1, 0.35);
    }, () => clearRing(SCRAP)); // a miss leaves a gap in the roof
    cue(b - 1, () => { // the ring appears big a beat before your buddy and shrinks onto the slot right on your hit
      const p = ROOF_SLOTS[mySlot % ROOF_SLOTS.length];
      if (!p) return;
      ring = spawn('RoofCue', roofLive);
      ring.Position = S(p[0], p[1]);
      const pop = ring.c<Modifier>('Pop');
      pop.Scale = 2.6;
      tween(pop, TI(BEAT * 1.5, 'Linear'), { Scale: 1 });
    });
    cue(b, () => {
      partnerSwing();
      cueSfx('Clang', 1.6, 0.22);
      note(chordAt(b)[0] + 12, 0.3);
      placeShingle(partnerSlot, [95, 115, 165]);
    });
  };

  for (const ev of activeChart) {
    const [kind, b] = ev;
    if (kind === 'K') brickAt(b, false);
    else if (kind === 'H') brickAt(b, true);
    else if (kind === 'C') markAt(b);
    else if (kind === 'R') shingleAt(b);
    else if (kind === 'N') nailAt(b);
    else if (kind === 'D') { nailAt(b); nailAt(b + 0.5); }
    else if (kind === 's') canAt(b, false);
    else if (kind === 'b') canAt(b, true);
    else if (kind === 'T') tapeAt(b, ev[2]!);
  }
  cues.sort((a, c) => a.beat - c.beat); // (stable, like the order they were added)
  targets.sort((a, c) => a.time - c.time);
}

// ------------------------------------------------------------------ judging
function onHit(t: Target, perfect: boolean) {
  t.judged = true;
  streak += 1;
  bestStreak = Math.max(bestStreak, streak);
  stats[t.part].score += perfect ? 1 : 0.5;
  if (perfect) stats.perfect += 1; else stats.ok += 1;
  shake(perfect ? 8 : 3);
  judge(perfect ? 'PERFECT!' : 'ok', perfect ? GOLD : [190, 210, 230]);
  HIT_MUSIC[t.kind](t, (perfect ? 1 : 0.45) * HIT_MUSIC_VOL);
  t.onHit(perfect);
  streakLabel.Text = streak >= 3 ? '★ x' + streak : '';
}
function onMiss(t: Target, why?: string) {
  t.judged = true;
  stats.miss += 1;
  streak = 0;
  streakLabel.Text = '';
  judge(why ?? 'MISS', [255, 90, 90]);
  sfx('Thud', 0.7, 0.5); // the song's answer is missing: just a bonk
  t.onMiss();
}

let lockedUntil = 0; // after a whiff/early press your tool "stumbles" and ignores presses until this time

// Measure Up --------------------------------------------------
Tape = {
  retract() {
    tween(tape, TI(0.2, 'Quad', 'Out'), { Size: [0, 0, TAPE_H, 0] });
    softSfx('Whoosh', 2.6, 0.2);
  },
  // stop pulling: judge where the tip is (held time vs the flag's length)
  stop() {
    const t = tapeTarget;
    tapeState = 'stopped';
    if (!t || t.judged) return;
    const err = clock() - runStart - t.len! * BEAT;
    if (Math.abs(err) <= TAPE_HOLD_OK) onHit(t, Math.abs(err) <= TAPE_HOLD_PERFECT);
    else onMiss(t, err < 0 ? 'TOO SHORT' : 'TOO LONG');
  },
  // a new flag drops: wrap up the last one, pull the tape back in, and get ready
  newFlag(t: Target) {
    const prev = tapeTarget;
    if (prev && !prev.judged) { if (tapeState === 'running') Tape.stop(); else onMiss(prev, 'MISSED'); }
    Tape.retract();
    tapeTarget = t; tapeState = 'ready';
  },
};

function press() {
  if (!playing) return;
  if (clock() < lockedUntil) return; // still stumbling: spam does nothing
  if (currentScene === 'tape') {
    if (tapeState === 'ready') {
      // one press: the tape starts running right away
      tapeState = 'running'; holding = true; runStart = clock();
      softSfx('Whoosh', 2.2, 0.3);
      const t = tapeTarget!;
      onGrid((q) => { // the held note waits for the song's next half-beat so it's in time
        if (tapeTarget === t && tapeState === 'running') note(chordAt(q)[0], 0.35, BEAT * t.len!);
      });
      return;
    } else if (tapeState !== 'locked') {
      return; // already measured this flag: wait for the next one (no penalty)
    }
    // locked (red light): falls through and counts as a whiff
  }
  PRESS_ANIM[currentScene]();
  const now = clock() - songStart;
  let best: Target | undefined, bestDiff: number | undefined, upcoming: Target | undefined;
  for (const t of targets) {
    if (!t.judged && !t.isRelease) {
      const d = now - t.time; // negative = early
      if (Math.abs(d) <= OK_WIN && (bestDiff === undefined || Math.abs(d) < bestDiff)) { best = t; bestDiff = Math.abs(d); }
      if (-d > OK_WIN) { upcoming = t; break; }
    }
  }
  if (best) {
    onHit(best, bestDiff! <= PERFECT_WIN);
  } else if (upcoming && upcoming.time - now <= EARLY_WIN) {
    // jumped the gun: this beat is used up
    onMiss(upcoming, 'EARLY!');
    lockedUntil = clock() + WHIFF_LOCKOUT;
  } else {
    // whiff: nothing was coming. Breaks the streak, costs points, and you stumble
    streak = 0;
    streakLabel.Text = '';
    stats.whiffs += 1;
    stats[currentScene].score -= WHIFF_COST;
    judge('WHIFF', [255, 160, 90]);
    sfx('Thud', 1.3, 0.55);
    shake(3);
    lockedUntil = clock() + WHIFF_LOCKOUT;
  }
}
function release() {
  if (!holding) return;
  holding = false;
  if (playing && tapeState === 'running') Tape.stop(); // the tape stays where you let go
}

// ------------------------------------------------------------------ loop
const AUTOPLAY = params.has('autoplay'); // dev testing: ?autoplay plays every target perfectly
export function step(dt: number) {
  if (startScreen.Visible) {
    const pulse = Math.abs(Math.sin(clock() * Math.PI * BPM / 60));
    startScale.Scale = 1 + pulse * 0.08;
    logoScale.Scale = 1 + pulse * 0.03;
    logo.Rotation = Math.sin(clock() * 2) * 3;
  }
  if (!playing) return;

  const now = clock() - songStart;
  const beat = timeToBeat(now);
  BEAT = beat >= SLOW_FROM ? ROOF_BEAT : SONG_BEAT; // animations and note lengths follow the current tempo

  while (cues[nextCue] && cues[nextCue].beat <= beat) {
    cues[nextCue].fn();
    nextCue += 1;
  }

  const whole = Math.floor(beat);
  if (whole !== lastBeat && whole >= 0) {
    lastBeat = whole;
    for (const s of strips) {
      s.BackgroundTransparency = 0;
      tween(s, TI(BEAT * 0.8), { BackgroundTransparency: 0.6 });
    }
    for (const b of BOPPERS) { // everything bobs on the beat
      b.Position = S(0, 0.018);
      tween(b, TI(BEAT * 0.5, 'Quad', 'Out'), { Position: S(0, 0) });
    }
  }

  if (AUTOPLAY) {
    for (const t of targets) {
      if (!t.judged && !t.isRelease && now >= t.time) press();
      if (t.time > now) break;
    }
    // tape: grab it 1 beat after the flag drops, let go after exactly the flag's length
    if (tapeState === 'ready' && currentScene === 'tape' && now >= beatToTime(tapeTarget!.flagBeat! + 1)) press();
    if (tapeState === 'running' && clock() - runStart >= tapeTarget!.len! * BEAT) release();
  }

  for (const t of targets) {
    // (tape flags are judged when you let go, not here)
    if (!t.judged && !t.isRelease && now - t.time > OK_WIN) onMiss(t);
    if (t.time - now > TAPE_PRESS_OK) break;
  }
  if (tapeState === 'running' && clock() - runStart > tapeTarget!.len! * BEAT + TAPE_HOLD_OK) {
    Tape.stop(); // way past the flag: the tape stops itself
  }
  if (tapeState === 'ready' && tapeTarget && !tapeTarget.judged && now >= tapeTarget.time) {
    onMiss(tapeTarget, 'MISSED'); // never pulled the tape for this flag
    tapeState = 'stopped';
  }

  // tape light: green while you can pull (flag is up), red otherwise
  if (currentScene === 'tape') {
    const go = tapeState === 'ready' || tapeState === 'running';
    lockLight.BackgroundColor3 = go ? [90, 230, 110] : [235, 60, 60];
  }
  if (tapeState === 'running') { // tape runs out while you hold
    tape.Size = [Math.min(((clock() - runStart) / BEAT) * TAPE_UNIT, 0.77), 0, TAPE_H, 0];
  }

  // nails ride the plank toward the hammer (and keep going after)
  for (let i = nails.length - 1; i >= 0; i--) {
    const n = nails[i];
    const x = NAIL_START_X + (beat - n.spawnBeat) * NAIL_SPEED;
    n.frame.Position = S(x, PLANK_TOP);
    if (x > 1.1) { n.frame.Destroy(); nails.splice(i, 1); }
  }

  // cans fall from the chute (big ones bounce once)
  for (let i = cans.length - 1; i >= 0; i--) {
    const c = cans[i];
    if (c.done) { cans.splice(i, 1); continue; }
    const a = beat - c.spawnBeat;
    let y;
    if (a <= 1) y = CHUTE_Y + (PAD_TOP - CHUTE_Y) * a * a;
    else if (c.big && a <= 2) y = PAD_TOP - 0.25 * 4 * (a - 1) * (2 - a);
    else y = PAD_TOP;
    c.frame.Position = S(PAD_X, y);
  }

  // bricks fly in an arc from the buddy's hand to their wall slot
  let nextBrick: any;
  for (let i = bricks.length - 1; i >= 0; i--) {
    const k = bricks[i];
    if (k.done) { bricks.splice(i, 1); continue; }
    const u = clamp((beat - k.cueBeat) / (k.landBeat - k.cueBeat), 0, 1);
    const p = wallSlotPos(k.slot);
    const arc = (k.heavy ? 0.45 : 0.3) * 4 * u * (1 - u);
    k.frame.Position = S(TOSS_FROM[0] + (p[0] - TOSS_FROM[0]) * u, TOSS_FROM[1] + (p[1] - TOSS_FROM[1]) * u - arc);
    k.frame.Rotation = (1 - u) * (k.heavy ? 360 : 540);
    if (!nextBrick || k.landBeat < nextBrick.landBeat) nextBrick = k;
  }
  // the trowel waits above the next brick's slot and taps down when you press
  if (nextBrick) trowelSlot = nextBrick.slot; // a brick is in the air: wait where it will land
  if (currentScene === 'brick') {
    const p = wallSlotPos(trowelSlot);
    const goal: [number, number] = [p[0] + 0.02, p[1] - 0.06];
    const k = 1 - Math.exp(-dt * 18);
    trowelAt = trowelAt ? [trowelAt[0] + (goal[0] - trowelAt[0]) * k, trowelAt[1] + (goal[1] - trowelAt[1]) * k] : goal;
    const dip = clamp((trowelDipUntil - clock()) / 0.15, 0, 1) * 0.035;
    trowel.Position = S(trowelAt[0], trowelAt[1] + dip);
  }

  // saw: the blade spins and the cut marks slide toward it
  if (currentScene === 'saw') sawBlade.Rotation += dt * 900;
  for (let i = marks.length - 1; i >= 0; i--) {
    const m = marks[i];
    const x = SAW_X + (m.beat - beat) * SAW_SPEED;
    m.frame.Position = S(x, SAW_PLANK_BOTTOM);
    if (x < -0.1) { m.frame.Destroy(); marks.splice(i, 1); }
  }

  if (beat >= END_BEAT) finish();
}

// ------------------------------------------------------------------ flow
function start() {
  unlockAudio();
  startScreen.Visible = false;
  results.Visible = false;
  tapCatcher.Visible = true;
  for (const f of [nailLive, paintLive, tapeLive, splatFolder, brickLive, wallFolder, sawLive, roofLive]) f.ClearAllChildren();
  stats = { perfect: 0, ok: 0, miss: 0, whiffs: 0 };
  for (const part of SCENE_NAMES) stats[part] = { score: 0, total: 0 };
  lockedUntil = 0;
  streak = 0; bestStreak = 0;
  nextCue = 0; lastBeat = -1;
  holding = false; tapeTarget = null; tapeState = 'locked';
  trowelSlot = 0; trowelAt = null;
  tape.Size = [0, 0, TAPE_H, 0];
  streakLabel.Text = '';
  banner.Position = S(0.5, -0.2);
  wipe.Position = S(-1.1, 0);
  showScene('nail');
  setMode(mode);
  buildChart();
  // dev testing: ?start=n skips straight to beat n (e.g. 72 = Measure Up on Easy)
  const skip = Number(params.get('start') ?? 0);
  if (skip > 0) {
    targets = targets.filter((t) => t.beat >= skip);
    while (cues[nextCue] && cues[nextCue].beat < skip) nextCue += 1;
    for (const [b, sc] of SCENE_TIMELINE) if (b <= skip) showScene(sc);
  }
  for (const t of targets) stats[t.part].total += 1;
  songStart = clock() + 0.3 - beatToTime(skip);
  playing = true;
}

const pct = (score: number, total: number) => Math.floor((Math.max(score, 0) / Math.max(total, 1)) * 100 + 0.5);

function finish() {
  playing = false;
  holding = false;
  tapCatcher.Visible = false;
  streakLabel.Text = '';
  let total = 0, score = 0;
  for (const part of SCENE_NAMES) { total += stats[part].total; score += Math.max(stats[part].score, 0); }
  const overall = pct(score, total);
  const rank = results.c('Rank'), comment = results.c('Comment');
  if (overall >= 85) {
    rank.Text = 'SUPERB!'; rank.TextColor3 = GOLD;
    comment.Text = 'Employee of the month. Maybe the year.';
    cueSfx('TaDa', 1);
  } else if (overall >= 60) {
    rank.Text = 'GOOD WORK'; rank.TextColor3 = [120, 200, 255];
    comment.Text = 'Solid shift. Clock in again tomorrow.';
  } else {
    rank.Text = 'TRY AGAIN'; rank.TextColor3 = [255, 110, 110];
    comment.Text = "Bent nails, paint everywhere... let's run it back.";
  }
  const P = (k: Part) => pct(stats[k].score, stats[k].total);
  results.c('Stats').Text =
    `<font size='34'>${overall}%</font>\nNail ${P('nail')}%  ·  Punch ${P('paint')}%  ·  Measure ${P('tape')}%\n` +
    `Bricks ${P('brick')}%  ·  Saw ${P('saw')}%  ·  Roof ${P('roof')}%\n` +
    `Perfect ${stats.perfect}  ·  Ok ${stats.ok}  ·  Miss ${stats.miss}  ·  Whiff ${stats.whiffs}\n` +
    `Best streak ${bestStreak}  ·  ${mode} mode`;
  results.Visible = true;
}

// difficulty picker on the start screen
const picker = startScreen.c('DifficultyPicker'), modeHint = startScreen.c('DifficultyHint');
function refreshPicker() {
  for (const name of MODE_ORDER) {
    const b = picker.c(name + 'Button');
    const on = name === mode;
    b.c<Modifier>('UIScale').Scale = on ? 1.12 : 0.88;
    b.BackgroundTransparency = on ? 0 : 0.5;
    b.TextTransparency = on ? 0 : 0.4;
    b.c<Modifier>('Border').Transparency = on ? 0 : 0.5;
  }
  modeHint.Text = `${MODES[mode].hint}  ·  ${MODES[mode].bpm} BPM`;
}
function pickMode(name: ModeName) {
  unlockAudio();
  if (name === mode) return;
  setMode(name);
  refreshPicker();
  play('Ding', name === 'Easy' ? 0.85 : name === 'Hard' ? 1.25 : 1, 0.3);
}
for (const name of MODE_ORDER) picker.c(name + 'Button').onActivated(() => pickMode(name));
refreshPicker();

startBtn.onActivated(start);
results.c('PlayAgainButton').onActivated(start);
results.c('TitleButton').onActivated(() => {
  results.Visible = false;
  startScreen.Visible = true;
});

// Space / Enter = the button (hold it for the tape). On the title: Space starts, arrows pick the difficulty.
addEventListener('keydown', (e) => {
  if (e.code === 'Space' || e.code === 'Enter' || e.code === 'ArrowLeft' || e.code === 'ArrowRight') e.preventDefault();
  if (e.repeat) return;
  if (startScreen.Visible) {
    if (e.code === 'Space' || e.code === 'Enter') start();
    else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
      const i = MODE_ORDER.indexOf(mode) + (e.code === 'ArrowLeft' ? -1 : 1);
      pickMode(MODE_ORDER[clamp(i, 0, 2)]);
    }
  } else if (e.code === 'Space' || e.code === 'Enter') press();
});
addEventListener('keyup', (e) => { if (e.code === 'Space' || e.code === 'Enter') release(); });
// mouse / touch anywhere on the stage while playing (TapCatcher)
const tapEl = tapCatcher.el!;
tapEl.addEventListener('pointerdown', (e) => { e.preventDefault(); if (e.button === 0) press(); });
addEventListener('pointerup', () => release());
addEventListener('pointercancel', () => release());
addEventListener('blur', () => release());

showScene('nail');
