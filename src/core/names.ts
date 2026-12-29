import type { Rng } from './rng';

const FAMILY = ['王','李','张','刘','陈','杨','赵','黄','周','吴','徐','孙','胡','朱','高','林','何','郭','马','罗','梁','宋','郑','谢','韩','唐','冯','于','董','萧','程','曹','袁','邓','许','傅','沈','曾','彭','吕','苏','卢','蒋','蔡','贾','丁','魏','薛','叶','阎','余','潘','杜','戴','夏','钟','汪','田','任','姜','范','方','石','姚','谭','廖','邹','熊','金','陆','郝','孔','白','崔','康','毛','邱','秦','江','史','顾','侯','邵','孟','龙','万','段','雷','钱','汤','尹','黎','易','常','武','乔','贺','赖','龚','文','庞','樊','兰','殷','施','陶','洪','翟','安','颜','倪','严','牛','温','芦','季','俞','章','鲁','葛','伍','韦','申','尤','毕','聂','丛','焦','向','柳','邢','路','岳','齐','沿','梅','莫','庄','辛','管','祝','左','涂','谷','祁','时','舒','耿','牟','卜','路','詹','关','苗','凌','费','纪','靳','盛','童','欧','甄','项','曲','成','游','阳','裴','席','卫','查','屈','鲍','位','覃','霍','翁','隋','植','甘','景','薄','单','包','司','柏','宁','柯','阮','桂','闵','解','强','柴','华','车','冉','房'];
const GIVEN_ZH = ['子','浩','宇','轩','然','博','俊','杰','睿','哲','明','远','峰','航','凯','磊','鹏','涛','阳','晨','辰','昊','钧','承','骏','岳','森','川','奇','恒','毅','翔','柏','尧','瀚','霖','泽','晗','烨','禹','骁','嘉','思','文','启','鸣','乐','言','铭','楠','源','弘','祺','梓','屹','扬','朗','维','屿','驰','沐','星','洲','翰','逸','卓','诚','信','礼','彦','琛','赫','熠','昱','锐','劲','岩','山','海','天','野','风','云','雷','霆','战','锋','盛','腾','泰','安','平','康','定','国','建','立','成','福','兴','德','荣'];
const ZH_FIRST = ['阿','卡','洛','马','尼','奥','亚','贝','德','费','加','哈','伊','凯','拉','米','诺','帕','塞','托','维','扎','雷','罗','克','兰','萨','安','比','杜','菲','格','约','斯','特','瓦'];
const ZH_MID = ['尔','斯','克','特','德','姆','恩','利','拉','诺','维','卡','罗','巴','多','里','塔','丹','古','纳'];
const ZH_LAST = ['森','曼','特','斯','托','夫','尔','恩','利','德','克','兹','勒','洛','奇','诺','拉','瓦','尼','金'];

/** 球员姓名：约 2/3 是中文姓名，1/3 是外籍球员的音译名。全部为随机拼合的虚构姓名。 */
export function genName(rng: Rng, used?: Set<string>): string {
  for (let i = 0; i < 30; i++) {
    let n: string;
    if (rng.chance(0.68)) n = rng.pick(FAMILY) + rng.pick(GIVEN_ZH) + (rng.chance(0.72) ? rng.pick(GIVEN_ZH) : '');
    else n = rng.pick(ZH_FIRST) + rng.pick(ZH_MID) + (rng.chance(0.4) ? rng.pick(ZH_MID) : '') + '·' + rng.pick(ZH_FIRST) + rng.pick(ZH_MID) + rng.pick(ZH_LAST);
    if (!used || !used.has(n)) { used?.add(n); return n; }
  }
  const n = rng.pick(FAMILY) + rng.pick(GIVEN_ZH) + rng.pick(GIVEN_ZH) + rng.pick(GIVEN_ZH);
  used?.add(n); return n;
}

