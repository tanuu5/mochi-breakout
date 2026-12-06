# もちもちブロック崩し — Mochi Mochi Breakout

やわらかいおもちを、ぽよんと崩す。ブラウザで遊べる 3D のブロック崩し。

[![PLAY](https://img.shields.io/badge/%E2%96%B6%20PLAY-tanuu5.github.io%2Fmochi--breakout-f28aa2?style=for-the-badge)](https://tanuu5.github.io/mochi-breakout/)
[![Made with Claude Opus 5.5 (XHIGH)](https://img.shields.io/badge/Made%20with-Claude%20Opus%205.5%20%28XHIGH%29-D97757?style=for-the-badge)](https://www.anthropic.com/claude)
[![License: MIT](https://img.shields.io/badge/License-MIT-d9a25a?style=for-the-badge)](./LICENSE)

<p align="center">
  <img src="docs/screenshots/gameplay.webp" width="560" alt="白玉がおもちのブロックに当たって「むにゅ」「もちっ」と崩れ、のびーるを受けとめたパドルが横にのびる">
</p>

<p align="center"><b><a href="https://tanuu5.github.io/mochi-breakout/">▶ ブラウザで今すぐ遊ぶ</a></b>（インストール不要）</p>

**Claude Code × Claude Opus 5.5（XHIGH）** で作りました。依頼 1 回の作品です。

ブロックも白玉もパドルも、ぜんぶおもちです。白玉が当たると、おもちはむにゅっとへこみ、少しおいて小さなおもちにはじけます。揺れは、となりのおもちにも伝わります。打ち出すときや当たったときには、もちの糸がのびて切れ、「ぷにっ」「もちっ」と擬音が飛びます。ときどき降ってくる「おたすけもち」を受けとめると、パドルがのびたり、白玉が 3 つに増えたりします。

画像・音声ファイルは使っていません。おもちの形と揺れはシェーダーで、曲と効果音は Web Audio で合成しています。日本語と英語に対応しています（設定の「言語」で切り替え）。English follows below.

## スクリーンショット

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/closeup.jpg" alt="顔のある白・桜色・よもぎ色のおもちのブロックに、白玉が近づいてくる"><br><sub>ブロックは顔のあるおもち。しろ・さくら・よもぎに、きなこ・あんこ・かちかちの切りもちも。</sub></td>
    <td width="50%"><img src="docs/screenshots/title.jpg" alt="赤い毛氈の上の盤と、まわりで見物しているおもちたち、タイトルの文字"><br><sub>タイトル画面。盤のまわりでは、見物のおもちが白玉を目で追う。</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/wide.jpg" alt="3 コンボの擬音と、のびーるを受けとめて横にのびたパドル"><br><sub>「のびーる」を受けとめて、パドルが横にのびる。続けて当てるとコンボ。</sub></td>
    <td width="50%"><img src="docs/screenshots/split.jpg" alt="ふえるを受けとめた瞬間、パドルの上で白玉がわかれる"><br><sub>「ふえる」で白玉が 3 つに。「ねばねば」「ゆっくり」もある。</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/clear.jpg" alt="ステージクリアの文字と、盤の上に降る色とりどりのおもちの粒"><br><sub>全部くずすとステージクリア。色とりどりのおもちの粒が降ってくる。</sub></td>
    <td width="50%"><img src="docs/screenshots/stage2.jpg" alt="ステージ 2 のおもちが、上から盤に落ちてくるところ"><br><sub>次のステージのおもちが、上からぽとぽと落ちてくる。</sub></td>
  </tr>
</table>

画像と動画は、すべて実際の画面です。

## 遊び方

おもちのパドルで白玉をはね返して、並んだおもちを全部くずすとステージクリア。白玉が手前に落ちると、残りのおもち（ライフ）が 1 つ減ります。

| 操作 | マウス・キーボード | ゲームパッド | タッチ |
| --- | --- | --- | --- |
| パドルを動かす | マウス / `←` `→` / `A` `D` | スティック・十字キー | 画面を左右になぞる |
| はっしゃ | クリック / `Space` | A（×）など | タップ |
| 一時停止 | `Esc` / `P` | START | 右上のボタン |

- パドルのはしで受けると、ななめに飛びます。続けて当てるほど、得点も音も上がっていきます。
- かちかちの切りもちは、3 回当てると、ふくらんで、はじけます。
- おたすけもち（パドルで受けとめる）：**のびーる**（パドルが横にのびる）、**ふえる**（白玉が 3 つに）、**ねばねば**（白玉がパドルにくっつく。はっしゃで放す）、**ゆっくり**（白玉がゆっくりになる）。
- ステージは 8 つ。8 つ目のあとは最初に戻り、白玉が少し速くなります。
- ハイスコアと設定は、ブラウザの中（localStorage）にだけ保存されます。どこにも送りません。

音が出るので、音量にご注意ください。

## 制作について

企画・ディレクション：**たぬ**　／　開発：**Claude Code（Claude Opus 5.5・推論レベル XHIGH）**

「もちもちと柔らかい感じのブロック崩し」というお題から、設計・実装・確認までを Claude Code が進めました。物理エンジンは使わず、おもちごとに 6 本のばね（横のつぶれ・へこみ・上下のつぶれ・傾き・横の伸び・ふくらみ）を動かし、その値で頂点シェーダーが形を変えています。当たり判定は平面の上で単純に行い、見た目のやわらかさとは切り離しました。動作は、ヘッドレスの Chrome（実際の GPU）で自動プレイを撮影して確かめています。

## 更新履歴

- **2026-12-06**：公開

## 開発

```bash
npm install
npm run dev      # 開発サーバー
npm run build    # dist/ に公開用のファイル
```

- `?lang=en` で英語、`?quality=high` で画質を固定して開けます。
- `?dev` を付けると、確認・撮影用の `window.__dev`（コマ送り・状態・撮影）が使えます（開発サーバーでは常に有効）。

| 場所 | 中身 |
| --- | --- |
| `src/game/mochi/` | おもちの形（`shape.js`）、ばね（`SoftGroup.js`）、変形と顔のシェーダー（`material.js`） |
| `src/game/` | ゲームの進行（`Game.js`）、盤と当たり判定（`Arena.js`・`Board.js`）、ステージ（`stages.js`）、糸と擬音（`Effects.js`） |
| `src/audio/` | Web Audio の効果音・曲・ミキサー |
| `src/core/` `src/ui/` | 入力（キーボード・マウス・パッド・タッチ）、画面、保存、多言語 |

## GitHub Pages で公開する

`main` に push すると、`.github/workflows/deploy.yml` がビルドして GitHub Pages に公開します。初回だけ、リポジトリの Settings → Pages → Source を「GitHub Actions」にします。

## クレジット・ライセンス

- コード：MIT License（[LICENSE](LICENSE)）© 2026 たぬ
- 3D 描画：[three.js](https://threejs.org/)（MIT License）
- フォント：[Mochiy Pop One](https://fonts.google.com/specimen/Mochiy+Pop+One)、[M PLUS Rounded 1c](https://fonts.google.com/specimen/M+PLUS+Rounded+1c)（Google Fonts からページで読み込み。SIL Open Font License）
- MIT License の対象はこのリポジトリのコードと文章です。「Claude」の名前や商標の使用を許諾するものではありません。

---

## English

**▶ Play in your browser: https://tanuu5.github.io/mochi-breakout/**

A soft, squishy 3D breakout game where the blocks, the ball and the paddle are all mochi — made with **Claude Code × Claude Opus 5.5 (XHIGH)**. Switch to English from the language option in Settings (or open it with `?lang=en`).

- Mochi squash, wobble and dent when the ball hits them, then pop; sticky strings stretch and snap.
- Helper mochi drop from broken blocks: LONG paddle, SPLIT ball, STICKY paddle and SLOW ball.
- Hard kiri-mochi take three hits: they puff up, then burst.
- Eight stages, then it loops a little faster. Chain hits for more points and rising notes.
- No image or audio files: shapes and wobble come from shaders, music and sound from Web Audio.

Controls: mouse or `←` `→` to move · click or `Space` to launch · `Esc` to pause. Gamepads and touch (drag to move, tap to launch) work too.

Code is released under the MIT License. Built with three.js (MIT).
