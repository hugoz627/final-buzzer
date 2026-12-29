import type { Pos, Ratings, SeasonLength } from './constants';

export type Personality = 'leader' | 'grinder' | 'diva' | 'steady' | 'playful';
export const PERSONALITY_LABEL: Record<Personality, string> = { leader: '领袖', grinder: '工作狂', diva: '自我', steady: '稳定', playful: '爱玩' };
export type TrainFocus = 'balanced' | 'shooting' | 'handling' | 'defense' | 'physical' | 'inside';
export const TRAIN_LABEL: Record<TrainFocus, string> = { balanced: '均衡', shooting: '投射', handling: '组织', defense: '防守', physical: '身体', inside: '篮下' };

export interface StatLine {
  gp: number; min: number; pts: number; fgm: number; fga: number; tpm: number; tpa: number; ftm: number; fta: number;
  orb: number; drb: number; ast: number; stl: number; blk: number; tov: number; pf: number; pm: number;
}
export const emptyStat = (): StatLine => ({ gp: 0, min: 0, pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, orb: 0, drb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, pm: 0 });

export interface Contract { salary: number; years: number }
export interface SeasonRow { y: number; t: string; gp: number; min: number; pts: number; reb: number; ast: number; fg: number; tp: number; ovr: number; po?: boolean }
export interface GrowthNote { y: number; delta: number; age: number; train: number; play: number; luck: number; mentor: number }

export interface Player {
  id: string; name: string; pos: Pos; age: number; height: number; num: number;
  r: Ratings; pot: number;
  tend: { shoot: number; three: number; drive: number };
  pers: Personality;
  inj: { games: number; name: string } | null;
  morale: number;
  contract: Contract | null;
  /** >=0 球队；-1 自由球员；-2 选秀候选；-3 已退役 */
  tid: number;
  exp: number;
  st: StatLine; stp: StatLine;
  hist: SeasonRow[];
  train: TrainFocus;
  mentor?: string;
  draftInfo?: { y: number; pick: number; tid: number };
  growth?: GrowthNote;
  awards?: string[];
  /** 选秀候选的体测与球探信息 */
  prospect?: Prospect;
  careerOf?: boolean;
  /** 外貌（3D 球员模型用）；没有则按 id 随机 */
  look?: Look;
  ask?: number;
  tradeReq?: boolean;
}
export interface Look { skin: number; hair: number; hairColor: number; face: { w: number; h: number; d: number; brow: number; browT: number } }
export interface Prospect { combine: { reach: number; vert: number; sprint: number }; scoutPts: number; trial?: boolean; country?: string; rank?: number }

export interface Tactics {
  pace: number;        // 0..1 节奏
  threeRate: number;   // 0..1 三分倾向
  offense: 'balanced' | 'perimeter' | 'inside' | 'pnr';
  defense: 'man' | 'zone' | 'press';
  usageBias: number;   // 0..1 球权向核心倾斜
}
export const defaultTactics = (): Tactics => ({ pace: 0.5, threeRate: 0.5, offense: 'balanced', defense: 'man', usageBias: 0.5 });

export interface Finance {
  cash: number; ticket: number; arena: number; coach: number; scout: number; fans: number;
  lastRev: number; lastExp: number; lastProfit: number; rev: number; exp: number;
}
export interface OwnerState { goal: 'playoffs' | 'title' | 'profit' | 'develop'; trust: number }

export interface TeamRec { w: number; l: number; pf: number; pa: number; streak: number; hw: number; hl: number; cw: number; cl: number; last10: number[] }

export interface Team {
  id: number; city: string; nick: string; abbr: string; colors: [string, string];
  conf: 0 | 1; div: 0 | 1 | 2;
  roster: string[];
  lineup: string[];
  minutes: Record<string, number>; // 目标出场分钟（空则自动）
  tactics: Tactics;
  fin: Finance; owner: OwnerState;
  rec: TeamRec;
  strategy: 'contend' | 'middle' | 'rebuild';
  coachRating: number;
  user?: boolean;
  logo?: number;
}

export interface Pick { id: string; y: number; round: 1 | 2; orig: number; owner: number }

export type Phase = 'preseason' | 'regular' | 'playin' | 'playoffs' | 'draft' | 'freeagency' | 'camp';
export const PHASE_LABEL: Record<Phase, string> = { preseason: '季前', regular: '常规赛', playin: '附加赛', playoffs: '季后赛', draft: '选秀', freeagency: '自由市场', camp: '训练营' };

