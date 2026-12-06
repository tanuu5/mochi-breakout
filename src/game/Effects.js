// 演出：はじけたもちのかけら、打ち粉の煙、のびる糸（伸びて、ぷちっと切れる）、「もちっ」などの文字。
// 色や濃さはゲームの時間で動かす（CSS のアニメーションは撮影で途中の色が写るので使わない）。
import * as THREE from 'three';
import { createMochiMaterial } from './mochi/material.js';
import { mochiGeometry } from './mochi/shape.js';
import { SoftGroup } from './mochi/SoftGroup.js';
import { F } from './Board.js';

const G = 24;
const _v = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

/** 床の高さ：もち板の上は 0、外は毛氈。 */
export function groundAt(x, z) {
  return Math.abs(x) <= F.boardW / 2 && z >= F.boardZ0 && z <= F.boardZ1 ? 0 : -0.36;
}

export class Effects {
  constructor(scene, camera, fxRoot) {
    this.scene = scene;
    this.camera = camera;
    this.root = fxRoot;

    // かけら（小さなもち）：やわらかい球。着地でつぶれる
    const pieceMat = createMochiMaterial({ glow: 0.1, rim: 0.2, dust: 0.02 });
    this.pieces = new SoftGroup(mochiGeometry({ w: 1, h: 0.85, d: 1, p: 2, flat: 0.8, spread: 0.05, ws: 16, hs: 12 }), pieceMat, 220, { name: 'pieces' });
    for (const b of this.pieces.bodies) { b.exprBase = b.expr = 0; b.fF = 5; b.zF = 0.25; }
    scene.add(this.pieces.mesh);
    this.pieceList = [];

    // 打ち粉の煙
    const N = 420;
    this.dust = { n: N, i: 0, p: new Float32Array(N * 3), v: new Float32Array(N * 3), life: new Float32Array(N), max: new Float32Array(N), size: new Float32Array(N), alpha: new Float32Array(N) };
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(this.dust.p, 3).setUsage(THREE.DynamicDrawUsage));
    dg.setAttribute('aSize', new THREE.BufferAttribute(this.dust.size, 1).setUsage(THREE.DynamicDrawUsage));
    dg.setAttribute('aAlpha', new THREE.BufferAttribute(this.dust.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.dustMat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 400 }, uColor: { value: new THREE.Color(0xfffaf0) } },
      vertexShader: /* glsl */ `
        attribute float aSize; attribute float aAlpha; uniform float uScale; varying float vA;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aSize * uScale / max(-mv.z, 0.1);
          vA = aAlpha;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; varying float vA;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r = dot(d, d) * 4.0;
          float a = (1.0 - smoothstep(0.2, 1.0, r)) * clamp(vA, 0.0, 1.0);
          if (a < 0.01) discard;
          gl_FragColor = vec4(uColor, a);
        }`,
      transparent: true, depthWrite: false,
    });
    this.dustPts = new THREE.Points(dg, this.dustMat);
    this.dustPts.name = 'dust';
    this.dustPts.frustumCulled = false;
    this.dustPts.renderOrder = 5;
    scene.add(this.dustPts);

    // のびる糸
    this.strings = [];
    this.stringPool = [];
    // 文字
    this.popups = [];
  }

  clear() {
    for (const p of this.pieceList) p.body.on = false;
    this.pieceList = [];
    this.dust.life.fill(0);
    for (const s of this.strings) s.dispose();
    this.strings = [];
    for (const p of this.popups) p.el.remove();
    this.popups = [];
  }

  /** もちがはじけた：かけらを n 個、色 color で (x, y, z) から飛ばす。 */
  burst(x, y, z, color, n = 7, { power = 1, size = 1 } = {}) {
    for (let i = 0; i < n; i++) {
      const b = this.pieces.take();
      if (!b) break;
      const a = Math.random() * Math.PI * 2;
      const sp = (1.5 + Math.random() * 3.2) * power;
      const r = (0.12 + Math.random() * 0.14) * size;
      b.color.set(color);
      b.x = x + Math.cos(a) * 0.2; b.y = y; b.z = z + Math.sin(a) * 0.15;
      b.sx = b.sy = b.sz = r * 2;
      this.pieceList.push({ body: b, vx: Math.cos(a) * sp, vy: (3 + Math.random() * 4.5) * power, vz: Math.sin(a) * sp * 0.8, r, life: 1.1 + Math.random() * 0.8, t: 0 });
    }
  }

  /** 上から降らせる（ステージクリアのお祝い）。 */
  rain(colors, n = 40) {
    for (let i = 0; i < n; i++) {
      const b = this.pieces.take();
      if (!b) break;
      const r = 0.12 + Math.random() * 0.16;
      b.color.set(colors[(Math.random() * colors.length) | 0]);
      b.x = (Math.random() - 0.5) * 12; b.y = 6 + Math.random() * 7; b.z = -7 + Math.random() * 13;
      b.sx = b.sy = b.sz = r * 2;
      this.pieceList.push({ body: b, vx: (Math.random() - 0.5) * 1.5, vy: -Math.random() * 2, vz: (Math.random() - 0.5) * 1.5, r, life: 2.6 + Math.random() * 0.8, t: 0 });
    }
  }

  /** 打ち粉の煙を (x, y, z) に n 粒。 */
  puff(x, y, z, n = 14, { spread = 1, size = 1 } = {}) {
    const D = this.dust;
    for (let k = 0; k < n; k++) {
      const i = D.i;
      D.i = (D.i + 1) % D.n;
      const a = Math.random() * Math.PI * 2, s = (0.4 + Math.random() * 1.6) * spread;
      D.p[i * 3] = x; D.p[i * 3 + 1] = y + Math.random() * 0.2; D.p[i * 3 + 2] = z;
      D.v[i * 3] = Math.cos(a) * s; D.v[i * 3 + 1] = 0.4 + Math.random() * 1.4; D.v[i * 3 + 2] = Math.sin(a) * s;
      D.max[i] = D.life[i] = 0.5 + Math.random() * 0.6;
      D.size[i] = (0.25 + Math.random() * 0.35) * size;
    }
  }

  /**
   * のびる糸：a() と b() は両はしの場所（毎フレーム呼ぶ。Vector3 を返す）。len をこえるか time 秒で、ぷちっと切れる。
   * onSnap(場所) は切れたとき。
   */
  stretch(a, b, { color = '#fbf6ec', r = 0.13, len = 1.6, time = 0.4, onSnap = null } = {}) {
    if (this.strings.length >= 8) this.strings.shift().dispose();
    const s = this.stringPool.pop() || new MochiString(this.scene);
    s.start(a, b, { color, r, len, time, onSnap });
    this.strings.push(s);
    return s;
  }

  /** 「もちっ」などの文字を (x, y, z) に出す。 */
  pop(text, x, y, z, { color = '#e8738a', size = 1, life = 0.75 } = {}) {
    if (this.popups.length >= 14) this.popups.shift().el.remove();
    const el = document.createElement('span');
    el.className = 'onoma';
    el.textContent = text;
    el.style.setProperty('--c', color);
    el.style.fontSize = `calc(var(--onoma-size, 26px) * ${size})`;
    this.root.append(el);
    this.popups.push({ el, x, y, z, t: 0, life, rot: (Math.random() - 0.5) * 22, dx: (Math.random() - 0.5) * 18 });
  }

  update(dt, renderer) {
    // かけら
    for (let i = this.pieceList.length - 1; i >= 0; i--) {
      const p = this.pieceList[i];
      const b = p.body;
      p.t += dt;
      p.vy -= G * dt;
      b.x += p.vx * dt; b.y += p.vy * dt; b.z += p.vz * dt;
      const g = groundAt(b.x, b.z);
      if (b.y <= g) {
        b.y = g;
        if (p.vy < -1.2) { b.bounce(Math.min(0.45, -p.vy * 0.05)); p.vy = -p.vy * 0.32; }
        else p.vy = 0;
        p.vx *= 0.7; p.vz *= 0.7;
      }
      const left = p.life - p.t;
      const s = left < 0.3 ? Math.max(0, left / 0.3) : 1;
      b.sx = b.sy = b.sz = p.r * 2 * s;
      if (left <= 0) { b.on = false; this.pieceList.splice(i, 1); }
    }
    this.pieces.update(dt);

    // 粉
    const D = this.dust;
    for (let i = 0; i < D.n; i++) {
      if (D.life[i] <= 0) { D.alpha[i] = 0; continue; }
      D.life[i] -= dt;
      const k = Math.exp(-3.2 * dt);
      D.v[i * 3] *= k; D.v[i * 3 + 1] *= k; D.v[i * 3 + 2] *= k;
      D.p[i * 3] += D.v[i * 3] * dt; D.p[i * 3 + 1] += D.v[i * 3 + 1] * dt; D.p[i * 3 + 2] += D.v[i * 3 + 2] * dt;
      const u = Math.max(0, D.life[i] / D.max[i]);
      D.alpha[i] = Math.sin(u * Math.PI) * 0.55;
      D.size[i] *= 1 + dt * 0.9;
    }
    const geo = this.dustPts.geometry;
    geo.attributes.position.needsUpdate = true;
    geo.attributes.aSize.needsUpdate = true;
    geo.attributes.aAlpha.needsUpdate = true;
    const r = renderer.renderer;
    const hpx = r.domElement.height;
    this.dustMat.uniforms.uScale.value = hpx / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2));

    // 糸
    for (let i = this.strings.length - 1; i >= 0; i--) {
      const s = this.strings[i];
      if (!s.update(dt)) { s.hide(); this.strings.splice(i, 1); this.stringPool.push(s); }
    }

    // 文字（画面の座標へ）
    const W = innerWidth, H = innerHeight;
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const p = this.popups[i];
      p.t += dt;
      const u = p.t / p.life;
      if (u >= 1) { p.el.remove(); this.popups.splice(i, 1); continue; }
      _v.set(p.x, p.y, p.z).project(this.camera);
      const sx = (_v.x * 0.5 + 0.5) * W, sy = (-_v.y * 0.5 + 0.5) * H;
      const pop = u < 0.18 ? 0.4 + 0.75 * Math.sin((u / 0.18) * Math.PI * 0.5) + 0.2 * Math.sin((u / 0.18) * Math.PI) : 1.15 - (u - 0.18) * 0.2;
      const rise = 18 + u * 34;
      const a = u > 0.7 ? 1 - (u - 0.7) / 0.3 : 1;
      p.el.style.transform = `translate(${(sx + p.dx * u).toFixed(1)}px, ${(sy - rise).toFixed(1)}px) translate(-50%, -50%) rotate(${p.rot.toFixed(1)}deg) scale(${pop.toFixed(3)})`;
      p.el.style.opacity = a.toFixed(3);
    }
  }
}

