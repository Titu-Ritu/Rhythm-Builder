// Renders StarterGui.RhythmWork (exported from Roblox Studio into layout.json by
// tools/export-layout.luau) as HTML, the way Roblox draws it:
//   UDim2 Position/Size, AnchorPoint, Rotation (children rotate with their parent), UIScale,
//   ZIndexBehavior = Global (every element is drawn in ONE flat layer, ordered by ZIndex),
//   UICorner, UIStroke (Border / Contextual), UIGradient, UIPadding, UIListLayout,
//   UIAspectRatioConstraint, UITextSizeConstraint, TextScaled, RichText <font size>.
// Objects are looked up by name like in Luau: gui.c('Stage').c('NailScene').
import layoutJson from './layout.json';

export type RGB = [number, number, number];
export type UD = [number, number, number, number]; // xScale, xOffset, yScale, yOffset
export const S = (x: number, y: number): UD => [x, 0, y, 0]; // UDim2.fromScale

interface Node {
  n: string; c: string; k?: Node[]; at?: Record<string, unknown>;
  pos?: UD; sz?: UD; ap?: [number, number]; bg?: RGB; bt?: number; rot?: number; vis?: boolean; z?: number; lo?: number; cd?: boolean;
  t?: string; tc?: RGB; tt?: number; f?: string; ts?: number; sc?: boolean; xa?: string; ya?: string; wr?: boolean; rt?: boolean; tst?: number; tsc?: RGB;
  cr?: UD; col?: RGB; th?: number; tr?: number; mode?: string; off?: boolean;
  ck?: [number, RGB][]; tk?: [number, number][];
  p?: number[]; dir?: string; pad?: [number, number]; ha?: string; va?: string;
  s?: number; ar?: number; aty?: string; dax?: string; mn?: number; mx?: number; min?: [number, number]; max?: [number, number];
}

