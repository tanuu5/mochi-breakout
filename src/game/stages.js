// ステージとブロック・おたすけもちの種類。
// 面は 9 列。'.' は空き。文字はブロックの種類（BLOCKS のキー）。上の行が奥（画面の上）。

export const BLOCKS = {
  w: { color: '#fbf6ec', hp: 1, score: 10 },               // しろもち
  p: { color: '#f5adbe', hp: 1, score: 10 },               // さくらもち
  g: { color: '#97be72', hp: 1, score: 10 },               // よもぎもち
  k: { color: '#e0b366', hp: 1, score: 10 },               // きなこもち
  a: { color: '#7d4655', hp: 1, score: 10 },               // あんこ（おはぎ）
  h: { color: '#f1e8d4', hp: 3, score: 30, hard: true },   // かちかち切りもち（3 回でふくらんで、はじける）
};

export const ITEMS = {
  wide: { color: '#ffd77e', weight: 30, time: 16 },
  split: { color: '#ff9fb6', weight: 26 },
  sticky: { color: '#bfe39a', weight: 20, time: 16 },
  slow: { color: '#a9d4ff', weight: 24, time: 12 },
};

export const STAGES = [
  // 1 しろもち
  [
    '.........',
    'wwwwwwwww',
    'ppppppppp',
    'wwwwwwwww',
    'ggggggggg',
  ],
  // 2 さんしょくだんご
  [
    '.p.p.p.p.',
    '.w.w.w.w.',
    '.g.g.g.g.',
    'p.p.p.p.p',
    'w.w.w.w.w',
    'g.g.g.g.g',
  ],
  // 3 かがみもち
  [
    '....k....',
    '...www...',
    '..wwwww..',
    '.wwwwwww.',
    '.ppppppp.',
    'hhh...hhh',
  ],
  // 4 さくら
  [
    '..p...p..',
    '.ppp.ppp.',
    'ppwpppwpp',
    '.ppppppp.',
    '..ppgpp..',
    '...ggg...',
    '....g....',
  ],
  // 5 きなこの市松
  [
    'kwkwkwkwk',
    'wkwkwkwkw',
    'kwkwkwkwk',
    'h.h.h.h.h',
    '.g.g.g.g.',
  ],
  // 6 おもちのかお
  [
    '..wwwww..',
    '.wwwwwww.',
    'wwawwwaww',
    'wwwwwwwww',
    'wpwwawwpw',
    '.wwwwwww.',
    '..hhhhh..',
  ],
  // 7 おはぎの山
  [
    'aaaaaaaaa',
    'akkkkkkka',
    'akhhhhhka',
    'akkkkkkka',
    'aaaaaaaaa',
    '.g.....g.',
  ],
  // 8 ぜんぶのせ
  [
    'hpwgkgwph',
    'pwgkakgwp',
    'wgkapakgw',
    'gkapwpakg',
    'kapwgwpak',
    '.h.h.h.h.',
  ],
];

/** n 番目（1 から）のステージ。最後まで行ったら最初に戻り、白玉が少し速くなる。 */
export function stageOf(n) {
  const i = (n - 1) % STAGES.length;
  return { rows: STAGES[i], loop: Math.floor((n - 1) / STAGES.length) };
}
