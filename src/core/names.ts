import type { Rng } from './rng';

const GIVEN = ['Adan','Alden','Ambrose','Anselm','Arlo','Bram','Brecken','Caius','Calder','Cassian','Corin','Dario','Declan','Desmond','Dorian','Dax','Edric','Elias','Emmett','Ezra','Felix','Finn','Gideon','Gus','Hale','Hollis','Idris','Isaac','Jarek','Jonah','Jules','Kaden','Kellan','Kieran','Lazlo','Leif','Lorcan','Luca','Marek','Milo','Nash','Nico','Odell','Orin','Pax','Quentin','Rafe','Reid','Rowan','Silas','Soren','Tavian','Tobias','Ulric','Vance','Wells','Xavi','Yosef','Zane','Zeke','Andre','Bennett','Cyrus','Darius','Eamon','Fabian','Garrett','Harlan','Ignatius','Jasper','Knox','Lennox','Malik','Nolan','Oren','Percy','Roman','Sasha','Tariq','Viktor','Wes','Yusuf','Amari','Booker','Cairo','Dante','Emeka','Fitz','Gael','Hiro','Ilya','Joaquin','Kofi','Lucian','Mateo','Nikos','Otis','Pavel','Rashad','Stellan','Teo','Uriah','Vito','Wyatt','Yannick','Zora'];
const PRE = ['Ar','Bel','Cor','Dav','Eri','Fen','Gar','Hol','Iv','Jor','Kal','Lor','Mar','Nel','Or','Pen','Quin','Ros','Sel','Tor','Ul','Van','Wen','Xan','Yor','Zel','Ba','Ca','De','Fa','Ga','Ha','Ka','La','Ma','Na','Ra','Sa','Ta','Va','Brek','Dren','Grav','Kess','Lund','Mont','Prav','Stav','Thorn','Wick'];
const MID = ['', '', '', 'a', 'e', 'i', 'o', 'an', 'el', 'or', 'en'];
const SUF = ['vik','dell','man','ley','ford','wick','ner','sen','ski','berg','ez','ero','ani','oto','ari','eau','ett','well','mont','sted','ova','ridge','ton','mere','dal','ward','coe','hurst'];

export function genName(rng: Rng, used?: Set<string>): string {
  for (let i = 0; i < 20; i++) {
    const n = `${rng.pick(GIVEN)} ${rng.pick(PRE)}${rng.pick(MID)}${rng.pick(SUF)}`;
    if (!used || !used.has(n)) { used?.add(n); return n; }
  }
  const n = `${rng.pick(GIVEN)} ${rng.pick(PRE)}${rng.pick(SUF)}${rng.int(2, 9)}`;
  used?.add(n);
  return n;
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
