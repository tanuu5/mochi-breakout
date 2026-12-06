// やわらかい物のまとまり：1 つの InstancedMesh と、1 つずつの「ばね」の状態。
// 物ごとにばねを 6 本持つ：横のつぶれ（k）・へこみ（dent）・上下のつぶれ（flat）・傾き（shear）・横の伸び（stretch）・ふくらみ（swell）。
// 値は JS で積分し、毎フレーム属性に書いてシェーダー（material.js）へ渡す。
import * as THREE from 'three';
import { createMochiDepthMaterial } from './material.js';

const TAU = Math.PI * 2;
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

/** 減衰つきばね：値 b[k] を target へ、速さ b[v]。f は揺れの速さ（Hz）、z は減衰（小さいほどよく揺れる）。 */
function spring(b, k, v, target, f, z, dt) {
  const w = TAU * f;
  b[v] += (-w * w * (b[k] - target) - 2 * z * w * b[v]) * dt;
  b[k] += b[v] * dt;
}

export class SoftBody {
  constructor(i) {
    this.i = i;
    this.on = false;
    this.x = 0; this.y = 0; this.z = 0;
    this.rotY = 0; this.sx = 1; this.sy = 1; this.sz = 1;
    this.nx = 0; this.nz = -1; this.k = 0; this.kv = 0;
    this.dent = 0; this.dv = 0; this.cx = 0; this.cy = 0; this.cz = 0; this.R = 0.35;
    this.flat = 0; this.fv = 0;
    this.shx = 0; this.shz = 0; this.shxv = 0; this.shzv = 0; this.shxT = 0; this.shzT = 0;
    this.stretch = 1; this.stv = 0; this.stT = 1;
    this.swell = 0; this.swv = 0; this.swT = 0;
    this.expr = 1; this.exprBase = 1; this.exprT = 0;
    this.seed = Math.random();
    this.flash = 0;
    this.color = new THREE.Color(1, 1, 1);
    // ばねの性格（物ごとに変えてよい）
    this.fK = 4.6; this.zK = 0.2;
    this.fD = 6.5; this.zD = 0.55;
    this.fF = 4.2; this.zF = 0.22;
    this.fS = 3.2; this.zS = 0.28;
    this.fSt = 3.4; this.zSt = 0.24;
  }

  /** ぶつかった：外向きの向き (nx, nz) へつぶれ、(cx, cy, cz)（ローカル）がへこむ。amount はつぶれ、dent はへこみの強さ。 */
  poke(nx, nz, amount, dent = 0, cx = 0, cy = 0, cz = 0, R = 0.35) {
    const l = Math.hypot(nx, nz);
    if (!(l > 1e-6)) return;
    nx /= l; nz /= l;
    // 前の揺れが残っていたら向きを混ぜる（向きが急に変わって形が跳ねないように）
    const w = Math.min(1, Math.abs(this.k) * 4);
    const mx = this.nx * w + nx * (1 - w * 0.5), mz = this.nz * w + nz * (1 - w * 0.5);
    const ml = Math.hypot(mx, mz) || 1;
    this.nx = mx / ml; this.nz = mz / ml;
    this.kv += amount * 9;
    if (dent) {
      this.cx = cx; this.cy = cy; this.cz = cz; this.R = R;
      this.dv += dent * 26;
    }
  }

  /** 上から押された・着地した（上下につぶれる）。 */
  bounce(amount) { this.fv += amount * 9; }

  /** 顔をしばらく変える。 */
  face(expr, t = 0.5) { this.expr = expr; this.exprT = t; }

  step(dt) {
    spring(this, 'k', 'kv', 0, this.fK, this.zK, dt);
    spring(this, 'dent', 'dv', 0, this.fD, this.zD, dt);
    spring(this, 'flat', 'fv', 0, this.fF, this.zF, dt);
    spring(this, 'shx', 'shxv', this.shxT, this.fS, this.zS, dt);
    spring(this, 'shz', 'shzv', this.shzT, this.fS, this.zS, dt);
    spring(this, 'stretch', 'stv', this.stT, this.fSt, this.zSt, dt);
    spring(this, 'swell', 'swv', this.swT, 3.8, 0.22, dt);
    // 暴れすぎない
    this.k = Math.max(-0.5, Math.min(0.5, this.k));
    this.flat = Math.max(-0.5, Math.min(0.5, this.flat));
    if (!Number.isFinite(this.k + this.kv + this.dent + this.dv + this.flat + this.fv + this.shx + this.shz + this.stretch + this.swell)) this.settle();
  }

