// もちの材質：MeshPhysicalMaterial（つや消し＋sheen の粉っぽさ）に、頂点シェーダーでの「もちもち」の変形と、
// 天面の顔（目・口・ほっぺ）を足したもの。インスタンスごとの値は SoftGroup が属性で渡す：
//   aJigA = (nx, nz, squash, dent)       ぶつかった向き（xz）、その向きへのつぶれ、へこみの深さ
//   aJigB = (cx, cy, cz, radius)          へこむ場所（ローカル）、へこみの広さ
//   aJigC = (shearX, shearZ, flat, stretchX)  上が傾く量、上下のつぶれ、横の伸び（パドルの「のびーる」）
//   aFace = (expr, seed, swell, flash)    顔（0 なし 1 ふつう 2 >< 3 ねむい 4 びっくり 5 にこにこ）、まばたきの種、ふくらみ、光る
// 法線は変形のあとの面から作り直す（へこみに陰がつく）。影にも同じ変形を入れる（depthMaterial）。
// NaN よけ：normalize の前に長さを見る、割り算の分母に下限、clamp で範囲を守る。
import * as THREE from 'three';

export const mochiUniforms = {
  uTime: { value: 0 },
  uBreath: { value: 0.016 },
};

const DEFORM = /* glsl */ `
attribute vec4 aJigA;
attribute vec4 aJigB;
attribute vec4 aJigC;
attribute vec4 aFace;
uniform float uTime;
uniform float uBreath;
vec3 mochiDeform(vec3 p) {
  p.x *= max(aJigC.w, 0.05);
  p *= 1.0 + clamp(aFace.z, -0.5, 1.0);
  float br = 1.0 + uBreath * sin(uTime * 2.1 + aFace.y * 6.2832);
  p.y *= br;
  p.xz *= 1.0 + (1.0 - br) * 0.5;
  float f = clamp(aJigC.z, -0.6, 0.6);
  p.y *= 1.0 - f;
  p.xz *= 1.0 + f * 0.5;
  vec2 n = aJigA.xy;
  float nl = length(n);
  if (nl > 1e-4) {
    n /= nl;
    float k = clamp(aJigA.z, -0.6, 0.6);
    float a = dot(p.xz, n);
    vec2 pp = p.xz - a * n;
    p.xz = a * (1.0 - k) * n + pp * (1.0 + 0.5 * k);
    p.y *= 1.0 + 0.35 * k;
    vec3 dv = p - aJigB.xyz;
    float R = max(aJigB.w, 0.02);
    float w = exp(-dot(dv, dv) / (R * R));
    p.xz -= n * aJigA.w * w;
  }
  p.x += aJigC.x * p.y;
  p.z += aJigC.y * p.y;
  return p;
}
`;

const NORMAL = /* glsl */ `
vec3 mochiN0 = length(normal) > 1e-6 ? normalize(normal) : vec3(0.0, 1.0, 0.0);
vec3 mochiT = cross(mochiN0, abs(mochiN0.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0));
mochiT = length(mochiT) > 1e-6 ? normalize(mochiT) : vec3(1.0, 0.0, 0.0);
vec3 mochiB = cross(mochiN0, mochiT);
vec3 mochiP0 = mochiDeform(position);
vec3 mochiPA = mochiDeform(position + mochiT * 0.012);
vec3 mochiPB = mochiDeform(position + mochiB * 0.012);
vec3 mochiNN = cross(mochiPA - mochiP0, mochiPB - mochiP0);
vec3 objectNormal = dot(mochiNN, mochiNN) > 1e-14 ? normalize(mochiNN) : mochiN0;
`;

const FRAG_PARS = /* glsl */ `
varying vec3 vMochiLocal;
varying vec4 vMochiFace;
uniform float uTime;
uniform vec4 uFaceGeo;
uniform vec4 uLook;
float mHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float mNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mHash(i), mHash(i + vec2(1.0, 0.0)), f.x), mix(mHash(i + vec2(0.0, 1.0)), mHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float mSeg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0); return length(pa - ba * h); }
float mEll(vec2 p, vec2 r) { r = max(r, vec2(1e-3)); return (length(p / r) - 1.0) * min(r.x, r.y); }
// 下向き（画面の下＝ +z）の半円の弧
float mArc(vec2 p, vec2 c, float r) {
  vec2 q = p - c;
  return q.y > 0.0 ? abs(length(q) - r) : length(vec2(abs(q.x) - r, q.y));
}
float mInk(float d) { float w = max(fwidth(d), 1e-4) * 0.9; return 1.0 - smoothstep(-w, w, d); }
// x：墨の濃さ、y：ほっぺ
vec2 mochiFace(vec2 q, float expr, float seed) {
  float e = floor(expr + 0.5);
  float th = 0.024;
  vec2 L = vec2(-0.3, -0.05), R = vec2(0.3, -0.05);
  float d = 1e3;
  float blush = 1.0;
  if (e < 1.5) {
    float bl = step(fract(uTime * 0.19 + seed * 13.7), 0.022);
    float sy = mix(1.0, 0.22, bl);
    d = min(mEll(q - L, vec2(0.072, 0.095 * sy)), mEll(q - R, vec2(0.072, 0.095 * sy)));
    d = min(d, min(mArc(q, vec2(-0.055, 0.1), 0.055), mArc(q, vec2(0.055, 0.1), 0.055)) - th * 0.8);
  } else if (e < 2.5) {
    d = min(min(mSeg(q, L + vec2(-0.08, -0.07), L + vec2(0.06, 0.0)), mSeg(q, L + vec2(0.06, 0.0), L + vec2(-0.08, 0.07))),
            min(mSeg(q, R + vec2(0.08, -0.07), R + vec2(-0.06, 0.0)), mSeg(q, R + vec2(-0.06, 0.0), R + vec2(0.08, 0.07)))) - th;
    d = min(d, mEll(q - vec2(0.0, 0.14), vec2(0.07, 0.05)));
  } else if (e < 3.5) {
    blush = 0.0;
    d = min(mSeg(q, L - vec2(0.08, 0.0), L + vec2(0.08, 0.0)), mSeg(q, R - vec2(0.08, 0.0), R + vec2(0.08, 0.0))) - th;
    d = min(d, mSeg(q, vec2(-0.05, 0.13), vec2(0.05, 0.13)) - th * 0.8);
  } else if (e < 4.5) {
    blush = 0.6;
    d = min(mEll(q - L, vec2(0.095, 0.115)), mEll(q - R, vec2(0.095, 0.115)));
    d = min(d, abs(length(q - vec2(0.0, 0.15)) - 0.055) - th);
  } else {
    d = min(min(mSeg(q, L + vec2(-0.085, 0.03), L + vec2(0.0, -0.05)), mSeg(q, L + vec2(0.0, -0.05), L + vec2(0.085, 0.03))),
            min(mSeg(q, R + vec2(-0.085, 0.03), R + vec2(0.0, -0.05)), mSeg(q, R + vec2(0.0, -0.05), R + vec2(0.085, 0.03)))) - th;
    d = min(d, mArc(q, vec2(0.0, 0.06), 0.1) - th);
  }
  float ink = mInk(d);
  float b = min(mEll(q - vec2(-0.5, 0.1), vec2(0.13, 0.075)), mEll(q - vec2(0.5, 0.1), vec2(0.13, 0.075)));
  float bl2 = (1.0 - smoothstep(-0.03, 0.03, b)) * blush;
  return vec2(ink, bl2);
}
`;

