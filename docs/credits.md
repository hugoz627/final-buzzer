# 素材与许可

本项目**没有使用任何第三方模型、动画、贴图、字体或音频素材**：

- 球员人体模型（骨骼蒙皮网格）、发型、球衣球鞋：`src/ui/render3d/rig.ts` 里用代码程序化生成。
- 动作（站立、跑动、运球、传球、跳投、上篮、扣篮、防守滑步、盖帽、抢板）：`src/ui/render3d/pose.ts` 里用代码计算骨骼目标并做两段骨骼 IK，没有动作捕捉数据。
- 球场地板、场馆、观众、篮架篮网：`floortex.ts`、`court3d.ts` 里程序化绘制与建模。
- 音效：`src/platform/web/audio.ts` 里 WebAudio 合成。
- 球队、球员、队标：全部虚构。

使用的开源库（均随 npm 安装，不入库）：

| 库 | 许可 | 用途 |
|---|---|---|
| [three](https://github.com/mrdoob/three.js) | MIT | WebGL 渲染 |
| vite / vitest / typescript / playwright / vite-plugin-singlefile | MIT / Apache-2.0 | 构建与测试 |

`three/examples/jsm/environments/RoomEnvironment` 同属 three（MIT），用来生成场馆反射环境。