  /** 揺れを全部止める（作り直すとき・NaN が出たとき）。 */
  settle() {
    this.k = this.kv = this.dent = this.dv = this.flat = this.fv = 0;
    this.shx = this.shz = this.shxv = this.shzv = 0;
    this.stretch = this.stT; this.stv = 0;
    this.swell = this.swT; this.swv = 0;
    this.flash = 0;
  }
}

export class SoftGroup {
  constructor(geometry, material, count, { name = 'soft', shadow = true } = {}) {
    this.count = count;
    this.A = new Float32Array(count * 4);
    this.B = new Float32Array(count * 4);
    this.C = new Float32Array(count * 4);
    this.F = new Float32Array(count * 4);
    const attr = (arr) => new THREE.InstancedBufferAttribute(arr, 4).setUsage(THREE.DynamicDrawUsage);
    this.attrs = [attr(this.A), attr(this.B), attr(this.C), attr(this.F)];
    geometry.setAttribute('aJigA', this.attrs[0]);
    geometry.setAttribute('aJigB', this.attrs[1]);
    geometry.setAttribute('aJigC', this.attrs[2]);
    geometry.setAttribute('aFace', this.attrs[3]);
    const mesh = (this.mesh = new THREE.InstancedMesh(geometry, material, count));
    mesh.name = name;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false; // 変形で外にはみ出すので、まとめて切り捨てない
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    mesh.customDepthMaterial = createMochiDepthMaterial();
    this.bodies = Array.from({ length: count }, (_, i) => new SoftBody(i));
  }

  get(i) { return this.bodies[i]; }

  /** 使っていない物を 1 つ返す（無ければ null）。 */
  take() {
    const b = this.bodies.find((x) => !x.on);
    if (!b) return null;
    b.on = true;
    b.rotY = 0; b.sx = b.sy = b.sz = 1; b.mat = null; b.x = b.y = b.z = 0;
    b.stT = 1; b.swT = 0; b.shxT = b.shzT = 0;
    b.settle();
    b.expr = b.exprBase; b.exprT = 0;
    return b;
  }

  /** 揺れを進めて、属性と行列を書く。 */
  update(dt) {
    const n = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / n;
    for (const b of this.bodies) {
      if (!b.on) continue;
      for (let s = 0; s < n; s++) b.step(h);
      if (b.exprT > 0) { b.exprT -= dt; if (b.exprT <= 0) b.expr = b.exprBase; }
      b.flash = Math.max(0, b.flash - dt * 5);
    }
    this.write();
  }

  write() {
    const { A, B, C, F } = this;
    const mesh = this.mesh;
    // 使っている物のうち最後の番号までだけ描く（大きさ 0 の物まで頂点の計算をしない）
    let last = -1;
    for (const b of this.bodies) if (b.on) last = b.i;
    mesh.count = last + 1;
    for (const b of this.bodies) {
      if (b.i > last) break;
      const o = b.i * 4;
      if (!b.on) {
        _m.makeScale(0, 0, 0);
        mesh.setMatrixAt(b.i, _m);
        continue;
      }
      A[o] = b.nx; A[o + 1] = b.nz; A[o + 2] = b.k; A[o + 3] = b.dent;
      B[o] = b.cx; B[o + 1] = b.cy; B[o + 2] = b.cz; B[o + 3] = b.R;
      C[o] = b.shx; C[o + 1] = b.shz; C[o + 2] = b.flat; C[o + 3] = b.stretch;
      F[o] = b.expr; F[o + 1] = b.seed; F[o + 2] = b.swell; F[o + 3] = b.flash;
      if (b.mat) _m.copy(b.mat).setPosition(b.x, b.y, b.z); // 向きのある伸び（白玉）は行列を直接渡す
      else {
        _p.set(b.x, b.y, b.z);
        _q.setFromAxisAngle(_up, b.rotY);
        _s.set(b.sx, b.sy, b.sz);
        _m.compose(_p, _q, _s);
      }
      mesh.setMatrixAt(b.i, _m);
      mesh.setColorAt(b.i, b.color);
    }
    for (const a of this.attrs) a.needsUpdate = true;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
}