const FONTS: Record<string, string> = {
  FredokaOne: "'Fredoka One', 'Apple Color Emoji', 'Segoe UI Emoji', system-ui, sans-serif",
  Legacy: "Arial, 'Apple Color Emoji', 'Segoe UI Emoji', sans-serif",
};
const rgba = (c: RGB, a: number) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${Math.max(0, Math.min(1, a))})`;
const isText = (c: string) => c === 'TextLabel' || c === 'TextButton';

// ------------------------------------------------------------------ base instance
export class Inst {
  Name: string;
  readonly ClassName: string;
  parent: Inst | null = null;
  readonly children: Inst[] = [];
  readonly node: Node;
  destroyed = false;
  constructor(node: Node) { this.node = node; this.Name = node.n; this.ClassName = node.c; }

  /** FindFirstChild that throws (Luau's `x.Name`) */
  c<T extends Inst = Gui>(name: string): T {
    const ch = this.children.find((x) => x.Name === name);
    if (!ch) throw new Error(`${this.Name} has no child ${name}`);
    return ch as T;
  }
  get Parent() { return this.parent; }
  set Parent(p: Inst | null) {
    if (this.parent) { const i = this.parent.children.indexOf(this); if (i >= 0) this.parent.children.splice(i, 1); this.parent.changed(); }
    this.parent = p;
    if (p) { p.children.push(this); p.changed(); }
  }
  GetChildren() { return [...this.children]; }
  GetDescendants(): Inst[] { return this.children.flatMap((ch) => [ch, ...ch.GetDescendants()]); }
  GetAttribute(k: string): unknown { return this.node.at?.[k]; }
  Destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const ch of [...this.children]) ch.Destroy();
    this.Parent = null;
    this.dispose();
  }
  ClearAllChildren() { for (const ch of [...this.children]) ch.Destroy(); }
  Clone(): Inst { return build(this.node); }
  /** something about this object (or a modifier on it) changed */
  changed() { this.parent?.changed(); }
  protected dispose() {}
}

// ------------------------------------------------------------------ modifiers (UIScale, UIStroke, ...)
export class Modifier extends Inst {
  // UIScale
  private _scale: number;
  // UIStroke
  private _color: RGB; private _tr: number;
  constructor(node: Node) {
    super(node);
    this._scale = node.s ?? 1;
    this._color = node.col ?? [0, 0, 0];
    this._tr = node.tr ?? 0;
  }
  get Scale() { return this._scale; }
  set Scale(v: number) { this._scale = v; this.parent?.changed(); }
  get Color() { return this._color; }
  set Color(v: RGB) { this._color = [...v] as RGB; this.parent?.changed(); }
  get Transparency() { return this._tr; }
  set Transparency(v: number) { this._tr = v; this.parent?.changed(); }
}

// ------------------------------------------------------------------ GuiObjects (Frame, TextLabel, TextButton) + Folder/ScreenGui
const layer = document.getElementById('gui')!;
let dfsOrder = 0;
let frame = 0;

export class Gui extends Inst {
  Position: UD; Size: UD; AnchorPoint: [number, number]; Rotation: number; Visible: boolean; ZIndex: number;
  BackgroundColor3: RGB; BackgroundTransparency: number;
  Text: string; TextColor3: RGB; TextTransparency: number;
  readonly el: HTMLDivElement | null = null;
  private span: HTMLSpanElement | null = null;
  private last: Record<string, string> = {};
  private fitKey = '';
  private paintedFrame = -1;
  /** extra scale applied on top of UIScale (used to shrink fixed-pixel panels on small screens) */
  extraScale = 1;
  // computed every frame
  AbsoluteSize: [number, number] = [0, 0];

  constructor(node: Node) {
    super(node);
    this.Position = [...(node.pos ?? [0, 0, 0, 0])] as UD;
    this.Size = [...(node.sz ?? [1, 0, 1, 0])] as UD;
    this.AnchorPoint = [...(node.ap ?? [0, 0])] as [number, number];
    this.Rotation = node.rot ?? 0;
    this.Visible = node.vis !== false;
    this.ZIndex = node.z ?? 1;
    this.BackgroundColor3 = [...(node.bg ?? [255, 255, 255])] as RGB;
    this.BackgroundTransparency = node.bt ?? 0;
    this.Text = node.t ?? '';
    this.TextColor3 = [...(node.tc ?? [0, 0, 0])] as RGB;
    this.TextTransparency = node.tt ?? 0;
    if (node.c === 'Frame' || isText(node.c)) {
      const el = document.createElement('div');
      el.className = 'g';
      el.style.display = 'none';
      if (node.c === 'TextButton') el.classList.add('btn');
      if (isText(node.c)) {
        const box = document.createElement('div');
        box.className = 'txt';
        const xa = node.xa ?? 'Center', ya = node.ya ?? 'Center';
        box.style.justifyContent = xa === 'Left' ? 'flex-start' : xa === 'Right' ? 'flex-end' : 'center';
        box.style.alignItems = ya === 'Top' ? 'flex-start' : ya === 'Bottom' ? 'flex-end' : 'center';
        box.style.textAlign = xa.toLowerCase();
        box.style.fontFamily = FONTS[node.f ?? 'Legacy'] ?? FONTS.Legacy;
        box.style.whiteSpace = node.wr ? 'pre-wrap' : 'pre';
        const span = document.createElement('span');
        box.appendChild(span);
        el.appendChild(box);
        this.span = span;
      }
      layer.appendChild(el);
      this.el = el;
    }
  }
  protected dispose() { this.el?.remove(); }
  mod(name: string) { return this.c<Modifier>(name); }
  private mods(cls: string) { return this.children.filter((x) => x.ClassName === cls) as Modifier[]; }
  private modNode(cls: string) { return this.children.find((x) => x.ClassName === cls)?.node; }

  /** on/off for clicks (TextButton.Activated) */
  onActivated(fn: () => void) { this.el?.addEventListener('click', (e) => { e.preventDefault(); fn(); }); }

  // ---------------------------------------------------------------- layout + paint (called every frame from the root)
  layout(pw: number, ph: number, M: number[], listPos?: [number, number]) {
    if (this.ClassName === 'Folder' || this.ClassName === 'ScreenGui') {
      for (const ch of this.children) if (ch instanceof Gui) ch.layout(pw, ph, M);
      return;
    }
    if (!this.Visible) return;
    let W = this.Size[0] * pw + this.Size[1], H = this.Size[2] * ph + this.Size[3];
    const ar = this.modNode('UIAspectRatioConstraint');
    if (ar && ar.ar && H > 0) { if (W / H > ar.ar) W = H * ar.ar; else H = W / ar.ar; }
    W = Math.max(W, 0); H = Math.max(H, 0);
    this.AbsoluteSize = [W, H];
    const [X, Y] = listPos ?? [this.Position[0] * pw + this.Position[1], this.Position[2] * ph + this.Position[3]];
    const sc = this.mods('UIScale').reduce((a, m) => a * m.Scale, 1) * this.extraScale;
    const [ax, ay] = listPos ? [0, 0] : this.AnchorPoint;
    // local = T(X,Y) S(sc) T(-ax W, -ay H) [rotate about the center]
    const r = (this.Rotation * Math.PI) / 180, cos = Math.cos(r), sin = Math.sin(r);
    const cx = W / 2, cy = H / 2;
    // rotation about center, then translate by -anchor, scale, translate to position
    const ox = -ax * W + cx - (cos * cx - sin * cy), oy = -ay * H + cy - (sin * cx + cos * cy);
    const L = [sc * cos, sc * sin, -sc * sin, sc * cos, X + sc * ox, Y + sc * oy];
    const G = mul(M, L);
    this.paint(W, H, G);

    // children: inside UIPadding, maybe in a UIListLayout
    const p = this.modNode('UIPadding')?.p ?? [0, 0, 0, 0, 0, 0, 0, 0];
    const pt = p[0] * H + p[1], pr = p[2] * W + p[3], pb = p[4] * H + p[5], pl = p[6] * W + p[7];
    const cw = W - pl - pr, chh = H - pt - pb;
    const CM = mul(G, [1, 0, 0, 1, pl, pt]);
    const list = this.modNode('UIListLayout');
    if (list) {
      const kids = (this.children.filter((x) => x instanceof Gui && x.Visible) as Gui[]).sort((a, b) => (a.node.lo ?? 0) - (b.node.lo ?? 0));
      const horiz = list.dir === 'Horizontal';
      const gap = horiz ? list.pad![0] * cw + list.pad![1] : list.pad![0] * chh + list.pad![1];
      const sizes = kids.map((k) => {
        let w = k.Size[0] * cw + k.Size[1], h = k.Size[2] * chh + k.Size[3];
        const a = k.modNode('UIAspectRatioConstraint');
        if (a?.ar && h > 0) { if (w / h > a.ar) w = h * a.ar; else h = w / a.ar; }
        return [w, h];
      });
      const total = sizes.reduce((a, s) => a + (horiz ? s[0] : s[1]), 0) + gap * Math.max(kids.length - 1, 0);
      const main = horiz ? cw : chh;
      const al = horiz ? list.ha : list.va;
      let at = al === 'Center' ? (main - total) / 2 : al === 'Right' || al === 'Bottom' ? main - total : 0;
      kids.forEach((k, i) => {
        const [w, h] = sizes[i];
        const cross = horiz ? chh - h : cw - w;
        const ca = horiz ? list.va : list.ha;
        const off = ca === 'Center' ? cross / 2 : ca === 'Right' || ca === 'Bottom' ? cross : 0;
        // UIScale on a list item scales about its center in Roblox lists; place by the center
        k.layoutListed(cw, chh, CM, horiz ? [at, off] : [off, at], [w, h]);
        at += (horiz ? w : h) + gap;
      });
      for (const ch of this.children) if (ch instanceof Gui && ch.ClassName === 'Folder') ch.layout(cw, chh, CM);
    } else {
      for (const ch of this.children) if (ch instanceof Gui) ch.layout(cw, chh, CM);
    }
  }
  private layoutListed(pw: number, ph: number, M: number[], at: [number, number], size: [number, number]) {
    // list items scale around their own center (keeps the row centered when one button grows)
    const sc = this.mods('UIScale').reduce((a, m) => a * m.Scale, 1);
    const [w, h] = size;
    const pos: [number, number] = [at[0] + (w - w * sc) / 2, at[1] + (h - h * sc) / 2];
    this.layout(pw, ph, M, pos);
  }

  private paint(W: number, H: number, G: number[]) {
    const el = this.el;
    if (!el) return;
    this.paintedFrame = frame;
    const st = el.style;
    const set = (k: string, v: string) => { if (this.last[k] !== v) { this.last[k] = v; (st as any)[k] = v; } };
    set('display', '');
    set('width', `${W}px`);
    set('height', `${H}px`);
    set('transform', `matrix(${G.map((v) => v.toFixed(4)).join(',')})`);
    set('zIndex', String(this.ZIndex * 2000 + (dfsOrder++ % 2000)));
    // corners
    const cr = this.modNode('UICorner')?.cr;
    set('borderRadius', cr ? `${Math.min(cr[0] * Math.min(W, H) + cr[1], Math.min(W, H) / 2)}px` : '0');
    // background (+ gradient, which multiplies the background colour)
    const a = 1 - this.BackgroundTransparency;
    const grad = this.modNode('UIGradient');
    let bg = 'transparent';
    if (a > 0.001) {
      if (grad) {
        const stops = grad.ck!.map(([t, c]) => {
          const tr = sampleNum(grad.tk!, t);
          const col: RGB = [this.BackgroundColor3[0] * c[0] / 255, this.BackgroundColor3[1] * c[1] / 255, this.BackgroundColor3[2] * c[2] / 255];
          return `${rgba(col, a * (1 - tr))} ${t * 100}%`;
        });
        bg = `linear-gradient(${90 + (grad.rot ?? 0)}deg, ${stops.join(', ')})`;
      } else bg = rgba(this.BackgroundColor3, a);
    }
    set('background', bg);
    // strokes: Border strokes outline the box; Contextual strokes outline the TEXT on text objects
    let shadow = '', textStroke = '';
    for (const m of this.mods('UIStroke')) {
      if (m.node.off) continue;
      const th = m.node.th ?? 1;
      const col = rgba(m.Color, 1 - m.Transparency);
      if (m.node.mode === 'Contextual' && isText(this.ClassName)) textStroke = `${th * 2}px ${col}`;
      else shadow = `0 0 0 ${th}px ${col}`;
    }
    if (!textStroke && this.node.tst !== undefined) textStroke = `${2}px ${rgba(this.node.tsc ?? [0, 0, 0], (1 - this.node.tst) * (1 - this.TextTransparency))}`;
    set('boxShadow', shadow);
    // text
    if (this.span) {
      const sp = this.span.style;
      const tset = (k: string, v: string) => { if (this.last['t' + k] !== v) { this.last['t' + k] = v; (sp as any)[k] = v; } };
      tset('color', rgba(this.TextColor3, 1 - this.TextTransparency));
      tset('webkitTextStroke', textStroke || '0');
      const key = `${this.Text}|${W | 0}|${H | 0}`;
      if (key !== this.fitKey) {
        this.fitKey = key;
        if (this.node.rt) this.span.innerHTML = richText(this.Text);
        else this.span.textContent = this.Text;
        this.fit(W, H);
      }
    }
  }
  /** TextScaled: the biggest size (max 100, or the UITextSizeConstraint) that fits the box */
  private fit(W: number, H: number) {
    const sp = this.span!;
    if (!this.node.sc) { sp.style.fontSize = `${this.node.ts ?? 14}px`; return; }
    const tsc = this.modNode('UITextSizeConstraint');
    let lo = tsc?.mn ?? 1, hi = Math.min(100, tsc?.mx ?? 100);
    if (!this.Text || W <= 0 || H <= 0) return;
    const fits = (px: number) => { sp.style.fontSize = `${px}px`; return sp.offsetWidth <= W + 0.5 && sp.offsetHeight <= H + 0.5; };
    if (fits(hi)) return;
    while (hi - lo > 0.5) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
    sp.style.fontSize = `${Math.floor(lo)}px`;
  }
  /** hide this element when it was not drawn this frame */
  hideIfStale(f: number) {
    if (this.el && this.paintedFrame !== f && this.last.display !== 'none') { this.last.display = 'none'; this.el.style.display = 'none'; }
  }
}

function sampleNum(keys: [number, number][], t: number) {
  for (let i = 1; i < keys.length; i++) {
    const [t0, v0] = keys[i - 1], [t1, v1] = keys[i];
    if (t <= t1) return v0 + (v1 - v0) * ((t - t0) / Math.max(t1 - t0, 1e-6));
  }
  return keys[keys.length - 1][1];
}
// affine 2D: [a b c d e f] = | a c e | | b d f |
function mul(A: number[], B: number[]) {
  return [
    A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1],
    A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3],
    A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5],
  ];
}
function esc(s: string) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
/** the RichText the game uses: <font size='N'>...</font> */
function richText(s: string) {
  return esc(s).replace(/&lt;font size='(\d+)'&gt;(.*?)&lt;\/font&gt;/g, (_, n, inner) => `<span style="font-size:${n}px">${inner}</span>`);
}

function build(node: Node): Inst {
  const isGui = node.c === 'Frame' || isText(node.c) || node.c === 'Folder' || node.c === 'ScreenGui';
  const o: Inst = isGui ? new Gui(node) : new Modifier(node);
  for (const k of node.k ?? []) build(k).Parent = o;
  return o;
}

// ------------------------------------------------------------------ the ScreenGui
export const gui = build(layoutJson as unknown as Node) as Gui;
export function renderGui() {
  dfsOrder = 0;
  frame++;
  const W = innerWidth, H = innerHeight;
  gui.AbsoluteSize = [W, H];
  gui.layout(W, H, [1, 0, 0, 1, 0, 0]);
  // anything still showing that wasn't drawn this frame (hidden, or inside something hidden) goes away
  const sweep = (g: Gui) => {
    g.hideIfStale(frame);
    for (const ch of g.children) if (ch instanceof Gui) sweep(ch);
  };
  sweep(gui);
}
