// 遊ぶ面の中身：パドル（大きなおもち）、白玉、もちブロック、おたすけもち。動きと当たり判定（xz の平面の 2D）。
// 出来事は hooks で Game に知らせる（得点、白玉が全部落ちた、全部くずした、おたすけもちを取った）。
import * as THREE from 'three';
import { F } from './Board.js';
import { SoftGroup } from './mochi/SoftGroup.js';
import { mochiGeometry } from './mochi/shape.js';
import { createMochiMaterial } from './mochi/material.js';
import { BLOCKS, ITEMS, stageOf } from './stages.js';
import { t } from '../core/i18n.js';
import { clamp, damp } from '../core/math.js';

const COLS = 9;
const CELL = (F.xMax - F.xMin) / COLS;
const BW = 1.22, BD = 0.66, BH = 0.5;
const HX = BW / 2 - 0.02, HZ = BD / 2 - 0.02, RC = 0.2;  // 当たりの形（角の丸い四角）
const ROW0 = -6.1, ROWSTEP = 0.8;
export const BALL_R = 0.27;
const PADDLE_W = 2.5, PADDLE_D = 0.74, PADDLE_H = 0.5;
const PR = PADDLE_D / 2;      // パドルの当たり：両はしが丸い棒（半径）
const SINK = 0.055;           // パドルに沈む時間（ぼよん）
const MAX_BALLS = 9;
const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28, 31];
const BALL_COLOR = '#fffdf8';
const PADDLE_COLOR = '#fff8ee';
const STICKY_COLOR = '#e4f2cf';

const pick = (s) => { const a = s.split(','); return a[(Math.random() * a.length) | 0]; };

export class Arena {
  constructor(scene, { audio, effects, board, hooks }) {
    Object.assign(this, { scene, audio, effects, board, hooks });
    this.time = 0;

    // ブロック（やわらかいもち／かちかちの切りもち）
    const blockMat = createMochiMaterial({ face: { cx: 0, cz: 0.03, scale: 0.4, minY: BH * 0.62 }, glow: 0.05, rim: 0.2, dust: 0.025 });
    this.soft = new SoftGroup(mochiGeometry({ w: BW, h: BH, d: BD, p: 2.7, flat: 0.5, spread: 0.12, ws: 36, hs: 22 }), blockMat, 81, { name: 'blocks' });
    const hardMat = createMochiMaterial({ face: { cx: 0, cz: 0.03, scale: 0.4, minY: BH * 0.82 * 0.6 }, glow: 0.03, rim: 0.14, dust: 0.06, roughness: 0.75 });
    this.hard = new SoftGroup(mochiGeometry({ w: BW, h: BH * 0.82, d: BD, p: 5.5, flat: 0.62, spread: 0.04, ws: 36, hs: 22 }), hardMat, 40, { name: 'hardBlocks' });
    for (const g of [this.soft, this.hard]) scene.add(g.mesh);

    // パドル（顔のある大きなおもち）
    const padMat = createMochiMaterial({ face: { cx: 0, cz: 0.05, scale: 0.6, minY: PADDLE_H * 0.6 }, glow: 0.12, rim: 0.24 });
    this.paddleGroup = new SoftGroup(mochiGeometry({ w: PADDLE_W, h: PADDLE_H, d: PADDLE_D, p: 2.3, flat: 0.5, spread: 0.1, ws: 64, hs: 24 }), padMat, 1, { name: 'paddle' });
    scene.add(this.paddleGroup.mesh);
    const pb = this.paddleGroup.take();
    pb.color.set(PADDLE_COLOR);
    pb.fK = 4; pb.zK = 0.22; pb.fD = 6; pb.zD = 0.5;
    pb.z = F.paddleZ;
    this.paddle = { body: pb, x: 0, vx: 0, kv: 0 };

    // 白玉
    const ballMat = createMochiMaterial({ glow: 0.14, rim: 0.28, dust: 0.02 });
    this.ballGroup = new SoftGroup(mochiGeometry({ w: BALL_R * 2, h: BALL_R * 1.9, d: BALL_R * 2, p: 2, flat: 0.86, spread: 0.03, ws: 24, hs: 16 }), ballMat, 12, { name: 'balls' });
    scene.add(this.ballGroup.mesh);
    this.balls = [];

    // おたすけもち（ぴょこぴょこ落ちてくる小さなもち＋名札）
    const itemMat = createMochiMaterial({ face: { cx: 0, cz: 0.04, scale: 0.2, minY: 0.26 }, glow: 0.14, rim: 0.26 });
    this.itemGroup = new SoftGroup(mochiGeometry({ w: 0.66, h: 0.5, d: 0.58, p: 2.2, dome: 0.12 }), itemMat, 8, { name: 'items' });
    scene.add(this.itemGroup.mesh);
    this.items = [];
    this.itemTex = {};
    this.refreshLabels();

    this.blocks = [];
    this.ripples = [];
    this.power = { wide: 0, sticky: 0, slow: 0 };
    this.stage = 1;
    this.idle = false;
    this.cleared = false;
  }

