// 場面：赤い毛氈の上に置いたもち板（遊ぶ面）、まわりのもちの土手（壁）、横で見ている見物もち、光、カメラの合わせ方。
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { SoftGroup } from './mochi/SoftGroup.js';
import { mochiGeometry } from './mochi/shape.js';
import { createMochiMaterial } from './mochi/material.js';
import { Rng } from '../core/rng.js';

// 遊ぶ面の寸法（x：左右、z：奥 − ／ 手前 +）
export const F = {
  xMin: -6, xMax: 6, zTop: -6.9,
  boardW: 13.9, boardZ0: -7.75, boardZ1: 8.15,
  paddleZ: 6.3,
  wallR: 0.34,
};

const BOARD_THICK = 0.36;

export class Board {
  constructor(scene, renderer) {
    this.scene = scene;
    const rng = new Rng(1206);

    scene.background = new THREE.Color(0x7a2f2a);
    const hemi = new THREE.HemisphereLight(0xfff4e6, 0x9a5a4a, 1.0);
    scene.add(hemi);
    const sun = (this.sun = new THREE.DirectionalLight(0xfff1de, 2.2));
    sun.position.set(-7, 18, 9);
    sun.target.position.set(0, 0, 0);
    sun.castShadow = true;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    sun.shadow.radius = 3;
    Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 13, bottom: -13, near: 2, far: 50 });
    scene.add(sun, sun.target);
    const fill = new THREE.DirectionalLight(0xffe2d6, 0.45);
    fill.position.set(8, 6, 12);
    scene.add(fill);
    renderer.onQuality = (p) => { sun.shadow.mapSize.set(p.shadowSize, p.shadowSize); sun.shadow.map?.dispose(); sun.shadow.map = null; };
    renderer.onQuality(renderer.preset);

    // 毛氈（床）
    const felt = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), new THREE.MeshStandardMaterial({ map: feltTexture(), roughness: 1, color: 0xffffff }));
    felt.name = 'felt';
    felt.rotation.x = -Math.PI / 2;
    felt.position.y = -BOARD_THICK;
    felt.receiveShadow = true;
    scene.add(felt);

    // もち板
    const board = new THREE.Mesh(new RoundedBoxGeometry(F.boardW, BOARD_THICK, F.boardZ1 - F.boardZ0, 3, 0.1),
      new THREE.MeshStandardMaterial({ map: boardTexture(rng), roughness: 0.82, color: 0xffffff }));
    board.name = 'board';
    board.position.set(0, -BOARD_THICK / 2, (F.boardZ0 + F.boardZ1) / 2);
    board.receiveShadow = true;
    board.castShadow = true;
    scene.add(board);

    // 土手（左右と奥）：長いもち。当たった所がへこむ
    const wallMat = createMochiMaterial({ glow: 0.08, rim: 0.2, dust: 0.03 });
    const sideLen = F.boardZ1 - F.boardZ0 - 0.25;
    this.sideWalls = new SoftGroup(mochiGeometry({ w: F.wallR * 2, h: 0.5, d: sideLen, p: 2.4, ws: 24, hs: 64 }), wallMat, 2, { name: 'sideWalls' });
    this.topWall = new SoftGroup(mochiGeometry({ w: (F.xMax + F.wallR * 2) * 2 + 0.1, h: 0.5, d: F.wallR * 2, p: 2.4, ws: 64, hs: 24 }), wallMat, 1, { name: 'topWall' });
    for (const [i, s] of [[0, -1], [1, 1]]) {
      const b = this.sideWalls.take();
      b.x = s * (F.xMax + F.wallR); b.z = (F.boardZ0 + F.boardZ1) / 2 + 0.05;
      b.color.set('#fbf5ea');
      b.fK = 3.6; b.zK = 0.3;
      b.exprBase = b.expr = 0;
      void i;
    }
    const tw = this.topWall.take();
    tw.x = 0; tw.z = F.zTop - F.wallR;
    tw.color.set('#fbf5ea');
    tw.fK = 3.6; tw.zK = 0.3;
    tw.exprBase = tw.expr = 0;
    scene.add(this.sideWalls.mesh, this.topWall.mesh);

    // 見物もち（横長の画面では盤の左右、縦長では上下。layoutCrowd）
    const crowdMat = createMochiMaterial({ face: { cx: 0, cz: 0.2, scale: 0.62, minY: 0.5 }, glow: 0.06, rim: 0.22, dust: 0.015 });
    this.crowd = new SoftGroup(mochiGeometry({ w: 1.6, h: 1.05, d: 1.4, p: 2.2, dome: 0.15, flat: 0.5 }), crowdMat, 8, { name: 'crowd' });
    const spots = [[-9.6, -4.6, '#fbf6ec'], [-10.4, -0.4, '#f4b0c0'], [-9.3, 3.6, '#ddb468'], [-11.8, 6.6, '#9cc078'],
      [9.5, -4.0, '#9cc078'], [10.6, 0.4, '#fbf6ec'], [9.4, 4.4, '#f4b0c0'], [11.9, -6.8, '#ddb468']];
    this.spots = spots;
    this.crowdBodies = spots.map(([x, z, c]) => {
      const b = this.crowd.take();
      b.x = x; b.z = z;
      b.color.set(c);
      b.exprBase = b.expr = 1;
      b.vy = 0; b.y = 0;
      b.turn = rng.range(0.15, 0.4);
      b.rotY = (x < 0 ? 1 : -1) * b.turn;
      return b;
    });
    scene.add(this.crowd.mesh);
    this.hopT = 1.5;
  }

  /**
   * 見物もちの置き場所。横長の画面では盤の左右、縦長の画面では盤の上と下（空いた所）に並べる。
   * camera はもう遊ぶ面に合わせてあること。top は HUD の下の端（画面の高さに対する割合）。
   */
  layoutCrowd(camera, w, h, portrait, { top = 0.1, bottom = 1 } = {}) {
    const B = this.crowdBodies;
    const ground = -BOARD_THICK;
    const place = (b, x, z, turn) => { b.x = x; b.z = z; b.y = Math.max(0, b.y); b.rotY = turn; };
    if (!portrait) {
      this.spots.forEach(([x, z], i) => place(B[i], x, z, (x < 0 ? 1 : -1) * B[i].turn));
      return;
    }
    // 画面の (sx, sy)（0〜1）の先の床の点
    const ray = new THREE.Raycaster();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -ground);
    const hit = new THREE.Vector3();
    const at = (sx, sy) => {
      ray.setFromCamera(new THREE.Vector2(sx * 2 - 1, -(sy * 2 - 1)), camera);
      return ray.ray.intersectPlane(plane, hit) ? hit.clone() : null;
    };
    const sy = (z) => -new THREE.Vector3(0, 0, z).project(camera).y * 0.5 + 0.5;
    const yTop = sy(F.boardZ0), yBot = sy(F.boardZ1);
    const rows = [];
    if (yTop - top > 0.08) rows.push((top + yTop) / 2 + 0.01);
    if (bottom - yBot > 0.08) rows.push((yBot + bottom) / 2);
    let i = 0;
    const xs = [0.14, 0.38, 0.62, 0.86];
    for (const ry of rows) {
      xs.forEach((fx, k) => {
        const b = B[i++];
        if (!b) return;
        const p = at(fx, ry + (k % 2 ? 0.012 : -0.012));
        if (p) place(b, p.x, p.z, (k - 1.5) * -0.12);
      });
    }
    // 置き場所のない見物もちは画面の外へ
    for (; i < B.length; i++) place(B[i], (i % 2 ? 1 : -1) * 40, 0, 0);
  }

  /** 見物もちを跳ねさせる（喜ぶ）。n 匹、強さ v。 */
  cheer(n = 8, v = 6) {
    const list = [...this.crowdBodies].sort(() => Math.random() - 0.5).slice(0, n);
    list.forEach((b, i) => { b.hopDelay = i * 0.07; b.hopV = v * (0.8 + Math.random() * 0.4); b.face(5, 1.4); });
  }

  gasp() { for (const b of this.crowdBodies) b.face(4, 1.3); }

  update(dt, { lookX = 0, idle = false } = {}) {
    // 見物もち：跳ねる・ボールのほうへ少し傾く
    this.hopT -= dt;
    if (idle && this.hopT <= 0) {
      this.hopT = 1.2 + Math.random() * 2.5;
      const b = this.crowdBodies[(Math.random() * this.crowdBodies.length) | 0];
      if (!b.vy && !b.hopDelay) { b.hopDelay = 0.01; b.hopV = 3.5 + Math.random() * 2; }
    }
    for (const b of this.crowdBodies) {
      if (b.hopDelay > 0) {
        b.hopDelay -= dt;
        if (b.hopDelay <= 0) { b.hopDelay = 0; b.vy = b.hopV; b.bounce(-0.12); }
      }
      if (b.vy || b.y > 0) {
        b.vy -= 26 * dt;
        b.y += b.vy * dt;
        if (b.y <= 0) { b.y = 0; b.bounce(Math.min(0.5, -b.vy * 0.035)); b.vy = 0; }
      }
      b.shxT = Math.max(-0.25, Math.min(0.25, (lookX - b.x) * 0.012));
    }
    this.sideWalls.update(dt);
    this.topWall.update(dt);
    this.crowd.update(dt);
  }

  /** 壁に当たった：side は 'left' | 'right' | 'top'、(x, z) は当たった所（世界の座標）。 */
  hitWall(side, x, z, power = 1) {
    if (side === 'top') {
      const b = this.topWall.get(0);
      b.poke(0, 1, 0.05 * power, 0.13 * power, x - b.x, 0.25, F.wallR * 0.6, 0.5);
    } else {
      const b = this.sideWalls.get(side === 'left' ? 0 : 1);
      const s = side === 'left' ? 1 : -1;
      b.poke(s, 0, 0.05 * power, 0.13 * power, s * F.wallR * 0.6, 0.25, z - b.z, 0.5);
    }
  }

  /**
   * 遊ぶ面がちょうど収まるようにカメラを置く。上下は HUD のぶんを空け、真ん中に来るよう注視点もずらす。
   * カメラの後ろ（near より手前）に回った点は「はみ出し」に数える。
   */
  frame(camera, w, h, { pitch = 0.98, yaw = 0, marginTop = 0.1, marginBottom = 0.04, marginX = 0.04 } = {}) {
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const pts = [];
    for (const x of [-F.boardW / 2, F.boardW / 2]) for (const z of [F.boardZ0, F.boardZ1]) for (const y of [0, 0.5]) pts.push(new THREE.Vector3(x, y, z));
    const v = new THREE.Vector3();
    const dir = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    const place = (dist, tz) => {
      camera.position.set(0, 0, tz).addScaledVector(dir, dist);
      camera.lookAt(0, 0, tz);
      camera.updateMatrixWorld(true);
    };
    const bounds = () => {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, bad = false;
      for (const p of pts) {
        v.copy(p).project(camera);
        if (!(v.z > -1 && v.z < 1)) bad = true;
        x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
      }
      return { x0, x1, y0, y1, bad };
    };
    const top = 1 - marginTop * 2, bottom = -1 + marginBottom * 2, side = 1 - marginX * 2;
    const center = (dist) => {
      let lo = -12, hi = 12;
      for (let i = 0; i < 28; i++) {
        const mid = (lo + hi) / 2;
        place(dist, mid);
        const b = bounds();
        // 上のはみ出しと下のはみ出しが等しくなる所。注視点を手前（+z）へずらすほど、面は上へはみ出す
        if ((b.y1 - top) - (bottom - b.y0) > 0) hi = mid; else lo = mid;
      }
      return (lo + hi) / 2;
    };
    let lo = 4, hi = 300, tz = 0;
    for (let i = 0; i < 26; i++) {
      const mid = (lo + hi) / 2;
      tz = center(mid);
      place(mid, tz);
      const b = bounds();
      const fits = !b.bad && b.y1 <= top && b.y0 >= bottom && b.x1 <= side && b.x0 >= -side;
      if (fits) hi = mid; else lo = mid;
    }
    tz = center(hi);
    place(hi, tz);
    return { dist: hi, tz, dir };
  }
}

