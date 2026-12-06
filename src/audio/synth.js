// 音源と効果音。音声ファイルは使わず、Web Audio のオシレーターとノイズで鳴らす。
// どの関数も (ctx, out, t, p) の形：out はミキサーの系統（{ dry, wet }）、t は鳴らす時刻（ctx.currentTime 基準）。
// p は { f（Hz）or m（MIDI）, dur, vel（0〜1）, pan（-1〜1）, rev（リバーブへの送り 0〜1） } など。
// 値はすべて fin() で確かめてから使う（NaN が AudioParam に入ると、その音はもう鳴らない）。

const fin = (x, d) => (typeof x === 'number' && Number.isFinite(x) ? x : d);
export const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const FLOOR = 0.0001; // 指数ランプは 0 に向かえないので、ここまで下げる

const noiseCache = new WeakMap();
function noiseBuffer(ctx) {
  let b = noiseCache.get(ctx);
  if (!b) {
    const n = ctx.sampleRate * 1.5;
    b = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = b.getChannelData(0);
    let s = 22222;
    for (let i = 0; i < n; i++) d[i] = ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
    noiseCache.set(ctx, b);
  }
  return b;
}

/** node → 音量 → 定位 → out.dry（と、rev があれば out.wet）につなぐ。音量の GainNode を返す。 */
function route(ctx, node, out, p) {
  const g = ctx.createGain();
  g.gain.value = 0;
  let last = node.connect(g);
  if (p.pan) {
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.max(-1, Math.min(1, fin(p.pan, 0)));
    last = last.connect(pan);
  }
  last.connect(out.dry);
  const rev = fin(p.rev, 0);
  if (rev > 0) { const s = ctx.createGain(); s.gain.value = rev; last.connect(s).connect(out.wet); }
  return g;
}

/** 立ち上がり a、減衰 d で peak から消える（打楽器・効果音の形）。 */
function perc(param, t, peak, a, d) {
  param.setValueAtTime(FLOOR, t);
  param.linearRampToValueAtTime(Math.max(FLOOR, peak), t + a);
  param.exponentialRampToValueAtTime(FLOOR, t + a + d);
}
/** 立ち上がり a、保持、離して r で消える（持続音の形）。 */
function adsr(param, t, peak, a, hold, r) {
  param.setValueAtTime(FLOOR, t);
  param.linearRampToValueAtTime(Math.max(FLOOR, peak), t + a);
  param.setValueAtTime(Math.max(FLOOR, peak), t + a + hold);
  param.exponentialRampToValueAtTime(FLOOR, t + a + hold + r);
}

function osc(ctx, type, f, t, end) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(Math.max(1, f), t);
  o.start(t);
  o.stop(end + 0.05);
  return o;
}

function noise(ctx, t, end) {
  const s = ctx.createBufferSource();
  s.buffer = noiseBuffer(ctx);
  s.loop = true;
  s.start(t, Math.random() * 1.2);
  s.stop(end + 0.05);
  return s;
}

function filter(ctx, type, f, q = 0.8) {
  const b = ctx.createBiquadFilter();
  b.type = type;
  b.frequency.value = Math.max(10, f);
  b.Q.value = q;
  return b;
}

const hz = (p, def) => fin(p.f, p.m !== undefined ? mtof(fin(p.m, 69)) : def);