  // ------------------------------------------------------------ 組み立て
  newGame() {
    this.clearBalls();
    this.clearItems();
    this.power = { wide: 0, sticky: 0, slow: 0 };
    const b = this.paddle.body;
    b.stT = 1; b.settle();
    b.color.set(PADDLE_COLOR);
    this.paddle.x = 0; this.paddle.vx = 0; this.paddle.kv = 0;
    this.paddleHits = 0;
    this.idle = false;
    b.exprBase = b.expr = 1;
  }

  /** タイトルの間：パドルは眠り、ブロックはときどきつつかれて揺れる。 */
  titleMode() {
    this.idle = true;
    const b = this.paddle.body;
    b.exprBase = b.expr = 3;
    this.pokeT = 0.8;
  }

  loadStage(n, { drop = true } = {}) {
    for (const bl of this.blocks) bl.body.on = false;
    this.blocks = [];
    this.ripples = [];
    this.clearItems();
    this.stage = n;
    this.cleared = false;
    const { rows, loop } = stageOf(n);
    this.baseSpeed = 8.3 + Math.min(n - 1, 7) * 0.2 + loop * 0.8;
    this.paddleHits = 0;
    rows.forEach((row, r) => {
      [...row].forEach((ch, c) => {
        const def = BLOCKS[ch];
        if (!def) return;
        const group = def.hard ? this.hard : this.soft;
        const body = group.take();
        if (!body) return;
        const x = F.xMin + CELL * (c + 0.5), z = ROW0 + r * ROWSTEP;
        body.x = x; body.z = z;
        body.color.set(def.color);
        body.exprBase = body.expr = def.hard ? 3 : 1;
        body.fK = def.hard ? 5.5 : 4.4 + Math.random() * 0.4;
        body.zK = def.hard ? 0.3 : 0.2;
        const bl = { body, group, ch, def, hp: def.hp, x, z, alive: true, dying: 0, landed: !drop, y: 0, vy: 0, delay: 0 };
        if (drop) {
          bl.y = 3.6 + r * 0.35 + Math.random() * 0.9;
          bl.delay = r * 0.06 + Math.abs(c - 4) * 0.035 + Math.random() * 0.05;
          body.y = bl.y;
        }
        this.blocks.push(bl);
      });
    });
  }

  clearBalls() {
    for (const b of this.balls) b.body.on = false;
    this.balls = [];
  }

  clearItems() {
    for (const it of this.items) { it.body.on = false; this.scene.remove(it.sprite); }
    this.items = [];
  }

  /** おたすけもちの名札（言語を変えたら作り直す）。 */
  refreshLabels() {
    for (const [type, def] of Object.entries(ITEMS)) {
      const tex = this.itemTex[type] || (this.itemTex[type] = new THREE.CanvasTexture(document.createElement('canvas')));
      drawLabel(tex.image, t('item.' + type), def.color);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
    }
  }

  // ------------------------------------------------------------ 白玉
  newBall() {
    if (this.balls.length >= MAX_BALLS) return null;
    const body = this.ballGroup.take();
    if (!body) return null;
    body.color.set(BALL_COLOR);
    body.exprBase = body.expr = 0;
    body.fK = 6; body.zK = 0.25;
    body.mat = new THREE.Matrix4();
    const ball = { body, x: 0, y: 0, z: 0, vx: 0, vz: 0, vy: 0, held: false, off: 0, holdT: 0, sink: 0, svx: 0, svz: 0, falling: false, landT: -1, combo: 0, pos: new THREE.Vector3() };
    this.balls.push(ball);
    return ball;
  }

  /** パドルの上に白玉を 1 つのせる（発射を待つ）。 */
  serve() {
    const ball = this.newBall();
    if (!ball) return;
    ball.held = true;
    ball.off = 0;
    ball.serve = true;
    ball.x = this.paddle.x;
    ball.z = F.paddleZ - PR - BALL_R + 0.02;
    ball.body.bounce(0.3);
    this.audio.sfx('pop', { pitch: 1.3 });
  }

  get heldCount() { return this.balls.filter((b) => b.held).length; }

