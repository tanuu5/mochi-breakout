// もちの形：超楕円体（p = 2 で楕円体、大きいほど角ばる）の底を平らにつぶし、裾を少し広げる（台に乗った重みで垂れた形）。
// 底が y = 0、幅 w（x）・高さ h（y）・奥行き d（z）にぴったり収める。継ぎ目が出ないよう頂点をまとめてから法線を作る。
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

export function mochiGeometry({ w = 1, h = 0.5, d = 0.6, p = 2.6, flat = 0.55, spread = 0.1, dome = 0, ws = 40, hs = 24 } = {}) {
  let g = new THREE.SphereGeometry(1, ws, hs);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-5);
  const pos = g.attributes.position;
  const v = new THREE.Vector3();
  const out = new Float32Array(pos.count * 3);
  let minY = Infinity, maxY = -Infinity, maxX = 1e-6, maxZ = 1e-6;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const s = Math.pow(Math.pow(Math.abs(v.x), p) + Math.pow(Math.abs(v.y), p) + Math.pow(Math.abs(v.z), p), 1 / p) || 1;
    let x = v.x / s, y = v.y / s, z = v.z / s;
    if (y < -flat) y = -flat + (y + flat) * 0.18;   // 底をつぶす
    const low = (1 - y) / 2;                          // 0（上）〜 1（下）
    const k = 1 + spread * low * low;                 // 裾が広がる
    x *= k; z *= k;
    if (dome && y > 0) y += dome * y * Math.max(0, 1 - x * x) * Math.max(0, 1 - z * z);
    out[i * 3] = x; out[i * 3 + 1] = y; out[i * 3 + 2] = z;
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    maxX = Math.max(maxX, Math.abs(x)); maxZ = Math.max(maxZ, Math.abs(z));
  }
  const hy = Math.max(1e-6, maxY - minY);
  for (let i = 0; i < pos.count; i++) {
    pos.setXYZ(i, (out[i * 3] / maxX) * w * 0.5, ((out[i * 3 + 1] - minY) / hy) * h, (out[i * 3 + 2] / maxZ) * d * 0.5);
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}
