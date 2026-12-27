# 自定义名单格式

在首页「自定义名单」里可以改队名、缩写、配色、球员名字/位置/年龄/身高/号码/潜力/16 项能力，也可以导入 / 导出 JSON，并「保存到本机」（浏览器本地存储，键 `fb:custom-roster`）。点「用这个名单开始新游戏」后，在选队页开局（正式与体验模式都可用）。仓库只提供格式说明和虚构示例（`docs/examples/sample-roster.json`），**不要**把真实联盟/球员的名单提交到这里。

```json
{
  "format": "final-buzzer-roster",
  "version": 1,
  "name": "示例名单",
  "teams": [
    {
      "city": "澜港", "nick": "领航员", "abbr": "LHP",
      "colors": ["#a0452a", "#f4f1e8"],
      "players": [
        { "name": "Aldo Vexmere", "pos": "PG", "age": 24, "height": 188, "num": 7, "pot": 80,
          "ratings": { "spd": 80, "str": 50, "jmp": 70, "end": 72, "fin": 68, "mid": 70, "thr": 76, "ft": 80, "hnd": 84, "pas": 82, "iq": 74, "pdef": 62, "idef": 35, "stl": 66, "blk": 30, "reb": 38 } }
      ]
    }
  ]
}
```

- `teams` 按顺序对应联盟中的第 1–30 支球队；可以只写前几支。球队内 `players` 按顺序覆盖该队阵容里的球员，可以只写前几人。
- 所有字段都可省略；省略的字段保持原值。
- 校验规则（导入时执行，不合法的字段会被丢弃并给出提示）：
  - 文本去掉控制字符、零宽/双向控制字符与 `< > & " ' \`` 等符号，`city`/`nick` ≤ 8 字，`name` ≤ 24 字，`abbr` 为 2–4 位大写字母/数字。
  - `colors` 必须是两个 `#rrggbb`。
  - `pos` ∈ PG/SG/SF/PF/C；`age` 18–42；`height` 170–230；`num` 0–99；各能力 15–99；`pot` 20–99（不会低于当前综合评分）。
  - 球队最多 30 支、每队最多 15 人；文件 ≤ 2 MB。
- 界面始终用 `textContent` 渲染这些文本，不会解析 HTML。
- 能力项：`spd str jmp end`（身体）、`fin mid thr ft`（得分）、`hnd pas iq`（组织）、`pdef idef stl blk reb`（防守）。