  ballSpeed() {
    const s = Math.min(this.baseSpeed + this.paddleHits * 0.07, this.baseSpeed + 4.5);
    return s * (this.power.slow > 0 ? 0.74 : 1);
  }

  /** 持っている白玉を放つ。 */
  launch() {
    const P = this.paddle;
    let any = false;
    for (const ball of this.balls) {
      if (!ball.held) continue;
      any = true;
      const sp = this.ballSpeed();
      let ang;
      if (ball.serve) {
        ang = clamp(P.vx * 0.025, -0.55, 0.55);
        if (Math.abs(ang) < 0.06) ang = (Math.random() < 0.5 ? -1 : 1) * (0.12 + Math.random() * 0.15);
      } else ang = clamp(ball.off / (this.paddleHalf() + BALL_R * 0.5), -1, 1) * 1.0;
      ball.vx = Math.sin(ang) * sp;
      ball.vz = -Math.cos(ang) * sp;
      ball.held = false;
      ball.serve = false;
      ball.combo = 0;
      ball.body.poke(0, 1, -0.25);
      // パドルから白玉へ、もちが伸びて切れる
      const off = ball.off;
      const ap = new THREE.Vector3();
      this.effects.stretch(
        () => ap.set(this.paddle.x + off, PADDLE_H * 0.55, F.paddleZ - PR * 0.45),
        () => ball.pos.set(ball.x, BALL_R * 0.9, ball.z),
        { color: '#fffaf1', r: 0.12, len: 1.7, time: 0.4, onSnap: (p) => this.snapAt(p, 1.25) },
      );
      this.paddle.body.poke(0, -1, -0.18, 0.08, off, PADDLE_H * 0.5, -PR * 0.6, 0.45);
    }
    if (any) {
      this.audio.sfx('launch');
      this.paddle.body.face(5, 0.4);
    }
    return any;
  }

  snapAt(p, pitch = 1) {
    this.audio.sfx('snap', { pitch });
    this.effects.pop(pick(t('onoma.snap')), p.x, p.y + 0.3, p.z, { color: '#f08aa0', size: 0.8, life: 0.55 });
  }

  paddleHalf() { return (PADDLE_W / 2) * Math.max(0.8, this.paddle.body.stretch); }

  // ------------------------------------------------------------ 1 コマ
  /** ctl：{ abs（パドルを向かわせる x。null ならなし）, vel（-1〜1）, launch } */
  step(dt, ctl = {}) {
    this.time += dt;
    this.updatePaddle(dt, ctl);
    if (ctl.launch) this.launch();
    this.updatePowers(dt);
    this.updateBlocks(dt);
    this.updateBalls(dt);
    this.updateItems(dt);
    this.soft.update(dt);
    this.hard.update(dt);
    this.paddleGroup.update(dt);
    this.ballGroup.update(dt);
    this.itemGroup.update(dt);
  }

  updatePaddle(dt, ctl) {
    const P = this.paddle, b = P.body;
    const lim = F.xMax - this.paddleHalf() + 0.04;
    let nx = P.x;
    if (ctl.abs != null && Number.isFinite(ctl.abs)) {
      nx = P.x + (clamp(ctl.abs, -lim, lim) - P.x) * (1 - Math.exp(-26 * dt));
      P.kv = 0;
    } else {
      P.kv = damp(P.kv, (ctl.vel || 0) * 16, 18, dt);
      nx = P.x + P.kv * dt;
    }
    if (nx <= -lim || nx >= lim) P.kv = 0;
    nx = clamp(nx, -lim, lim);
    P.vx = dt > 0 ? (nx - P.x) / dt : 0;
    P.x = nx;
    b.x = P.x;
    b.z = F.paddleZ;
    b.shxT = clamp(-P.vx * 0.016, -0.42, 0.42);
    if (this.idle) b.shxT = Math.sin(this.time * 0.9) * 0.05;
  }

  updatePowers(dt) {
    const pw = this.power, b = this.paddle.body;
    if (pw.wide > 0) { pw.wide -= dt; if (pw.wide <= 0) { pw.wide = 0; b.stT = 1; this.audio.sfx('shrink'); } }
    if (pw.sticky > 0) {
      pw.sticky -= dt;
      if (pw.sticky <= 0) {
        pw.sticky = 0;
        b.color.set(PADDLE_COLOR);
        b.exprBase = 1;
        if (this.balls.some((x) => x.held && !x.serve)) this.launch();
      }
    }
    if (pw.slow > 0) { pw.slow -= dt; if (pw.slow <= 0) pw.slow = 0; }
  }