export interface SchedGame { day: number; h: number; a: number; hs?: number; as?: number; ot?: number; po?: string }

export interface SeriesRec { id: string; round: number; hi: number; lo: number; hiW: number; loW: number; winner?: number; games: { h: number; a: number; hs: number; as: number }[]; conf: 0 | 1 | 2; need: number }
export interface PlayoffState { round: number; series: SeriesRec[]; champion?: number; playin?: { conf: 0 | 1; games: { h: number; a: number; hs?: number; as?: number; stage: string }[]; done: boolean }[]; seeds?: [number[], number[]] }

export interface DraftState {
  y: number; order: number[]; pickIdx: number; lottery: number[]; prospects: string[];
  picks: { pick: number; tid: number; pid: string; round: 1 | 2 }[]; done: boolean;
  forced?: string;
}

export interface SeasonSummary {
  y: number; champion: number; runnerUp: number; mvp: string; mvpTeam: string; roy?: string; dpoy?: string;
  finalsMvp?: string; leaders: { pts: [string, number]; reb: [string, number]; ast: [string, number] };
  userRec?: string; userResult?: string; allLeague?: string[];
}
export interface HofEntry { name: string; pos: Pos; y: number; pts: number; reb: number; ast: number; seasons: number; titles: number; mvps: number; retiredAt: string }
export interface RetiredRow { id: string; name: string; pos: Pos; gp: number; pts: number; reb: number; ast: number; seasons: number; last: number }
export interface RecordRow { label: string; who: string; v: number; y: number }

export interface GameEvent {
  id: string; kind: string; title: string; body: string;
  options: { id: string; label: string; hint: string }[];
  pid?: string; day: number;
}
export interface NewsItem { y: number; day: number; text: string }

export interface BoxPlayer {
  id: string; name: string; pos: Pos; num: number; starter: boolean; st: StatLine;
}
export interface BoxScore {
  y: number; day: number; home: number; away: number; hs: number; as: number; ot: number; qs: [number[], number[]];
  players: [BoxPlayer[], BoxPlayer[]]; teamFouls?: [number, number]; poss?: number; playoff?: boolean;
}

export type GameMode = 'normal' | 'experience';
export interface Settings {
  seasonLength: SeasonLength; difficulty: 'easy' | 'normal' | 'hard'; quarterMin: number;
  fired: boolean; injuries: boolean; fatigue: boolean;
  assist: { shotAssist: boolean; autoDefense: boolean; slowdown: boolean };
}

export type CareerRole = 'core' | 'starter' | 'rotation' | 'bench' | 'out';
export const CAREER_ROLE_LABEL: Record<CareerRole, string> = { core: '核心', starter: '主力', rotation: '轮换', bench: '边缘', out: '板凳末端' };
export interface CareerOffer { tid: number; salary: number; years: number; role: CareerRole; note: string }
export type TrainIntensity = 'light' | 'normal' | 'heavy';
export interface CareerState {
  pid: string;
  /** 教练信任 0–100：决定首发与上场时间 */
  coachEval: number;
  /** 当前目标场均分钟（教练给的） */
  minutesGoal: number;
  log: string[];
  intensity?: TrainIntensity;
  /** 已提交交易申请（球队会给出报价） */
  tradeReq?: boolean;
  /** 合同到期时各队报价，null 表示还没生成 */
  offers?: CareerOffer[] | null;
  draft?: { y: number; pick: number; tid: number; round: 1 | 2 };
  /** 上一次要求更多出场时间的赛季天数，防止刷 */
  askedDay?: number;
  retired?: boolean;
  seasons?: number;
}

export interface GameSave {
  version: number; mode: GameMode; name: string; seed: number; rng: [number, number, number, number];
  y: number; phase: Phase; day: number; tradeDeadlineDay: number;
  settings: Settings; user: number;
  teams: Team[]; players: Record<string, Player>;
  sched: SchedGame[];
  playoffs: PlayoffState | null; draft: DraftState | null; picks: Pick[];
  summaries: SeasonSummary[]; hof: HofEntry[]; retired: RetiredRow[]; records: RecordRow[]; retiredJerseys: { tid: number; name: string; num: number; y: number }[];
  champions: { y: number; tid: number }[];
  news: NewsItem[]; events: GameEvent[];
  box: BoxScore | null;
  career?: CareerState;
  nextId: number;
  custom?: { name: string };
  flags: { godFinance?: boolean; noInjury?: boolean; noFatigue?: boolean; scoutAll?: boolean; fired?: boolean; capFree?: boolean };
  played: number;
}