export interface TeamDef { city: string; nick: string; abbr: string; conf: 0 | 1; div: 0 | 1 | 2 }
export const TEAM_DEFS: TeamDef[] = [
  { city: '澜港', nick: '领航员', abbr: 'LHP', conf: 0, div: 0 },
  { city: '白沙', nick: '海鸥', abbr: 'BSG', conf: 0, div: 0 },
  { city: '南屿', nick: '铁锚', abbr: 'NYA', conf: 0, div: 0 },
  { city: '青汀', nick: '浪花', abbr: 'QTW', conf: 0, div: 0 },
  { city: '石湾', nick: '灯塔', abbr: 'SWB', conf: 0, div: 0 },
  { city: '北陵', nick: '野牛', abbr: 'BLB', conf: 0, div: 1 },
  { city: '赤岭', nick: '铁骑', abbr: 'CLI', conf: 0, div: 1 },
  { city: '云川', nick: '雷鸟', abbr: 'YCT', conf: 0, div: 1 },
  { city: '松岗', nick: '猎鹰', abbr: 'SGF', conf: 0, div: 1 },
  { city: '临渊', nick: '墨龙', abbr: 'LYD', conf: 0, div: 1 },
  { city: '金穗', nick: '麦浪', abbr: 'JSM', conf: 0, div: 2 },
  { city: '榕城', nick: '赤狐', abbr: 'RCF', conf: 0, div: 2 },
  { city: '椰岛', nick: '飓风', abbr: 'YDH', conf: 0, div: 2 },
  { city: '珊瑚', nick: '鲨鱼', abbr: 'SHS', conf: 0, div: 2 },
  { city: '烟波', nick: '苍鹭', abbr: 'YBH', conf: 0, div: 2 },
  { city: '雪原', nick: '北狼', abbr: 'XYW', conf: 1, div: 0 },
  { city: '朔方', nick: '战鹰', abbr: 'SFE', conf: 1, div: 0 },
  { city: '苍山', nick: '山猫', abbr: 'CSL', conf: 1, div: 0 },
  { city: '冰湖', nick: '极光', abbr: 'BHA', conf: 1, div: 0 },
  { city: '落日', nick: '骏马', abbr: 'LRH', conf: 1, div: 0 },
  { city: '星港', nick: '星辰', abbr: 'XGS', conf: 1, div: 1 },
  { city: '银沙', nick: '海豚', abbr: 'YSD', conf: 1, div: 1 },
  { city: '琥珀', nick: '蜂鸟', abbr: 'HPB', conf: 1, div: 1 },
  { city: '赤潮', nick: '虎鲸', abbr: 'CCK', conf: 1, div: 1 },
  { city: '玉泉', nick: '白鹿', abbr: 'YQD', conf: 1, div: 1 },
  { city: '黄砾', nick: '响尾', abbr: 'HLR', conf: 1, div: 2 },
  { city: '烈岩', nick: '犀牛', abbr: 'LYX', conf: 1, div: 2 },
  { city: '熔城', nick: '火山', abbr: 'RCV', conf: 1, div: 2 },
  { city: '铜镇', nick: '矿工', abbr: 'TZM', conf: 1, div: 2 },
  { city: '砂海', nick: '蝎子', abbr: 'SHX', conf: 1, div: 2 },
];
export const CONF_NAME = ['东部', '西部'];
export const DIV_NAME = [['沿海区', '中央区', '南方区'], ['西北区', '太平洋区', '西南区']];

function hsl(h: number, s: number, l: number): string {
  s /= 100; l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const x = (v: number) => Math.round(v * 255).toString(16).padStart(2, '0');
  return `#${x(f(0))}${x(f(8))}${x(f(4))}`;
}
/** 为第 i 支球队生成主/副色（纯函数，保证 30 队互相区分）。 */
export function teamColors(i: number): [string, string] {
  const hue = (i * 47 + 13) % 360;
  const primary = hsl(hue, 62 + (i % 3) * 8, 36 + (i % 4) * 5);
  const secondary = i % 3 === 0 ? '#f4f1e8' : i % 3 === 1 ? hsl((hue + 180) % 360, 70, 62) : '#16181d';
  return [primary, secondary];
}