  // ------------------------------------------------------------ ブロック
  updateBlocks(dt) {
    // 落ちてくる（ステージのはじめ）
    for (const bl of this.blocks) {
      if (bl.landed || !bl.alive) continue;
      if (bl.delay > 0) { bl.delay -= dt; continue; }
      bl.vy -= 42 * dt;
      bl.y += bl.vy * dt;
      if (bl.y <= 0) {
        bl.y = 0;
        bl.landed = true;
        bl.body.bounce(clamp(-bl.vy * 0.026, 0.15, 0.42));
        this.audio.sfx('drop', { pitch: 0.85 + Math.random() * 0.4, minGap: 0.045 });
        if (Math.random() < 0.3) this.effects.puff(bl.x, 0.05, bl.z, 3, { spread: 0.8 });
      }
      bl.body.y = bl.y;
    }
    // 揺れが伝わる
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.t -= dt;
      if (r.t > 0) continue;
      this.ripples.splice(i, 1);
      if (!r.bl.alive || r.bl.dying) continue;
      r.bl.body.poke(r.nx, r.nz, r.amt);
      if (r.face && !r.bl.def.hard) r.bl.body.face(4, 0.7);
    }
    // くずれていく
    for (const bl of this.blocks) {
      if (!bl.alive || !bl.dying) continue;
      bl.dying -= dt;
      if (bl.dying > 0) continue;
      bl.dying = 0;
      bl.alive = false;
      bl.body.on = false;
      const big = !!bl.def.hard;
      this.effects.burst(bl.x, 0.25, bl.z, bl.def.color, big ? 11 : 7, { power: big ? 1.2 : 1, size: big ? 1.1 : 1 });
      this.effects.puff(bl.x, 0.25, bl.z, big ? 16 : 10, { spread: 1 });
      this.audio.sfx('pop', { pitch: big ? 0.8 : 0.95 + Math.random() * 0.2 });
      if (Math.random() < (big ? 0.34 : 0.13)) this.spawnItem(bl.x, bl.z);
    }
    if (!this.cleared && this.blocks.length && this.blocks.every((b) => !b.alive)) {
      this.cleared = true;
      this.hooks.cleared?.();
    }
    // タイトルの間：ときどきつつく
    if (this.idle) {
      this.pokeT -= dt;
      if (this.pokeT <= 0) {
        this.pokeT = 0.6 + Math.random() * 1.4;
        const live = this.blocks.filter((b) => b.alive);
        const bl = live[(Math.random() * live.length) | 0];
        if (bl) { const a = Math.random() * Math.PI * 2; bl.body.poke(Math.cos(a), Math.sin(a), 0.1); if (Math.random() < 0.4) bl.body.face(5, 0.9); }
      }
    }
  }

  hitBlock(bl, ball, nx, nz) {
    const b = bl.body;
    ball.combo++;
    const cx = clamp(ball.x - bl.x, -HX, HX), cz = clamp(ball.z - bl.z, -HZ, HZ);
    b.poke(nx, nz, 0.17, 0.12, cx, BH * 0.55, cz, 0.3);
    b.flash = 0.55;
    ball.body.poke(nx, nz, 0.22);
    const semi = PENTA[Math.min(ball.combo - 1, PENTA.length - 1)];
    const pitch = Math.pow(2, semi / 12);
    bl.hp--;
    if (bl.hp > 0) {
      // かちかちの切りもち：ふくらむ
      const step = bl.def.hp - bl.hp;
      b.swT = 0.1 * step;
      b.exprBase = bl.hp === 1 ? 2 : 4;
      b.expr = b.exprBase;
      this.audio.sfx('tok', { pitch: 0.9 + step * 0.12 });
      this.audio.sfx('swell', { pitch: 0.9 + step * 0.15 });
      this.effects.pop(pick(t(step === 1 ? 'onoma.hard' : 'onoma.swell')), bl.x, 0.9, bl.z, { color: '#c99a4a', size: 0.9 });
      this.hooks.score?.(5, bl.x, bl.z, ball.combo);
      return;
    }
    // くずれる：つぶれて、伸びて、ぽんっ
    bl.dying = 0.085;
    b.face(2, 1);
    b.bounce(0.32);
    b.poke(nx, nz, 0.25);
    this.audio.sfx('squish', { pitch });
    const pts = bl.def.score * Math.min(ball.combo, 12);
    this.hooks.score?.(pts, bl.x, bl.z, ball.combo);
    this.effects.pop(pick(t('onoma.hit')), bl.x, 0.95, bl.z, { color: popColor(bl.def.color), size: 0.85 + Math.min(ball.combo, 8) * 0.06 });
    if (ball.combo >= 3) this.effects.pop(t('onoma.combo', { n: ball.combo }), ball.x, 1.5, ball.z, { color: '#ff8a5c', size: 0.6 + Math.min(ball.combo, 10) * 0.03, life: 0.9 });
    // もちの糸：ブロックのあった所から白玉へ
    const anchor = new THREE.Vector3(bl.x + cx * 0.6, BH * 0.5, bl.z + cz * 0.6);
    this.effects.stretch(() => anchor, () => ball.pos.set(ball.x, BALL_R * 0.9, ball.z),
      { color: bl.def.color, r: 0.1, len: 1.15, time: 0.22, onSnap: () => this.audio.sfx('snap', { pitch: 1.4, vel: 0.5 }) });
    // まわりのもちに揺れが伝わる
    for (const o of this.blocks) {
      if (o === bl || !o.alive || o.dying || !o.landed) continue;
      const dx = o.x - bl.x, dz = o.z - bl.z;
      const d = Math.hypot(dx, dz);
      if (d > 2.6) continue;
      this.ripples.push({ bl: o, t: d * 0.05, nx: dx / d, nz: dz / d, amt: 0.14 * (1 - d / 2.9), face: d < 1.5 && Math.random() < 0.6 });
    }
  }

  // ------------------------------------------------------------ 白玉の動き
  updateBalls(dt) {
    const P = this.paddle;
    for (const ball of this.balls) {
      if (ball.held) {
        const half = this.paddleHalf();
        ball.off = clamp(ball.off, -half + 0.2, half - 0.2);
        ball.x = P.x + ball.off;
        ball.z = F.paddleZ - PR - BALL_R + (ball.serve ? 0.02 : 0.12);
        ball.holdT += dt;
        if (!ball.serve && ball.holdT > 2.6) this.launch();
      } else if (ball.sink > 0) {
        ball.sink -= dt;
        ball.x = P.x + ball.off;
        ball.z = F.paddleZ - PR - BALL_R + 0.11;
        if (ball.sink <= 0) { ball.vx = ball.svx; ball.vz = ball.svz; ball.sink = 0; }
      } else if (ball.falling) {
        if (ball.landT < 0) {
          ball.vy -= 30 * dt;
          ball.y += ball.vy * dt;
          ball.x += ball.vx * dt * 0.45;
          ball.z += ball.vz * dt * 0.45;
          if (ball.y <= -0.36) {
            ball.y = -0.36;
            ball.landT = 0;
            ball.body.bounce(0.45);
            this.audio.sfx('splat');
            this.effects.puff(ball.x, -0.3, ball.z, 8, { spread: 0.7 });
            this.effects.pop(pick(t('onoma.splat')), ball.x, 0.9, ball.z - 0.9, { color: '#9aa3b8', size: 0.85 });
          }
        } else {
          ball.landT += dt;
          if (ball.landT > 0.5) ball.dead = true;
        }
      } else {
        const sp = Math.hypot(ball.vx, ball.vz);
        const n = Math.max(1, Math.ceil((sp * dt) / 0.09));
        const h = dt / n;
        for (let s = 0; s < n; s++) {
          ball.x += ball.vx * h;
          ball.z += ball.vz * h;
          this.collideWalls(ball);
          if (this.collideBlocks(ball)) this.fixAngle(ball);
          this.collidePaddle(ball);
          if (ball.sink > 0 || ball.held) break;
          if (ball.z > F.boardZ1 + 0.05) {
            ball.falling = true;
            ball.vy = 0;
            this.audio.sfx('fall');
            break;
          }
        }
      }
      // 見た目：向きに合わせて少し伸びる
      this.shapeBall(ball);
    }
    // 落ちきった白玉を片づける
    const before = this.balls.length;
    for (let i = this.balls.length - 1; i >= 0; i--) {
      if (!this.balls[i].dead) continue;
      this.balls[i].body.on = false;
      this.balls.splice(i, 1);
    }
    if (before && !this.balls.length) this.hooks.allLost?.();
  }

  shapeBall(ball) {
    const b = ball.body;
    b.x = ball.x; b.y = ball.y; b.z = ball.z;
    ball.pos.set(ball.x, BALL_R * 0.9, ball.z);
    const moving = !ball.held && !ball.sink && !ball.falling;
    const sp = moving ? Math.hypot(ball.vx, ball.vz) : 0;
    const s = 1 + Math.min(0.22, sp * 0.014) * (ball.falling ? 0 : 1);
    let dx = 1, dz = 0;
    if (sp > 0.01) { dx = ball.vx / sp; dz = ball.vz / sp; }
    const q = 1 / Math.sqrt(s);
    // 伸び：向き d に s 倍、それ以外は q 倍（体積をだいたい保つ）
    const e = b.mat.elements;
    const k = s - q;
    e[0] = q + k * dx * dx; e[1] = 0; e[2] = k * dx * dz; e[3] = 0;
    e[4] = 0; e[5] = q; e[6] = 0; e[7] = 0;
    e[8] = k * dx * dz; e[9] = 0; e[10] = q + k * dz * dz; e[11] = 0;
    if (ball.landT >= 0) {
      const f = Math.max(0, 1 - ball.landT / 0.5);
      for (const i of [0, 2, 5, 8, 10]) e[i] *= f;
    }
  }

  collideWalls(ball) {
    const r = BALL_R;
    const hit = (side) => {
      this.board.hitWall(side, ball.x, ball.z, Math.min(1.3, Math.hypot(ball.vx, ball.vz) / 10));
      const nx = side === 'left' ? 1 : side === 'right' ? -1 : 0, nz = side === 'top' ? 1 : 0;
      ball.body.poke(nx, nz, 0.2);
      this.audio.sfx('puff', { pitch: 0.9 + Math.random() * 0.25 });
      if (Math.random() < 0.3) this.effects.pop(pick(t('onoma.wall')), ball.x - nx * 0.3, 0.8, ball.z - nz * 0.3, { color: '#d9a28a', size: 0.7, life: 0.55 });
      this.fixAngle(ball);
    };
    if (ball.x < F.xMin + r) { ball.x = F.xMin + r; if (ball.vx < 0) { ball.vx = -ball.vx; hit('left'); } }
    if (ball.x > F.xMax - r) { ball.x = F.xMax - r; if (ball.vx > 0) { ball.vx = -ball.vx; hit('right'); } }
    if (ball.z < F.zTop + r) { ball.z = F.zTop + r; if (ball.vz < 0) { ball.vz = -ball.vz; hit('top'); } }
  }

  collideBlocks(ball) {
    const rr = BALL_R + RC;
    for (const bl of this.blocks) {
      if (!bl.alive || bl.dying || !bl.landed) continue;
      const dx = ball.x - bl.x, dz = ball.z - bl.z;
      if (Math.abs(dx) > HX + BALL_R || Math.abs(dz) > HZ + BALL_R) continue;
      const ix = clamp(dx, -(HX - RC), HX - RC), iz = clamp(dz, -(HZ - RC), HZ - RC);
      const ex = dx - ix, ez = dz - iz;
      const d2 = ex * ex + ez * ez;
      if (d2 >= rr * rr) continue;
      let d = Math.sqrt(d2), nx, nz;
      if (d < 1e-6) {
        if (HX - Math.abs(dx) < HZ - Math.abs(dz)) { nx = Math.sign(dx) || 1; nz = 0; } else { nx = 0; nz = Math.sign(dz) || 1; }
        d = 0;
      } else { nx = ex / d; nz = ez / d; }
      const pen = rr - d;
      ball.x += nx * pen;
      ball.z += nz * pen;
      const vn = ball.vx * nx + ball.vz * nz;
      if (vn < 0) { ball.vx -= 2 * vn * nx; ball.vz -= 2 * vn * nz; }
      this.hitBlock(bl, ball, nx, nz);
      return true;
    }
    return false;
  }

  collidePaddle(ball) {
    const P = this.paddle;
    const half = this.paddleHalf();
    const seg = Math.max(0, half - PR);
    const dx = ball.x - P.x;
    const cx = clamp(dx, -seg, seg);
    const ex = dx - cx, ez = ball.z - F.paddleZ;
    const rr = BALL_R + PR;
    if (ex * ex + ez * ez >= rr * rr) return;
    const d = Math.hypot(ex, ez) || 1e-6;
    const nx = ex / d, nz = ez / d;
    const b = P.body;
    if (ball.vz > 0 && ball.z < F.paddleZ + PR * 0.35) {
      // 上から：当たった位置で向きが決まる。少し沈んでから、ぼよんと返す
      const u = clamp(dx / (half + BALL_R * 0.5), -1, 1);
      const ang = u * 1.05;
      const sp = (this.paddleHits++, this.ballSpeed());
      ball.svx = Math.sin(ang) * sp;
      ball.svz = -Math.cos(ang) * sp;
      ball.vx = ball.vz = 0;
      ball.off = dx;
      ball.combo = 0;
      const sticky = this.power.sticky > 0;
      if (sticky) { ball.held = true; ball.holdT = 0; ball.serve = false; }
      else ball.sink = SINK;
      b.poke(0, -1, 0.1, sticky ? 0.2 : 0.17, dx, PADDLE_H * 0.5, -PR * 0.65, 0.42);
      b.bounce(0.12);
      b.face(5, 0.35);
      ball.body.poke(0, 1, 0.3);
      this.audio.sfx(sticky ? 'sticky' : 'boing', { pitch: 0.92 + Math.random() * 0.14 });
      this.effects.pop(pick(t(sticky ? 'onoma.sticky' : 'onoma.paddle')), ball.x, 1.0, F.paddleZ - 0.4, { color: sticky ? '#86b85c' : '#f29a6b', size: 0.85, life: 0.6 });
      this.effects.puff(ball.x, 0.1, F.paddleZ - PR, 3, { spread: 0.5, size: 0.7 });
    } else {
      // 横・下から：押し出して跳ね返す
      ball.x = P.x + cx + nx * rr;
      ball.z = F.paddleZ + nz * rr;
      const vn = ball.vx * nx + ball.vz * nz;
      if (vn < 0) { ball.vx -= 2 * vn * nx; ball.vz -= 2 * vn * nz; }
      b.poke(nx, nz, 0.08);
      this.audio.sfx('puff', { pitch: 1.1 });
    }
  }

  /** 横に寝すぎた向きを直す（いつまでも左右を行き来しないように）。 */
  fixAngle(ball) {
    const sp = Math.hypot(ball.vx, ball.vz);
    if (!(sp > 0)) return;
    const minZ = sp * 0.3;
    if (Math.abs(ball.vz) < minZ) {
      ball.vz = (Math.sign(ball.vz) || -1) * minZ;
      ball.vx = (Math.sign(ball.vx) || 1) * Math.sqrt(Math.max(0, sp * sp - minZ * minZ));
    }
  }

  // ------------------------------------------------------------ おたすけもち
  spawnItem(x, z) {
    if (this.items.length >= 4) return;
    const body = this.itemGroup.take();
    if (!body) return;
    let r = Math.random() * Object.values(ITEMS).reduce((s, d) => s + d.weight, 0);
    let type = 'wide';
    for (const [k, d] of Object.entries(ITEMS)) { r -= d.weight; if (r <= 0) { type = k; break; } }
    body.color.set(ITEMS[type].color);
    body.exprBase = body.expr = 5;
    body.x = x; body.z = z;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.itemTex[type], depthWrite: false, transparent: true }));
    sprite.scale.set(1.9, 0.62, 1);
    sprite.renderOrder = 6;
    this.scene.add(sprite);
    this.items.push({ type, x, z, body, sprite, ph: 0, prev: 0 });
    this.audio.sfx('itemDrop');
  }

  updateItems(dt) {
    const P = this.paddle;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.z += 3.1 * dt;
      it.ph += dt * 7.5;
      const s = Math.sin(it.ph);
      const y = Math.abs(s) * 0.4;
      if (Math.sign(s) !== Math.sign(it.prev) && it.prev !== 0) it.body.bounce(0.22);
      it.prev = s;
      const b = it.body;
      b.x = it.x; b.y = y; b.z = it.z;
      it.sprite.position.set(it.x, y + 1.05, it.z);
      // パドルで受けとめた
      const half = this.paddleHalf();
      const dx = it.x - P.x;
      const cx = clamp(dx, -(half - PR), half - PR);
      if (Math.hypot(dx - cx, it.z - F.paddleZ) < PR + 0.32) {
        this.apply(it.type);
        this.hooks.item?.(it.type, it.x, it.z);
        this.removeItem(i);
        continue;
      }
      if (it.z > F.boardZ1 + 0.4) this.removeItem(i);
    }
  }

  removeItem(i) {
    const it = this.items[i];
    it.body.on = false;
    this.scene.remove(it.sprite);
    it.sprite.material.dispose();
    this.items.splice(i, 1);
  }

  apply(type) {
    const def = ITEMS[type];
    const b = this.paddle.body;
    b.face(5, 0.9);
    b.bounce(0.3);
    this.effects.burst(this.paddle.x, 0.5, F.paddleZ, def.color, 6, { power: 0.8, size: 0.8 });
    this.effects.puff(this.paddle.x, 0.3, F.paddleZ, 10);
    this.audio.sfx('item');
    if (type === 'wide') { this.power.wide = def.time; b.stT = 1.5; this.audio.sfx('stretchy'); }
    if (type === 'sticky') { this.power.sticky = def.time; b.color.set(STICKY_COLOR); b.exprBase = 5; }
    if (type === 'slow') {
      this.power.slow = def.time;
      const sp = this.ballSpeed();
      for (const ball of this.balls) {
        const v = Math.hypot(ball.vx, ball.vz);
        if (v > 0) { ball.vx *= sp / v; ball.vz *= sp / v; }
        if (ball.sink > 0) { const s2 = Math.hypot(ball.svx, ball.svz) || 1; ball.svx *= sp / s2; ball.svz *= sp / s2; }
      }
    }
    if (type === 'split') this.split();
  }

  /** 白玉が 3 つに分かれる（伸びて、ちぎれる）。 */
  split() {
    if (!this.balls.some((b) => !b.held && !b.falling)) this.launch();
    const src = this.balls.filter((b) => !b.held && !b.falling && !b.dead);
    for (const ball of src) {
      for (const a of [-0.42, 0.42]) {
        if (this.balls.length >= MAX_BALLS) break;
        const nb = this.newBall();
        if (!nb) break;
        let vx = ball.vx, vz = ball.vz;
        if (ball.sink > 0) { vx = ball.svx; vz = ball.svz; }
        const c = Math.cos(a), s = Math.sin(a);
        Object.assign(nb, { x: ball.x, z: ball.z, vx: vx * c - vz * s, vz: vx * s + vz * c, combo: ball.combo });
        if (nb.vz > -1) nb.vz = -Math.abs(nb.vz) - 2;
        nb.body.poke(nb.vx, nb.vz, -0.3);
        this.effects.stretch(() => ball.pos, () => nb.pos, { color: BALL_COLOR, r: 0.11, len: 1.0, time: 0.3 });
      }
      ball.body.bounce(0.35);
    }
    this.audio.sfx('split');
    const p = src[0] || this.balls[0];
    if (p) this.effects.pop(pick(t('onoma.split')), p.x, 1.1, p.z, { color: '#ff8fae', size: 1 });
  }

  // ------------------------------------------------------------ 遊び手の代わり（確認・撮影用）
  autoTarget() {
    let best = null;
    for (const b of this.balls) {
      if (b.held || b.falling) continue;
      if (b.vz > 0 && (!best || b.z > best.z)) best = b;
    }
    if (!best) {
      const it = this.items.find((i) => i.z > 0);
      return it ? it.x : this.paddle.x * 0.98;
    }
    const tz = F.paddleZ - PR - BALL_R;
    const tt = Math.max(0, (tz - best.z) / Math.max(best.vz, 0.1));
    let x = best.x + best.vx * tt;
    const lo = F.xMin + BALL_R, hi = F.xMax - BALL_R, w = hi - lo;
    let u = ((x - lo) % (2 * w) + 2 * w) % (2 * w);
    x = lo + (u > w ? 2 * w - u : u);
    return x - Math.sin(this.time * 1.7) * this.paddleHalf() * 0.55;
  }

  snapshot() {
    return {
      blocks: this.blocks.filter((b) => b.alive).length,
      balls: this.balls.map((b) => [+b.x.toFixed(2), +b.z.toFixed(2), b.held ? 'held' : b.falling ? 'fall' : 'move']),
      paddle: +this.paddle.x.toFixed(2),
      items: this.items.map((i) => i.type),
      power: Object.fromEntries(Object.entries(this.power).map(([k, v]) => [k, +v.toFixed(1)])),
    };
  }
}