// ---------------------------------------------------------------- のびる糸
// 2 本の管（a の側と b の側）で作る。つながっている間は真ん中で細くなり、切れたら両はしへ縮む。
const RAD = 8, SEG = 14;
class MochiString {
  constructor(scene) {
    this.halves = [0, 1].map(() => {
      const g = new THREE.BufferGeometry();
      const n = (SEG + 1) * (RAD + 1);
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
      const idx = [];
      for (let s = 0; s < SEG; s++) for (let r = 0; r < RAD; r++) {
        const a = s * (RAD + 1) + r, b = a + RAD + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
      g.setIndex(idx);
      const m = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.55, sheen: 0.6, sheenColor: new THREE.Color(0xfff6ea), emissive: 0x000000, side: THREE.DoubleSide }));
      m.frustumCulled = false;
      m.castShadow = true;
      m.visible = false;
      scene.add(m);
      return m;
    });
    this.A = new THREE.Vector3();
    this.B = new THREE.Vector3();
  }

  start(a, b, { color, r, len, time, onSnap }) {
    Object.assign(this, { a, b, r, len, time, onSnap, t: 0, snapT: -1 });
    for (const m of this.halves) {
      m.material.color.set(color);
      m.material.emissive.set(color).multiplyScalar(0.12);
      m.visible = true;
    }
  }

  hide() { for (const m of this.halves) m.visible = false; }
  dispose() { this.hide(); }

  update(dt) {
    this.t += dt;
    if (this.snapT < 0) {
      this.A.copy(this.a());
      this.B.copy(this.b());
      const L = this.A.distanceTo(this.B);
      if (L > this.len || this.t > this.time) {
        this.snapT = 0;
        this.snapA = this.A.clone();
        this.snapB = this.B.clone();
        this.onSnap?.(_v.copy(this.A).lerp(this.B, 0.5));
      }
    }
    let cut = 0;
    if (this.snapT >= 0) {
      this.snapT += dt;
      cut = Math.min(1, this.snapT / 0.16);
      if (cut >= 1) return false;
      // 切れたあとも、はしは持ち主についていく（なくなっていたら切れた所に残す）
      const a = this.a(), b = this.b();
      this.A.copy(a || this.snapA);
      this.B.copy(b || this.snapB);
    }
    const L = this.A.distanceTo(this.B);
    const thin = Math.min(1, L / Math.max(0.01, this.len));
    if (this.snapT < 0) {
      this.build(this.halves[0], 0, 0.5, thin, 0, false);
      this.build(this.halves[1], 1, 0.5, thin, 0, false);
    } else {
      const e = 0.5 * (1 - cut);
      this.build(this.halves[0], 0, e, thin, cut, true);
      this.build(this.halves[1], 1, 1 - e, thin, cut, true);
    }
    return true;
  }

  /** u0 から u1 までの管（u は A = 0、B = 1）。tip なら u1 の側をとがらせる。 */
  build(mesh, u0, u1, thin, cut, tip) {
    const pos = mesh.geometry.attributes.position.array;
    const nor = mesh.geometry.attributes.normal.array;
    const A = this.A, B = this.B;
    const sag = 0.25 * thin * (1 - cut);
    const point = (u, out) => out.copy(A).lerp(B, u).setY(A.y + (B.y - A.y) * u - Math.sin(u * Math.PI) * sag + 0.12 * Math.sin(u * Math.PI));
    const T = new THREE.Vector3(), N = new THREE.Vector3(), Bn = new THREE.Vector3(), P = new THREE.Vector3();
    for (let s = 0; s <= SEG; s++) {
      const f = s / SEG;
      const u = u0 + (u1 - u0) * f;
      point(u, P);
      point(Math.min(1, u + 0.01), _a);
      point(Math.max(0, u - 0.01), _b);
      T.subVectors(_a, _b);
      if (T.lengthSq() < 1e-10) T.set(1, 0, 0);
      T.normalize();
      N.crossVectors(T, Math.abs(T.y) < 0.95 ? _v.set(0, 1, 0) : _v.set(1, 0, 0));
      if (N.lengthSq() < 1e-10) N.set(0, 0, 1);
      N.normalize();
      Bn.crossVectors(T, N);
      // 太さ：両はしは太く、真ん中（u = 0.5）は伸びるほど細い。切れた側の先は丸くとがる
      const mid = Math.sin(u * Math.PI);
      let rad = this.r * (1 - 0.82 * thin * Math.pow(mid, 0.7));
      if (u < 0.12 || u > 0.88) rad *= 1 + 0.6 * (1 - Math.min(u, 1 - u) / 0.12);
      if (tip) rad *= Math.sqrt(Math.max(0, 1 - f * f)) * (1 - cut * 0.5);
      rad = Math.max(0.004, rad);
      for (let r = 0; r <= RAD; r++) {
        // 管を作る向き（u0 → u1）が逆の側は、輪を逆回りにして三角形の表を外へそろえる
        const a = (r / RAD) * Math.PI * 2 * (u1 > u0 ? -1 : 1);
        const c = Math.cos(a), sn = Math.sin(a);
        const k = (s * (RAD + 1) + r) * 3;
        const nx = N.x * c + Bn.x * sn, ny = N.y * c + Bn.y * sn, nz = N.z * c + Bn.z * sn;
        pos[k] = P.x + nx * rad; pos[k + 1] = P.y + ny * rad; pos[k + 2] = P.z + nz * rad;
        nor[k] = nx; nor[k + 1] = ny; nor[k + 2] = nz;
      }
    }
    mesh.geometry.attributes.position.needsUpdate = true;
    mesh.geometry.attributes.normal.needsUpdate = true;
  }
}
