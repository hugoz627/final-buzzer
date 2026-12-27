# 素材与许可

## 球员人体模型与动作（第三方，CC0）

| 内容 | 作者 | 许可 | 官网页面（已逐个打开核对） |
|---|---|---|---|
| Universal Base Characters（男体 `Superhero_Male_FullBody`、贴图、眉毛、`Hair_Buzzed`/`Hair_SimpleParted`/`Hair_Beard` 发型） | Quaternius | CC0 1.0 | <https://quaternius.com/packs/universalbasecharacters.html>，页面写明 "Free to use in personal, educational and commercial projects. (CC0 License)"，链接 <https://creativecommons.org/publicdomain/zero/1.0/> |
| Universal Animation Library（Standard 免费版 `UAL1_Standard.glb`，仅用其中站立、行走、慢跑、冲刺、起跳、落地、蹲姿、受击等动作） | Quaternius | CC0 1.0 | <https://quaternius.com/packs/universalanimationlibrary.html>，同样标注 CC0 |

核对日期：2026-12-27。

**取得方式（如实说明）**：作者官网的免费下载走 itch.io，被 Cloudflare 人机验证拦住，自动化客户端无法下载，我们也没有绕过。文件取自 GitHub 上他人仓库中原样放置的公开副本，并按 git blob SHA 校验与其它独立仓库的副本逐字节一致：

| 文件 | 取自（仓库@提交） | git blob SHA | 独立比对 |
|---|---|---|---|
| `UAL1_Standard.glb`（7618436 字节） | `clintcan/3d-fighter@76010bfe03ee` | `473e59080288428d0b6da826ba19324d07b191f0` | `webgl-games/opencity@ba9514cdd88e`、`dtrajko/MoravaEngine@2c49d14918d7` 三处一致 |
| `Superhero_Male_FullBody.bin`（720076 字节） | 同上 | `54309de6c6ccad823a8ced11056f4013b197b1c6` | `kirbycope/godot-3d-player-controller-v2@133933697eb8`、`dtrajko/MoravaEngine`、`dorongree-spec/bta7-almosh-city` 一致 |
| `Superhero_Male_FullBody.gltf` | 同上 | `29f9ad0767858cd71f3e499e118e52c165367424` | `kirbycope/…` 一致（`MoravaEngine` 等的 gltf 仅文本末尾有差异，`.bin` 相同） |
| `T_Superhero_Male_Light.png` | 同上 | `71b53f579330ffd84c5b774f3e02aa969659df40` | `dtrajko/MoravaEngine` 一致 |
| `T_Superhero_Male_Dark.png`、`_Normal.png`、`T_Eye_Brown.png` | 同上 | `6391f45275f6…`、`88303e2ad3f4…`、`0d037febc278…` | 仅取自一处 |
| `Hair_Buzzed.{gltf,bin}`、`Hair_SimpleParted`、`Hair_Beard`、`T_Hair_1_BaseColor.png` | 同上 | `41b3436160b0…`/`9d617b82901b…`（Buzzed）等 | `Hair_Buzzed` 的 gltf/bin 与 `kirbycope/…/Hairstyles/Rigged` 一致 |

- 没有使用 `UAL2_Standard.glb`（只在一处找到副本，没有独立比对），也没有使用任何不带 `Standard` 的动作文件（可能是付费版）。
- 只取了模型、动画、贴图数据文件，放在单独的新目录里，没有运行那些仓库里的任何脚本。载入前检查过各 glTF 的外部引用，全部是同目录的 `.bin` 与 `.png`，没有网址。
- 仓库里入库的只有裁剪后的 `src/ui/render3d/assets/athlete.glb`（约 1.2 MB，sha256 `36441e9fb30999ae1005eb9ea8fab4f6a8463701a710e58f8005b46fe73b9691`），由 `tools/pack_athlete.py` 生成：贴图缩到 1024（肤色深浅两张）、去掉用不到的网格属性和大部分动作、手指动作只留放松手型、动作的位移轨迹按身高比例重定向。原始大文件不入库。
- 球衣、短裤、球袜、球鞋、号码是代码生成的（`src/ui/render3d/athlete.ts`），不是素材。运球、投篮、上篮、扣篮、防守、传球、抢断的动作是在这副骨架上用关键帧加两段骨骼 IK 写的（`motion.ts`）。

## 其它

- 球场地板、场馆、观众、篮架篮网：`floortex.ts`、`court3d.ts` 里程序化绘制与建模。
- 音效：`src/platform/web/audio.ts` 里 WebAudio 合成。
- 球队、球员、队标：全部虚构。

使用的开源库（均随 npm 安装，不入库）：

| 库 | 许可 | 用途 |
|---|---|---|
| [three](https://github.com/mrdoob/three.js) | MIT | WebGL 渲染、glTF 载入 |
| vite / vitest / typescript / playwright / vite-plugin-singlefile | MIT / Apache-2.0 | 构建与测试 |

`three/examples/jsm/environments/RoomEnvironment` 同属 three（MIT），用来生成场馆反射环境。