function popColor(hex) {
  const c = new THREE.Color(hex);
  const hsl = {};
  c.getHSL(hsl);
  if (hsl.s < 0.2 && hsl.l > 0.8) return '#ef8aa0';           // 白いもちは桃色の文字
  c.setHSL(hsl.h, Math.min(1, hsl.s + 0.25), Math.min(0.62, hsl.l * 0.78));
  return '#' + c.getHexString();
}

/** おたすけもちの名札（丸い札に文字）。 */
function drawLabel(canvas, text, color) {
  const W = 384, H = 124;
  canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, W, H);
  const r = H / 2 - 8;
  g.beginPath();
  g.moveTo(8 + r, 8); g.lineTo(W - 8 - r, 8); g.arc(W - 8 - r, H / 2, r, -Math.PI / 2, Math.PI / 2);
  g.lineTo(8 + r, H - 8); g.arc(8 + r, H / 2, r, Math.PI / 2, Math.PI * 1.5); g.closePath();
  g.fillStyle = 'rgba(255, 251, 244, 0.96)';
  g.fill();
  g.lineWidth = 7;
  g.strokeStyle = color;
  g.stroke();
  g.fillStyle = '#5a3a30';
  let size = 58;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  do { g.font = `${size}px "Mochiy Pop One", "Hiragino Maru Gothic ProN", sans-serif`; size -= 2; } while (g.measureText(text).width > W - 60 && size > 20);
  g.fillText(text, W / 2, H / 2 + 3);
}
