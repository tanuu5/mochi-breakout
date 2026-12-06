// localStorage への保存。プライベートモードや容量切れで例外が出ても、ゲームは止めない。
// 版（version）が変わったら古いデータは捨てて既定値に戻す（形を変えたときの事故よけ。移すなら下の migrate）。
// 読むときは既定値の形に重ねる（既定値にないキーと型の違う値は捨てる。下の merge）。キーが自由に増える辞書は、既定値を {} にする。
//   const store = createStore('mochi-breakout.save', { best: 0, owned: {} }, 1);
//   store.data.best = 10; store.data.owned.coin = 3; store.save();
// 公開したあとで形を変えて版を上げるなら、migrate(古い data, 古い版) を渡して古い記録を移す（渡さないと捨てるので、遊んだ人のハイスコアが消える）。
// 返した値を既定値の形に重ねる（null を返せば捨てる）。呼ぶのは古い版（数で、今の版より小さい）のときだけ。移した形は次の save() で今の版として書かれる：
//   createStore('mochi-breakout.save', { best: { easy: 0, normal: 0 } }, 2, (old, v) => (v === 1 ? { best: { normal: old.best } } : null));

export function createStore(key, defaults, version = 1, migrate = null) {
  let data = structuredClone(defaults);
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.data && typeof parsed.data === 'object') {
        if (parsed.v === version) data = merge(data, parsed.data);
        else if (migrate && typeof parsed.v === 'number' && parsed.v < version) {
          const moved = migrate(parsed.data, parsed.v);
          if (moved && typeof moved === 'object') data = merge(data, moved);
        }
      }
    }
  } catch { /* 読めなければ既定値 */ }
  return {
    data,
    save() {
      try { localStorage.setItem(key, JSON.stringify({ v: version, data: this.data })); return true; } catch { return false; }
    },
    reset() {
      this.data = structuredClone(defaults);
      try { localStorage.removeItem(key); } catch { /* ignore */ }
    },
  };
}

// 既定値の形を保ったまま、保存されていた値を重ねる（増えた項目は既定値、型の違う値は捨てる）
// 既定値が空のオブジェクト（{}）の項目は「キーが自由な辞書」として、保存されていた中身をそのまま使う
// （所持数 owned: { id: 数 } など。キーで重ねると、空の既定値には何も残らず、読みこむたびに消えていた）。
// 中身のある既定値は形として重ねる（知らないキーは捨てる）ので、辞書の既定値は {} にして、最初の中身ははじめるときに入れる
// 並び（[]）の既定値には並びだけを入れる（typeof はどちらも 'object'。{} を [] に変えて版はそのままにすると、古い表がそのまま入る）
function merge(base, over) {
  for (const k of Object.keys(base)) {
    if (!(k in over)) continue;
    const b = base[k];
    const o = over[k];
    if (isDict(b)) base[k] = Object.keys(b).length ? merge(b, isDict(o) ? o : {}) : isDict(o) ? { ...o } : b;
    else if (Array.isArray(b) ? Array.isArray(o) : (typeof o === typeof b || b === null)) base[k] = o;
  }
  return base;
}

function isDict(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