const FRAG_COLOR = /* glsl */ `
#include <color_fragment>
{
  vec3 lp = vMochiLocal;
  float nz = mNoise(lp.xz * 6.0 + lp.y * 3.0);
  diffuseColor.rgb *= 0.955 + 0.07 * nz;
  float speck = step(1.0 - uLook.z, mHash(floor(lp.xz * 48.0) + floor(lp.y * 48.0) * 7.0));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.99, 0.96), speck * 0.28 * smoothstep(0.0, 0.25, lp.y));
  if (vMochiFace.x > 0.5) {
    float top = smoothstep(uFaceGeo.w, uFaceGeo.w + 0.05, lp.y);
    vec2 q = (lp.xz - uFaceGeo.xy) / max(uFaceGeo.z, 1e-3);
    vec2 fa = mochiFace(q, vMochiFace.x, vMochiFace.y) * top;
    float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
    vec3 inkC = lum < 0.33 ? vec3(0.98, 0.92, 0.86) : vec3(0.24, 0.15, 0.12);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.52, 0.58), fa.y * 0.42);
    diffuseColor.rgb = mix(diffuseColor.rgb, inkC, fa.x);
  }
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.98, 0.94), clamp(vMochiFace.w, 0.0, 1.0) * 0.55);
}
`;

const FRAG_EMISSIVE = /* glsl */ `
#include <emissivemap_fragment>
{
  vec3 mv = vViewPosition;
  float ml = length(mv);
  vec3 mvd = ml > 1e-5 ? mv / ml : vec3(0.0, 0.0, 1.0);
  float fres = 1.0 - clamp(dot(normal, mvd), 0.0, 1.0);
  totalEmissiveRadiance += diffuseColor.rgb * (uLook.x + uLook.y * fres * fres);
}
`;

/**
 * もちの材質を作る。face：{ cx, cz, scale, minY }（顔を描く天面の場所。ローカルの x・z と、描き始める高さ）。
 * look：{ glow（内側からのほのかな明るさ）, rim（ふちの明るさ）, dust（粉の粒の量 0〜0.2）}。
 */
export function createMochiMaterial({ face = null, glow = 0.1, rim = 0.22, dust = 0.025, roughness = 0.62, sheen = 0.7 } = {}) {
  const faceGeo = { value: new THREE.Vector4(face?.cx ?? 0, face?.cz ?? 0, face?.scale ?? 1, face?.minY ?? 1e3) };
  const look = { value: new THREE.Vector4(glow, rim, dust, 0) };
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness, metalness: 0, sheen, sheenRoughness: 0.55, sheenColor: new THREE.Color(0xfff6ea),
  });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = mochiUniforms.uTime;
    sh.uniforms.uBreath = mochiUniforms.uBreath;
    sh.uniforms.uFaceGeo = faceGeo;
    sh.uniforms.uLook = look;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMochiLocal;\nvarying vec4 vMochiFace;\n' + DEFORM)
      .replace('#include <beginnormal_vertex>', NORMAL)
      .replace('#include <begin_vertex>', 'vec3 transformed = mochiP0;\nvMochiLocal = vec3(position.x * aJigC.w, position.y, position.z);\nvMochiFace = aFace;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <color_fragment>', FRAG_COLOR)
      .replace('#include <emissivemap_fragment>', FRAG_EMISSIVE);
  };
  mat.customProgramCacheKey = () => 'mochi-v1';
  mat.userData.faceGeo = faceGeo;
  mat.userData.look = look;
  return mat;
}

/** 影に同じ変形を入れるための深度材質。 */
export function createMochiDepthMaterial() {
  const mat = new THREE.MeshDepthMaterial();
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = mochiUniforms.uTime;
    sh.uniforms.uBreath = mochiUniforms.uBreath;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + DEFORM)
      .replace('#include <begin_vertex>', 'vec3 transformed = mochiDeform(position);');
  };
  mat.customProgramCacheKey = () => 'mochi-depth-v1';
  return mat;
}
