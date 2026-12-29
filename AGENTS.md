# AGENTS.md

《终场哨响》：原创职业篮球经营 + 亲自上场竞技游戏（TypeScript，网页优先）。设计见 `docs/design.md`。

## 命令
- `npm run dev` 开发服务器；`npm run build` 类型检查 + 构建；`npm run build:single` 单文件离线版
- `npm test` 单元测试（vitest）；`npm run test:e2e` 端到端（playwright，需先 `npx playwright install chromium`）
- `npm run scan` 公开仓库隐私扫描（邮箱、本机路径、真实名单关键词）

## 规矩
1. **公开仓库，全部原创**：不得出现 NBA 及球队名称标志、真实球员姓名、第三方素材/数值表。示例数据一律虚构。
2. **分层**：`src/core` 不碰 DOM、`window`、`localStorage`、`wx`；设备相关全走 `src/platform`。`core` 里不要 `import` 来自 `ui`/`platform` 的东西。
3. **随机性**：`core` 内一律用 `Rng`（`core/rng.ts`），不用 `Math.random()`；需要可复现。
4. **胜负概率只在 `core/ability.ts` 定义**；快速模拟与实时引擎都调用它。改了公式要跑 `npm run calibrate` 与 `tests/calibration.test.ts`。
5. **体验模式隔离**：作弊/跳转功能只能写在 `core/experience.ts`，函数首行 `assertExperience(save)`。
6. **用户文本不进 innerHTML**：用 `textContent` 或 `ui/dom.ts` 的 `h()`；导入的名单要走 `core/roster-io.ts` 的校验。
7. **游戏名**只在 `core/constants.ts` 的 `GAME_NAME`。
8. **提交**：作者用仓库已设置的 noreply 邮箱，不要改 git 配置，不要加带真实邮箱的 Co-authored-by；不提交密钥、本机路径、用户名。推送前跑 `npm run scan`。
9. **资源**：本机 2 核 8 GB，批量模拟/测试/构建不要并行开多个；浏览器测完就关。
10. 存档格式变更必须加迁移（`core/save.ts`）并补往返测试。

## 目录
- `src/core` 纯逻辑；`src/core/live` 实时比赛引擎；`src/platform` 平台层；`src/ui` 网页界面
- `tests` 单元；`e2e` 端到端；`scripts` 校准与隐私扫描；`docs` 设计与格式说明