// 毛氈：朱色の地に細かい毛羽
function feltTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#b2463c';
  g.fillRect(0, 0, 256, 256);
  const img = g.getImageData(0, 0, 256, 256);
  let s = 77;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rnd() - 0.5) * 26;
    img.data[i] += n; img.data[i + 1] += n * 0.55; img.data[i + 2] += n * 0.5;
  }
  g.putImageData(img, 0, 0);
  g.globalAlpha = 0.08;
  g.strokeStyle = '#ffd9c9';
  for (let i = 0; i < 260; i++) {
    const x = rnd() * 256, y = rnd() * 256, a = rnd() * Math.PI, l = 2 + rnd() * 5;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(70, 70);
  tex.anisotropy = 8;
  return tex;
}

// もち板：白木の木目に、打ち粉（片栗粉）がうっすら
function boardTexture(rng) {
  const W = 512, H = 640;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#ead1a6';
  g.fillRect(0, 0, W, H);
  // 木目（縦方向）
  for (let i = 0; i < 70; i++) {
    const x0 = rng.range(0, W), amp = rng.range(2, 9), freq = rng.range(0.004, 0.012), ph = rng.range(0, 6);
    g.strokeStyle = `rgba(${rng.range(170, 200) | 0}, ${rng.range(125, 150) | 0}, ${rng.range(80, 100) | 0}, ${rng.range(0.08, 0.22)})`;
    g.lineWidth = rng.range(0.8, 3.2);
    g.beginPath();
    for (let y = 0; y <= H; y += 8) {
      const x = x0 + Math.sin(y * freq + ph) * amp + Math.sin(y * freq * 3.1) * amp * 0.25;
      if (y === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
  }
  // 打ち粉
  for (let i = 0; i < 46; i++) {
    const x = rng.range(0, W), y = rng.range(0, H), r = rng.range(20, 90);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(255, 252, 246, ${rng.range(0.05, 0.14)})`);
    gr.addColorStop(1, 'rgba(255, 252, 246, 0)');
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  g.fillStyle = 'rgba(255, 255, 252, 0.5)';
  for (let i = 0; i < 1600; i++) g.fillRect(rng.range(0, W), rng.range(0, H), 1, 1);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
