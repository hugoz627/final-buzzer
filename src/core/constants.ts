/** 游戏名集中在此处，改一处即可。 */
export const GAME_NAME = '终场哨响';
export const GAME_NAME_EN = 'Final Buzzer';
export const SAVE_VERSION = 1;

// 场地（米）
export const COURT_L = 28;
export const COURT_W = 15;
export const HOOP_Y = COURT_W / 2;
export const HOOP_X_LEFT = 1.575;
export const HOOP_X_RIGHT = COURT_L - 1.575;
export const THREE_R = 7.24;
export const THREE_CORNER = 6.7;
export const LANE_W = 4.9;
export const LANE_L = 5.8;
export const FT_DIST = 4.57;
export const RIM_H = 3.05;

export const POSITIONS = ['PG', 'SG', 'SF', 'PF', 'C'] as const;
export type Pos = (typeof POSITIONS)[number];

export const RATING_KEYS = [
  'spd', 'str', 'jmp', 'end',
  'fin', 'mid', 'thr', 'ft',
  'hnd', 'pas', 'iq',
  'pdef', 'idef', 'stl', 'blk', 'reb',
] as const;
export type RatingKey = (typeof RATING_KEYS)[number];
export type Ratings = Record<RatingKey, number>;

export const RATING_LABEL: Record<RatingKey, string> = {
  spd: '速度', str: '力量', jmp: '弹跳', end: '耐力',
  fin: '篮下', mid: '中投', thr: '三分', ft: '罚球',
  hnd: '运球', pas: '传球', iq: '球商',
  pdef: '外防', idef: '内防', stl: '抢断', blk: '盖帽', reb: '篮板',
};

export const SEASON_LENGTHS = { short: 22, standard: 58, full: 82 } as const;
export type SeasonLength = keyof typeof SEASON_LENGTHS;
export const SEASON_LENGTH_LABEL: Record<SeasonLength, string> = { short: '短赛季 22 场', standard: '标准 58 场', full: '完整 82 场' };

export const SALARY_CAP = 140_000; // 单位：千美元式虚构货币“币”，k
export const TAX_LINE = 170_000;
export const MIN_SALARY = 1_500;
export const MAX_SALARY = 48_000;
export const ROSTER_MIN = 13;
export const ROSTER_MAX = 15;
