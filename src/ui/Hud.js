// ゲーム中の表示：スコア・ステージ・のこりのおもち・おたすけもちの残り時間・発射の案内・大きな見出し・操作の案内。
// 出し入れの濃さや大きさは Game がゲームの時間で動かす（CSS のアニメーションは使わない）。
import { t, onLangChange } from '../core/i18n.js';

export class Hud {
  constructor(root) {
    root.insertAdjacentHTML('beforeend', `
<div id="hud" class="hidden">
  <div class="score"><small data-i18n="hud.score">${t('hud.score')}</small><b>0</b></div>
  <div class="stage"></div>
  <div class="lives"></div>
  <div class="powers"></div>
  <div class="prompt hidden"><span class="kb"><i data-glyph="launch"></i><b data-i18n="hud.launch">${t('hud.launch')}</b></span><span class="tc" data-i18n="hud.launchTouch">${t('hud.launchTouch')}</span></div>
  <div class="banner hidden"><b></b><small></small></div>
  <div class="hints">
    <span><i data-glyph="move"></i><b data-i18n="howto.move">${t('howto.move')}</b></span>
    <span><i data-glyph="launch"></i><b data-i18n="howto.launch">${t('howto.launch')}</b></span>
    <span><i data-glyph="pause"></i><b data-i18n="howto.pause">${t('howto.pause')}</b></span>
  </div>
</div>`);
    this.el = root.querySelector('#hud');
    this.scoreEl = this.el.querySelector('.score b');
    this.stageEl = this.el.querySelector('.stage');
    this.livesEl = this.el.querySelector('.lives');
    this.powersEl = this.el.querySelector('.powers');
    this.promptEl = this.el.querySelector('.prompt');
    this.bannerEl = this.el.querySelector('.banner');
    this.score = 0;
    this.stage = 1;
    this.lives = -1;
    this.powerKey = '';
    this.banner = null;
    onLangChange(() => { this.setStage(this.stage); this.powerKey = ''; this._bannerText(); });
  }

  show(on) { this.el.classList.toggle('hidden', !on); }

  setScore(n) {
    this.score = n;
    this.scoreEl.textContent = String(n);
  }

  setStage(n) {
    this.stage = n;
    this.stageEl.textContent = t('hud.stage', { n });
  }

  setLives(n) {
    if (n === this.lives) return;
    this.lives = n;
    this.livesEl.innerHTML = Array.from({ length: Math.max(0, n) }, () => '<i></i>').join('');
  }

  /** おたすけもちの残り：[{ type, left（0〜1） }] */
  setPowers(list) {
    const key = list.map((p) => p.type).join(',');
    if (key !== this.powerKey) {
      this.powerKey = key;
      this.powersEl.innerHTML = list.map((p) => `<span class="pw pw-${p.type}"><b>${t('item.' + p.type)}</b><i><s></s></i></span>`).join('');
    }
    const bars = this.powersEl.querySelectorAll('s');
    list.forEach((p, i) => { if (bars[i]) bars[i].style.width = `${(Math.max(0, Math.min(1, p.left)) * 100).toFixed(1)}%`; });
  }

  /** 発射の案内を、画面の (x, y) に出す（null で隠す）。 */
  setPrompt(pos) {
    this.promptEl.classList.toggle('hidden', !pos);
    if (pos) this.promptEl.style.transform = `translate(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px) translate(-50%, -50%)`;
  }

  /** 大きな見出し。main・sub は関数で渡すと、言語を変えたときに作り直す。 */
  showBanner(main, sub = '', time = 1.6) {
    this.banner = { main, sub, t: 0, time };
    this._bannerText();
    this.bannerEl.classList.remove('hidden');
    this.tickBanner(0);
  }

  _bannerText() {
    if (!this.banner) return;
    const v = (x) => (typeof x === 'function' ? x() : x);
    this.bannerEl.querySelector('b').textContent = v(this.banner.main);
    this.bannerEl.querySelector('small').textContent = v(this.banner.sub);
  }

  hideBanner() { this.banner = null; this.bannerEl.classList.add('hidden'); }

  tickBanner(dt) {
    const B = this.banner;
    if (!B) return;
    B.t += dt;
    const u = B.t;
    if (u > B.time) { this.hideBanner(); return; }
    const inn = Math.min(1, u / 0.22);
    // ぷるんと出て、少しの間とどまり、すっと消える
    const s = u < 0.22 ? 0.5 + 0.62 * Math.sin(inn * Math.PI * 0.5) : 1 + 0.12 * Math.exp(-(u - 0.22) * 9) * Math.cos((u - 0.22) * 26);
    const a = u > B.time - 0.3 ? Math.max(0, (B.time - u) / 0.3) : Math.min(1, u / 0.12);
    this.bannerEl.style.opacity = a.toFixed(3);
    this.bannerEl.style.transform = `translate(-50%, -50%) scale(${(s * (1 + (1 - a) * 0.08)).toFixed(3)}, ${(s * (1 - (1 - a) * 0.12)).toFixed(3)})`;
  }
}