// ---------------------------------------------------------------- 楽器（シーケンサーから使う）
export const INSTRUMENTS = {
  /** 矩形波のリード（チップチューン寄り）。 */
  lead(ctx, out, t, p) {
    const f = hz(p, 440), dur = fin(p.dur, 0.25), vel = fin(p.vel, 0.8);
    const o = osc(ctx, 'square', f, t, t + dur + 0.2);
    const lp = filter(ctx, 'lowpass', Math.min(9000, f * 6), 0.7);
    const g = route(ctx, o.connect(lp), out, { rev: 0.18, ...p });
    adsr(g.gain, t, 0.14 * vel, 0.006, Math.max(0, dur - 0.03), 0.12);
  },
  /** のこぎり波のベース（フィルターで弾く）。 */
  bass(ctx, out, t, p) {
    const f = hz(p, 55), dur = fin(p.dur, 0.25), vel = fin(p.vel, 0.8);
    const o = osc(ctx, 'sawtooth', f, t, t + dur + 0.15);
    const lp = filter(ctx, 'lowpass', 900, 3);
    lp.frequency.setValueAtTime(220 + 2200 * vel, t);
    lp.frequency.exponentialRampToValueAtTime(260, t + 0.18);
    const g = route(ctx, o.connect(lp), out, p);
    adsr(g.gain, t, 0.3 * vel, 0.004, Math.max(0, dur - 0.04), 0.08);
  },
  /** 少しずらした 3 本ののこぎり波のパッド（和音向け）。 */
  pad(ctx, out, t, p) {
    const f = hz(p, 220), dur = fin(p.dur, 1), vel = fin(p.vel, 0.6);
    const lp = filter(ctx, 'lowpass', 1800, 0.5);
    const mix = ctx.createGain();
    for (const det of [-9, 0, 8]) { const o = osc(ctx, 'sawtooth', f, t, t + dur + 0.8); o.detune.value = det; o.connect(mix); }
    mix.gain.value = 0.33;
    const g = route(ctx, mix.connect(lp), out, { rev: 0.35, ...p });
    adsr(g.gain, t, 0.08 * vel, 0.12, Math.max(0, dur - 0.12), 0.6);
  },
  /** 弾いた音（三角波＋短い倍音）。アルペジオ・メロディに。 */
  pluck(ctx, out, t, p) {
    const f = hz(p, 440), vel = fin(p.vel, 0.8);
    const o = osc(ctx, 'triangle', f, t, t + 0.6);
    const o2 = osc(ctx, 'sine', f * 2, t, t + 0.25);
    const m = ctx.createGain();
    o.connect(m); o2.connect(m);
    const g = route(ctx, m, out, { rev: 0.2, ...p });
    perc(g.gain, t, 0.25 * vel, 0.003, 0.45);
  },
  /** 鐘（FM）。完成・ご褒美の合図に。 */
  bell(ctx, out, t, p) {
    const f = hz(p, 880), vel = fin(p.vel, 0.7), dur = fin(p.dur, 1.4);
    const car = osc(ctx, 'sine', f, t, t + dur);
    const mod = osc(ctx, 'sine', f * 3.5, t, t + dur);
    const mg = ctx.createGain();
    mg.gain.setValueAtTime(f * 2.2, t);
    mg.gain.exponentialRampToValueAtTime(Math.max(1, f * 0.05), t + dur);
    mod.connect(mg).connect(car.frequency);
    const g = route(ctx, car, out, { rev: 0.35, ...p });
    perc(g.gain, t, 0.18 * vel, 0.002, dur);
  },
  /** マリンバ風（正弦波＋4 倍音の速い減衰）。やわらかい木の音。 */
  marimba(ctx, out, t, p) {
    const f = hz(p, 523), vel = fin(p.vel, 0.8);
    const o = osc(ctx, 'sine', f, t, t + 0.7);
    const o2 = osc(ctx, 'sine', f * 4, t, t + 0.12);
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.35, t);
    g2.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    const m = ctx.createGain();
    o.connect(m); o2.connect(g2).connect(m);
    const g = route(ctx, m, out, { rev: 0.22, ...p });
    perc(g.gain, t, 0.3 * vel, 0.003, 0.55);
  },
  /** 笛（正弦波＋ゆるいビブラート＋息の音）。メロディに。 */
  flute(ctx, out, t, p) {
    const f = hz(p, 660), dur = fin(p.dur, 0.3), vel = fin(p.vel, 0.7);
    const o = osc(ctx, 'sine', f, t, t + dur + 0.25);
    const o2 = osc(ctx, 'triangle', f * 2, t, t + dur + 0.25);
    const lfo = osc(ctx, 'sine', 5.2, t, t + dur + 0.25);
    const lg = ctx.createGain();
    lg.gain.setValueAtTime(0, t);
    lg.gain.linearRampToValueAtTime(f * 0.006, t + Math.min(0.25, dur));
    lfo.connect(lg);
    lg.connect(o.frequency); lg.connect(o2.frequency);
    const m = ctx.createGain();
    const m2 = ctx.createGain();
    m2.gain.value = 0.12;
    o.connect(m); o2.connect(m2).connect(m);
    const n = noise(ctx, t, t + 0.12);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.05 * vel, t);
    ng.gain.exponentialRampToValueAtTime(0.0005, t + 0.1);
    n.connect(filter(ctx, 'bandpass', f * 2, 1.2)).connect(ng).connect(m);
    const g = route(ctx, m, out, { rev: 0.3, ...p });
    adsr(g.gain, t, 0.16 * vel, 0.03, Math.max(0, dur - 0.05), 0.18);
  },
  kick(ctx, out, t, p) {
    const vel = fin(p.vel, 0.9);
    const o = osc(ctx, 'sine', 150, t, t + 0.45);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    const g = route(ctx, o, out, p);
    perc(g.gain, t, 0.9 * vel, 0.002, 0.38);
  },
  snare(ctx, out, t, p) {
    const vel = fin(p.vel, 0.8);
    const n = noise(ctx, t, t + 0.25);
    const g = route(ctx, n.connect(filter(ctx, 'bandpass', 1800, 0.7)), out, { rev: 0.15, ...p });
    perc(g.gain, t, 0.5 * vel, 0.001, 0.18);
    const o = osc(ctx, 'triangle', 190, t, t + 0.15);
    const g2 = route(ctx, o, out, p);
    perc(g2.gain, t, 0.3 * vel, 0.001, 0.09);
  },
  hat(ctx, out, t, p) {
    const vel = fin(p.vel, 0.6), open = !!p.open;
    const n = noise(ctx, t, t + (open ? 0.35 : 0.08));
    const g = route(ctx, n.connect(filter(ctx, 'highpass', 7500, 0.7)), out, p);
    perc(g.gain, t, 0.22 * vel, 0.001, open ? 0.3 : 0.05);
  },
};

