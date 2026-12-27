# 终场哨响

原创职业篮球游戏：经营球队、培养球员、选秀、交易，也能**亲自上场**打比赛。网页可玩，手机横屏打球、竖屏经营，电脑键盘也完整可玩。

联盟、球队、球员、美术与音效均为原创虚构内容，与任何真实联盟、球队、球员无关。

## 试玩

```bash
npm install
npm run dev          # 浏览器打开提示的地址
```

- 单文件离线版：`npm run build:single`，得到 `dist-single/index.html`，双击即可打开。
- 网页版构建：`npm run build`，产物在 `dist/`（带 PWA：首次访问后可安装、可离线）。

## 操作

| | 键盘 | 触屏 |
|---|---|---|
| 移动 | WASD / 方向键 | 左侧摇杆 |
| 冲刺 | Shift | 冲刺键（摇杆推满也会冲刺） |
| 投篮 | 按住 J / 空格，进入绿区松开 | 按住「投篮」，绿区松开 |
| 传球 / 抢断 | K | 「传球」键（防守时为抢断） |
| 变向 / 切人 | L / Q | 「变向」「换人」 |
| 暂停菜单 | Esc / P | 右上角 ⏸ |
| 叫暂停 | T | 菜单 |

可在比赛前或暂停菜单中打开：投篮时机辅助、自动防守、降速。

## 开发

见 [AGENTS.md](AGENTS.md) 与 [docs/design.md](docs/design.md)。

```bash
npm test             # 单元测试
npm run test:e2e     # 端到端（需先 npx playwright install chromium）
npm run calibrate    # 批量校准：快速模拟 vs 实时引擎
npm run scan         # 公开仓库隐私扫描
```
