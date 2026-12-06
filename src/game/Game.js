// もちもちブロック崩し：流れ（タイトル → 遊ぶ → クリア → 次のステージ／ゲームオーバー）と、入力をパドルの操作に直すところ。
// 形は雛形のまま：async init()・step(dt)（描画しない）・render(dt)・STATES と setState()・snapshot()。
import * as THREE from 'three';
import { events } from '../core/events.js';
import { createStore } from '../core/save.js';
import { t, onLangChange } from '../core/i18n.js';
import { Board, F } from './Board.js';
import { Effects } from './Effects.js';
import { Arena } from './Arena.js';
import { BLOCKS, ITEMS } from './stages.js';
import { mochiUniforms } from './mochi/material.js';

const LIVES = 3;

// 状態の表（雛形の説明は modules.md）。clear：ステージクリアの演出（動きは止め、ボタンだけ通す）。over：ゲームオーバーの窓
export const STATES = {
  title: { title: true, input: 'menu', music: 'title' },
  play: { hud: true, touch: true, input: 'play', music: 'play' },
  clear: { hud: true, touch: true, input: 'actions', music: 'play', duck: true },
  paused: { hud: true, input: 'menu', modal: 'pause', duck: true },
  over: { hud: true, input: 'menu', modal: 'over', duck: true },
};

export class Game {
  constructor({ renderer, input, audio, screens, touch, hud }) {
    Object.assign(this, { renderer, input, audio, screens, touch, hud });
    this.save = createStore('mochi-breakout.save', { best: 0, bestStage: 1 }, 1);
    this.time = 0;
    this.state = 'title';
    this.score = 0;
    this.lives = LIVES;
    this.stage = 1;
    this.autopilot = false; // 確認・撮影用：パドルが白玉を追い、自動で発射する（__dev.game.autopilot = true）

    const scene = (this.scene = new THREE.Scene());
    this.camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.5, 400);
    this.board = new Board(scene, renderer);

    // 「もちっ」などの文字の層（HUD より下）
    const ui = document.getElementById('ui');
    ui.insertAdjacentHTML('afterbegin', '<div id="fx"></div>');
    this.fxRoot = ui.querySelector('#fx');

    this.effects = new Effects(scene, this.camera, this.fxRoot);
    this.arena = new Arena(scene, {
      audio, effects: this.effects, board: this.board,
      hooks: {
        score: (n) => this.addScore(n),
        allLost: () => this.onAllLost(),
        cleared: () => this.onCleared(),
        item: (type, x, z) => this.onItem(type, x, z),
      },
    });

    renderer.setScene(scene, this.camera);
    renderer.setLook({ exposure: 0.94, bloomStrength: 0.12, bloomRadius: 0.5, bloomThreshold: 0.96, vignette: 0.32, saturation: 1.04, contrast: 1.02, lift: [0.025, 0.014, 0.012], gain: [1.0, 0.985, 0.97] });
    renderer.onResize = (w, h) => this.frame(w, h);
    this.frame(innerWidth, innerHeight);

    // ゲームオーバーの窓
    screens.addModal('over', `
<section id="m-over" class="modal hidden"><div class="card over">
  <h2 data-i18n="over.title">${t('over.title')}</h2>
  <p class="over-stage"></p>
  <p class="over-score"></p>
  <p class="over-best"></p>
  <button data-act="retry" data-i18n="over.retry">${t('over.retry')}</button>
  <button data-act="toTitle" data-i18n="pause.toTitle">${t('pause.toTitle')}</button>
</div></section>`);
    // タイトルのハイスコア
    screens.title.querySelector('.menu').insertAdjacentHTML('afterend', '<p class="best"></p>');
    this.bestEl = screens.title.querySelector('.best');
    onLangChange(() => { this.arena.refreshLabels(); this.updateBest(); this.fillOver(); });