// ---------------------------------------------------------------- 効果音（audio.sfx(name) で鳴らす）
// 作品に合わせて足す・作り替える。名前はゲームの出来事に合わせる（coin, hit, gameover …）。
export const SFX = {
  ui_move(ctx, out, t) { INSTRUMENTS.pluck(ctx, out, t, { f: 1320, vel: 0.35, rev: 0 }); },
  ui_ok(ctx, out, t) { INSTRUMENTS.pluck(ctx, out, t, { f: 988, vel: 0.5 }); INSTRUMENTS.pluck(ctx, out, t + 0.06, { f: 1480, vel: 0.5 }); },
  ui_back(ctx, out, t) { INSTRUMENTS.pluck(ctx, out, t, { f: 880, vel: 0.45 }); INSTRUMENTS.pluck(ctx, out, t + 0.06, { f: 587, vel: 0.45 }); },
  pause(ctx, out, t) { INSTRUMENTS.bell(ctx, out, t, { f: 784, vel: 0.9, dur: 0.6 }); },
  // ---------------- もちもちの音
  /** もちブロックに当たった「もちっ」：やわらかい音程の上がり下がり＋息。pitch はコンボの音階。 */
  squish(ctx, out, t, p = {}) {
    const k = fin(p.pitch, 1), vel = fin(p.vel, 1);
    const o = osc(ctx, 'triangle', 330 * k, t, t + 0.25);
    o.frequency.setValueAtTime(260 * k, t);
    o.frequency.exponentialRampToValueAtTime(560 * k, t + 0.035);
    o.frequency.exponentialRampToValueAtTime(400 * k, t + 0.16);
    const lp = filter(ctx, 'lowpass', 1800 * Math.min(2, k), 0.9);
    const g = route(ctx, o.connect(lp), out, { rev: 0.12, ...p });
    perc(g.gain, t, 0.32 * vel, 0.004, 0.18);
    const s = osc(ctx, 'sine', 523 * k, t + 0.01, t + 0.4);
    const g2 = route(ctx, s, out, { rev: 0.25, ...p });
    perc(g2.gain, t + 0.01, 0.12 * vel, 0.004, 0.32);
    const n = noise(ctx, t, t + 0.08);
    const g3 = route(ctx, n.connect(filter(ctx, 'bandpass', 900, 1.4)), out, p);
    perc(g3.gain, t, 0.12 * vel, 0.002, 0.05);
  },
  /** はじけた「ぽんっ」。 */
  pop(ctx, out, t, p = {}) {
    const k = fin(p.pitch, 1), vel = fin(p.vel, 1);
    const o = osc(ctx, 'sine', 380 * k, t, t + 0.18);
    o.frequency.exponentialRampToValueAtTime(980 * k, t + 0.03);
    o.frequency.exponentialRampToValueAtTime(620 * k, t + 0.12);
    const g = route(ctx, o, out, { rev: 0.15, ...p });
    perc(g.gain, t, 0.36 * vel, 0.002, 0.12);
    const n = noise(ctx, t, t + 0.05);
    const g2 = route(ctx, n.connect(filter(ctx, 'highpass', 2500, 0.7)), out, p);
    perc(g2.gain, t, 0.1 * vel, 0.001, 0.03);
  },
  /** パドルの「ぼよん」：低い音がぶるぶる揺れる。 */
  boing(ctx, out, t, p = {}) {
    const k = fin(p.pitch, 1), vel = fin(p.vel, 1);
    const o = osc(ctx, 'sine', 120 * k, t, t + 0.5);
    o.frequency.setValueAtTime(110 * k, t);
    o.frequency.exponentialRampToValueAtTime(250 * k, t + 0.05);
    o.frequency.exponentialRampToValueAtTime(165 * k, t + 0.38);
    const lfo = osc(ctx, 'sine', 13, t, t + 0.5);
    const lg = ctx.createGain();
    lg.gain.setValueAtTime(38 * k, t);
    lg.gain.exponentialRampToValueAtTime(1, t + 0.42);
    lfo.connect(lg).connect(o.frequency);
    const o2 = osc(ctx, 'triangle', 250 * k, t, t + 0.3);
    o2.frequency.exponentialRampToValueAtTime(330 * k, t + 0.2);
    const m = ctx.createGain();
    const m2 = ctx.createGain(); m2.gain.value = 0.25;
    o.connect(m); o2.connect(m2).connect(m);
    const g = route(ctx, m, out, { rev: 0.12, ...p });
    perc(g.gain, t, 0.5 * vel, 0.004, 0.4);
  },
  /** ねばねばのパドルにくっつく「ねばっ」。 */
  sticky(ctx, out, t, p = {}) {
    const k = fin(p.pitch, 1);
    const o = osc(ctx, 'sine', 200 * k, t, t + 0.4);
    o.frequency.exponentialRampToValueAtTime(140 * k, t + 0.3);
    const lfo = osc(ctx, 'sine', 22, t, t + 0.4);
    const lg = ctx.createGain(); lg.gain.value = 25;
    lfo.connect(lg).connect(o.frequency);
    const g = route(ctx, o.connect(filter(ctx, 'lowpass', 900)), out, p);
    perc(g.gain, t, 0.4, 0.01, 0.32);
    SFX.puff(ctx, out, t, { pitch: 0.8 });
  },
  /** 壁（もちの土手）の「ぽふ」。 */
  puff(ctx, out, t, p = {}) {
    const k = fin(p.pitch, 1);
    const n = noise(ctx, t, t + 0.12);
    const g = route(ctx, n.connect(filter(ctx, 'lowpass', 520 * k, 0.8)), out, p);
    perc(g.gain, t, 0.42, 0.003, 0.1);
    const o = osc(ctx, 'sine', 150 * k, t, t + 0.12);
    o.frequency.exponentialRampToValueAtTime(90 * k, t + 0.1);
    const g2 = route(ctx, o, out, p);
    perc(g2.gain, t, 0.22, 0.002, 0.09);
  },
  /** かちかちの切りもちに当たった「こつん」。 */
  tok(ctx, out, t, p = {}) {
    const k = fin(p.pitch, 1);
    const o = osc(ctx, 'triangle', 820 * k, t, t + 0.1);
    o.frequency.exponentialRampToValueAtTime(600 * k, t + 0.05);
    const g = route(ctx, o, out, { rev: 0.1, ...p });
    perc(g.gain, t, 0.3, 0.001, 0.06);
    const n = noise(ctx, t, t + 0.04);
    const g2 = route(ctx, n.connect(filter(ctx, 'bandpass', 2600, 2)), out, p);
    perc(g2.gain, t, 0.2, 0.001, 0.025);
  },
  /** ふくらむ「ぷくっ」。 */
  swell(ctx, out, t, p = {}) {
    const k = fin(p.pitch, 1);
    const o = osc(ctx, 'sine', 260 * k, t + 0.04, t + 0.35);
    o.frequency.setValueAtTime(260 * k, t + 0.04);
    o.frequency.exponentialRampToValueAtTime(720 * k, t + 0.22);
    const lfo = osc(ctx, 'sine', 16, t, t + 0.35);
    const lg = ctx.createGain(); lg.gain.value = 18 * k;
    lfo.connect(lg).connect(o.frequency);
    const g = route(ctx, o, out, { rev: 0.18, ...p });
    adsr(g.gain, t + 0.04, 0.2, 0.05, 0.1, 0.1);
  },
  /** 糸が切れる「ぷちっ」。 */
  snap(ctx, out, t, p = {}) {
    const k = fin(p.pitch, 1), vel = fin(p.vel, 1);
    const o = osc(ctx, 'sine', 1500 * k, t, t + 0.06);
    o.frequency.exponentialRampToValueAtTime(520 * k, t + 0.035);
    const g = route(ctx, o, out, p);
    perc(g.gain, t, 0.26 * vel, 0.001, 0.04);
    const n = noise(ctx, t, t + 0.03);
    const g2 = route(ctx, n.connect(filter(ctx, 'highpass', 4000, 0.7)), out, p);
    perc(g2.gain, t, 0.12 * vel, 0.001, 0.015);
  },
  /** 発射「ぽーん」。 */
  launch(ctx, out, t, p = {}) {
    const o = osc(ctx, 'sine', 330, t, t + 0.35);
    o.frequency.exponentialRampToValueAtTime(880, t + 0.12);
    const g = route(ctx, o, out, { rev: 0.2, ...p });
    perc(g.gain, t, 0.3, 0.005, 0.25);
    INSTRUMENTS.marimba(ctx, out, t + 0.05, { f: 1047, vel: 0.5 });
  },
  /** ステージのはじめに、もちが落ちてくる「ぽてっ」。 */
  drop(ctx, out, t, p = {}) {
    const k = fin(p.pitch, 1);
    const o = osc(ctx, 'sine', 210 * k, t, t + 0.16);
    o.frequency.exponentialRampToValueAtTime(95 * k, t + 0.12);
    const g = route(ctx, o, out, p);
    perc(g.gain, t, 0.3, 0.003, 0.12);
    const n = noise(ctx, t, t + 0.06);
    const g2 = route(ctx, n.connect(filter(ctx, 'lowpass', 700)), out, p);
    perc(g2.gain, t, 0.18, 0.002, 0.05);
  },
  /** 白玉が手前に落ちた「ひゅ〜」。 */
  fall(ctx, out, t) {
    const o = osc(ctx, 'sine', 760, t, t + 0.6);
    o.frequency.exponentialRampToValueAtTime(220, t + 0.5);
    const g = route(ctx, o, out, { rev: 0.2 });
    adsr(g.gain, t, 0.16, 0.02, 0.3, 0.2);
  },
  /** 毛氈に落ちた「ぺちゃ」。 */
  splat(ctx, out, t) {
    const n = noise(ctx, t, t + 0.2);
    const g = route(ctx, n.connect(filter(ctx, 'lowpass', 1100, 1.2)), out, { rev: 0.1 });
    perc(g.gain, t, 0.45, 0.002, 0.16);
    const o = osc(ctx, 'sine', 180, t, t + 0.2);
    o.frequency.exponentialRampToValueAtTime(70, t + 0.15);
    const g2 = route(ctx, o, out, {});
    perc(g2.gain, t, 0.35, 0.002, 0.14);
  },
  /** のこりが減った。 */
  lose(ctx, out, t) {
    [[0, 659], [0.14, 587], [0.28, 494], [0.46, 392]].forEach(([dt, f]) => INSTRUMENTS.marimba(ctx, out, t + dt, { f, vel: 0.75 }));
  },
  /** おたすけもちが落ちてきた。 */
  itemDrop(ctx, out, t) {
    INSTRUMENTS.marimba(ctx, out, t, { f: 1175, vel: 0.5 });
    INSTRUMENTS.marimba(ctx, out, t + 0.07, { f: 1568, vel: 0.45 });
  },
  /** おたすけもちを取った。 */
  item(ctx, out, t) {
    [784, 988, 1175, 1568].forEach((f, i) => INSTRUMENTS.bell(ctx, out, t + i * 0.05, { f, vel: 0.45, dur: 0.6 }));
  },
  /** のびーる（伸びる音）。 */
  stretchy(ctx, out, t) {
    const o = osc(ctx, 'sine', 200, t, t + 0.5);
    o.frequency.exponentialRampToValueAtTime(520, t + 0.35);
    const lfo = osc(ctx, 'sine', 9, t, t + 0.5);
    const lg = ctx.createGain(); lg.gain.value = 22;
    lfo.connect(lg).connect(o.frequency);
    const g = route(ctx, o, out, { rev: 0.2 });
    adsr(g.gain, t, 0.22, 0.03, 0.25, 0.15);
  },
  /** のびーるが終わって縮む。 */
  shrink(ctx, out, t) {
    const o = osc(ctx, 'sine', 480, t, t + 0.4);
    o.frequency.exponentialRampToValueAtTime(190, t + 0.3);
    const g = route(ctx, o, out, { rev: 0.15 });
    adsr(g.gain, t, 0.16, 0.02, 0.18, 0.12);
  },
  /** ふえる「ぷにゅにゅ」。 */
  split(ctx, out, t) {
    [0, 0.07, 0.14].forEach((dt, i) => SFX.pop(ctx, out, t + dt, { pitch: 1 + i * 0.26, vel: 0.8 }));
  },
  /** ステージクリア（ペンタトニックの上り＋鐘）。 */
  clear(ctx, out, t) {
    const notes = [523, 587, 659, 784, 880, 1047, 1175, 1319];
    notes.forEach((f, i) => INSTRUMENTS.marimba(ctx, out, t + i * 0.07, { f, vel: 0.7 }));
    [1047, 1319, 1568].forEach((f) => INSTRUMENTS.bell(ctx, out, t + 0.6, { f, vel: 0.55, dur: 1.6 }));
    INSTRUMENTS.pad(ctx, out, t + 0.6, { f: 262, vel: 0.5, dur: 1.2 });
    INSTRUMENTS.pad(ctx, out, t + 0.6, { f: 330, vel: 0.5, dur: 1.2 });
    INSTRUMENTS.pad(ctx, out, t + 0.6, { f: 392, vel: 0.5, dur: 1.2 });
  },
  /** ゲームオーバー。 */
  gameover(ctx, out, t) {
    [[0, 784], [0.22, 659], [0.44, 587], [0.66, 523], [0.95, 392]].forEach(([dt, f]) => INSTRUMENTS.flute(ctx, out, t + dt, { f, vel: 0.7, dur: dt > 0.9 ? 0.9 : 0.2 }));
    INSTRUMENTS.pad(ctx, out, t + 0.95, { f: 196, vel: 0.5, dur: 1.4 });
    INSTRUMENTS.pad(ctx, out, t + 0.95, { f: 262, vel: 0.5, dur: 1.4 });
  },
};