    this.bindPointer();
  }

  async init() {
    await Promise.race([document.fonts?.ready, new Promise((r) => setTimeout(r, 2500))]);
    this.arena.refreshLabels(); // 名札は Web フォントが届いてから描き直す
    this.reset();
    this.setState('title');
  }

  /** 遊ぶ面がちょうど収まるカメラ（縦長の画面は HUD のぶん上を空ける）。 */
  frame(w, h) {
    const portrait = w / h < 0.9;
    this.view = this.board.frame(this.camera, w, h, portrait
      ? { pitch: 1.12, marginTop: 0.075, marginBottom: 0.025, marginX: 0.015 }
      : { pitch: 1.06, marginTop: 0.045, marginBottom: 0.03, marginX: 0.04 });
    this.camBase = this.camera.position.clone();
    this.camTarget = new THREE.Vector3(0, 0, this.view.tz);
    this.portrait = portrait;
    this.board.layoutCrowd(this.camera, w, h, portrait, { top: 0.075, bottom: 0.985 });
  }

  // ------------------------------------------------------------ マウス・タッチでパドルを動かす
  bindPointer() {
    const el = this.renderer.domElement;
    this.mouse = { x: 0, y: 0, on: false };
    el.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.mouse.x = e.clientX; this.mouse.y = e.clientY; this.mouse.on = true;
    });
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.mouse.x = e.clientX; this.mouse.y = e.clientY; this.mouse.on = true;
    });
    this.touchState = null;
    this.tapLaunch = false;
    el.addEventListener('touchstart', (e) => {
      const tc = e.changedTouches[0];
      if (!tc || this.touchState) return;
      this.mouse.on = false;
      this.touchState = { id: tc.identifier, x: tc.clientX, y: tc.clientY, sx: tc.clientX, sy: tc.clientY, t0: performance.now(), moved: 0 };
      this.touchTarget = this.arena.paddle.x;
    }, { passive: true });
    el.addEventListener('touchmove', (e) => {
      const S = this.touchState;
      if (!S) return;
      for (const tc of e.changedTouches) {
        if (tc.identifier !== S.id) continue;
        const dx = tc.clientX - S.x;
        S.moved += Math.abs(dx) + Math.abs(tc.clientY - S.y);
        S.x = tc.clientX; S.y = tc.clientY;
        this.touchTarget += dx * this.worldPerPx() * 1.15;
      }
    }, { passive: true });
    const end = (e) => {
      const S = this.touchState;
      if (!S) return;
      for (const tc of e.changedTouches) {
        if (tc.identifier !== S.id) continue;
        if (S.moved < 14 && performance.now() - S.t0 < 350) this.tapLaunch = true;
        this.touchState = null;
      }
    };
    el.addEventListener('touchend', end, { passive: true });
    el.addEventListener('touchcancel', end, { passive: true });
  }

  /** 画面の 1 px が、パドルの所で何単位か。 */
  worldPerPx() {
    const a = new THREE.Vector3(-1, 0, F.paddleZ).project(this.camera);
    const b = new THREE.Vector3(1, 0, F.paddleZ).project(this.camera);
    const px = Math.abs(b.x - a.x) * 0.5 * innerWidth;
    return px > 1 ? 2 / px : 0.02;
  }

  /** マウスの指す所の x（パドルの高さの平面）。 */
  mouseWorldX() {
    const ndc = new THREE.Vector2((this.mouse.x / innerWidth) * 2 - 1, -(this.mouse.y / innerHeight) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3();
    return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.25), hit) ? hit.x : null;
  }

  // ------------------------------------------------------------ 流れ
  reset() {
    this.effects.clear();
    this.arena.newGame();
    this.arena.loadStage(1, { drop: false });
    this.arena.titleMode();
    this.score = 0;
    this.lives = LIVES;
    this.stage = 1;
    this.waitT = 0;
    this.overT = 0;
    this.hud.hideBanner();
    this.hud.setScore(0);
    this.hud.setStage(1);
    this.hud.setLives(LIVES);
    this.hud.setPowers([]);
    this.hud.setPrompt(null);
    this.updateBest();
  }

  start(opts = {}) {
    this.effects.clear();
    this.score = 0;
    this.lives = LIVES;
    this.stage = Math.max(1, opts.stage | 0 || 1);
    this.waitT = 0;
    this.overT = 0;
    this.newBest = false;
    this.arena.newGame();
    this.arena.loadStage(this.stage, { drop: true });
    this.arena.serve();
    this.hud.setScore(0);
    this.hud.setStage(this.stage);
    this.hud.setLives(this.lives);
    const n = this.stage;
    this.hud.showBanner(() => t('banner.stage', { n }), () => t('banner.go'), 1.8);
    this.setState('play');
  }

  /** 状態を変える。画面・HUD・タッチ・入力・曲の出し入れは STATES の表と、ここだけで行う。 */
  setState(s) {
    const S = STATES[s];
    if (!S) throw new Error('状態がありません: ' + s);
    const prev = this.state;
    this.state = s;
    this.screens.showTitle(!!S.title);
    this.hud.show(!!S.hud);
    this.touch.setVisible(!!S.touch);
    this.input.mode = S.input || 'menu';
    if (!S.modal) this.screens.closeAll();
    else if (!this.screens.isOpen(S.modal)) this.screens.open(S.modal);
    if (S.music) this.audio.music(S.music);
    this.audio.duck(!!S.duck);
    this[`enter_${s}`]?.(prev);
    if (prev !== s) events.emit('state', { from: prev, to: s });
  }

  enter_play(prev) { if (prev !== 'paused') this.grace = 0.25; } // メニューの決定でそのまま発射しないように
  enter_paused() { this.audio.sfx('pause'); }
  enter_over() {
    this.audio.stopMusic();
    this.audio.sfx('gameover');
    this.overGuard = 0.6;
    this.input.menu.ok = false;
    this.fillOver();
  }

  addScore(n) {
    this.score += n;
    this.hud.setScore(this.score);
    if (this.score > this.save.data.best) {
      if (!this.newBest && this.save.data.best > 0) this.newBest = true;
      this.save.data.best = this.score;
    }
  }

  onItem(type, x, z) {
    this.addScore(100);
    this.effects.pop(t('item.' + type) + '!', x, 1.5, z, { color: ITEMS[type].color === '#ffd77e' ? '#e8a028' : shade(ITEMS[type].color), size: 1.05, life: 1.0 });
    this.board.cheer(2, 4);
  }

  onAllLost() {
    if (this.state !== 'play') return;
    this.lives--;
    this.hud.setLives(this.lives);
    this.arena.paddle.body.face(4, 1.4);
    this.board.gasp();
    this.audio.sfx('lose');
    this.arena.power.sticky = Math.min(this.arena.power.sticky, 0.01);
    if (this.lives > 0) {
      const n = this.lives;
      this.hud.showBanner(() => t('banner.miss'), () => t('banner.lives', { n }), 1.4);
      this.waitT = 1.3;
    } else {
      this.overT = 1.5;
      this.hud.showBanner(() => t('banner.miss'), '', 1.4);
    }
  }

  onCleared() {
    if (this.state !== 'play') return;
    this.setState('clear');
    this.clearT = 3.0;
    // 残っていた白玉は、ぽんっと消える
    for (const b of this.arena.balls) {
      this.effects.burst(b.x, 0.3, b.z, '#fffdf8', 5, { power: 0.8, size: 0.7 });
      this.effects.puff(b.x, 0.2, b.z, 6);
    }
    this.arena.clearBalls();
    this.arena.clearItems();
    this.audio.sfx('clear');
    this.effects.rain(Object.values(BLOCKS).map((b) => b.color), 46);
    this.board.cheer(8, 7);
    this.arena.paddle.body.face(5, 3);
    const n = this.stage + 1;
    this.hud.showBanner(() => t('banner.clear'), () => t('banner.next', { n }), 2.6);
    if (n > this.save.data.bestStage) this.save.data.bestStage = n;
    this.save.save();
  }

  updateBest() {
    const b = this.save.data.best;
    this.bestEl.textContent = b > 0 ? t('title.best', { n: b }) : '';
  }

  fillOver() {
    const m = this.screens.modals.over;
    if (!m) return;
    m.querySelector('.over-stage').textContent = t('over.stage', { n: this.stage });
    m.querySelector('.over-score').textContent = t('over.score', { n: this.score });
    m.querySelector('.over-best').textContent = this.newBest ? t('over.newBest') : t('over.best', { n: this.save.data.best });
    m.querySelector('.over-best').classList.toggle('new', !!this.newBest);
  }

  step(dt) {
    const input = this.input;
    input.update(dt);
    this.time += dt;
    mochiUniforms.uTime.value = this.time;
    this[`update_${this.state}`]?.(dt);
    this.updateWorld(dt);
    this.audio.tick(dt);
    input.endFrame();
  }

  /** 入力をパドルの操作に直す。 */
  control(dt, allowLaunch = true) {
    const input = this.input;
    const ctl = { abs: null, vel: 0, launch: false };
    const mv = input.move.x;
    if (Math.abs(mv) > 0.05) { ctl.vel = mv; this.mouse.on = false; this.touchState = null; }
    else if (this.touchState || (this.touchTarget != null && input.device === 'touch')) ctl.abs = this.touchTarget;
    else if (this.mouse.on && input.device === 'kb') ctl.abs = this.mouseWorldX();
    if (this.autopilot) ctl.abs = this.arena.autoTarget();
    if (this.touchTarget != null) {
      const lim = F.xMax - this.arena.paddleHalf();
      this.touchTarget = Math.max(-lim, Math.min(lim, this.touchTarget));
    }
    this.grace = Math.max(0, (this.grace || 0) - dt);
    const want = input.pressed('launch') || this.tapLaunch || (this.autopilot && this.arena.heldCount && Math.random() < dt * 2);
    this.tapLaunch = false;
    if (allowLaunch && want && !this.grace) ctl.launch = true;
    return ctl;
  }

  update_title(dt) {
    if (this.input.menu.back && this.screens.back()) this.audio.sfx('ui_back');
    this.tapLaunch = false;
    this.arena.step(dt, { abs: Math.sin(this.time * 0.5) * 1.2 });
  }

  update_play(dt) {
    if (this.input.pressed('pause') || this.input.menu.start) { this.setState('paused'); return; }
    const ctl = this.control(dt, !this.waitT && !this.overT);
    this.arena.step(dt, ctl);
    if (this.waitT > 0) {
      this.waitT -= dt;
      if (this.waitT <= 0) { this.waitT = 0; this.arena.serve(); }
    }
    if (this.overT > 0) {
      this.overT -= dt;
      if (this.overT <= 0) {
        this.overT = 0;
        this.save.save();
        this.setState('over');
      }
    }
  }

  update_clear(dt) {
    if (this.input.pressed('pause') || this.input.menu.start) { /* 演出の間は一時停止しない（すぐ終わる） */ }
    this.arena.step(dt, { abs: null, vel: 0 });
    this.clearT -= dt;
    if (this.clearT <= 0) {
      this.stage++;
      this.arena.power = { wide: 0, sticky: 0, slow: 0 };
      this.arena.paddle.body.stT = 1;
      this.arena.paddle.body.color.set('#fff8ee');
      this.arena.paddle.body.exprBase = 1;
      this.arena.loadStage(this.stage, { drop: true });
      this.arena.serve();
      this.hud.setStage(this.stage);
      const n = this.stage;
      this.hud.showBanner(() => t('banner.stage', { n }), () => t('banner.go'), 1.6);
      this.setState('play');
    }
  }

  update_paused() {
    // 一時停止の画面がどこかで閉じられていたら、遊ぶに戻る（状態だけ残ると、タッチのボタンが出ないまま固まる）
    if (!this.screens.isOpen('pause')) { this.setState('play'); return; }
    const input = this.input;
    if (input.menu.back || input.menu.start || input.pressed('pause')) {
      if (this.screens.top !== this.screens.modals.pause) { this.screens.back(); this.audio.sfx('ui_back'); }
      else this.setState('play');
    }
  }

  update_over(dt) {
    if (this.overGuard > 0) { this.overGuard -= dt; this.input.menu.ok = false; }
    if (!this.screens.isOpen('over')) { this.reset(); this.setState('title'); return; }
    this.arena.step(dt, { abs: null, vel: 0 });
  }

  updateWorld(dt) {
    const playing = this.state !== 'title';
    // 見物もちは白玉（なければパドル）のほうを見る
    const b0 = this.arena.balls[0];
    this.board.update(dt, { lookX: b0 ? b0.x : this.arena.paddle.x, idle: !playing || this.state === 'over' });
    this.effects.update(dt, this.renderer);
    this.hud.tickBanner(dt);
    // パワーの残り
    const pw = this.arena.power;
    const list = [];
    for (const k of ['wide', 'sticky', 'slow']) if (pw[k] > 0) list.push({ type: k, left: pw[k] / ITEMS[k].time });
    this.hud.setPowers(playing ? list : []);
    // 発射の案内：パドルの少し手前に
    if (this.state === 'play' && this.arena.balls.some((b) => b.held && b.serve) && !this.waitT) {
      const p = new THREE.Vector3(this.arena.paddle.x, 0, F.paddleZ - 2.1).project(this.camera);
      this.hud.setPrompt({ x: (p.x * 0.5 + 0.5) * innerWidth, y: (-p.y * 0.5 + 0.5) * innerHeight });
    } else this.hud.setPrompt(null);
    // カメラ：タイトルではゆっくり揺れる
    if (this.camBase) {
      const sway = this.state === 'title' ? Math.sin(this.time * 0.25) * 0.05 : 0;
      const tgt = this.camTarget;
      const off = this.camBase.clone().sub(tgt).applyAxisAngle(new THREE.Vector3(0, 1, 0), sway);
      this.camera.position.copy(tgt).add(off);
      this.camera.lookAt(tgt);
    }
  }

  render(dt) { this.renderer.render(dt); }

  /** window.__dev.state() に出す値。 */
  snapshot() {
    return { state: this.state, stage: this.stage, score: this.score, lives: this.lives, best: this.save.data.best, ...this.arena.snapshot() };
  }
}

function shade(hex) {
  const c = new THREE.Color(hex);
  const hsl = {};
  c.getHSL(hsl);
  c.setHSL(hsl.h, Math.min(1, hsl.s + 0.2), hsl.l * 0.62);
  return '#' + c.getHexString();
}
