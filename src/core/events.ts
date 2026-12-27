import { Rng, clamp } from './rng';
import { ovr } from './player';
import { rosterOf, teamName } from './league';
import type { GameEvent, GameSave, Player } from './types';

const id = (s: GameSave) => `ev${s.nextId++}`;

/** 更衣室事件：有前因后果和取舍。仅针对玩家球队。 */
export function maybeEvents(s: GameSave, rng: Rng) {
  if (s.phase !== 'regular' || s.day < 8 || s.events.length >= 2) return;
  const t = s.teams[s.user];
  const ps = rosterOf(s, t).sort((a, b) => ovr(b) - ovr(a));
  const has = (kind: string, pid?: string) => s.events.some((e) => e.kind === kind && (!pid || e.pid === pid));
  const gp = Math.max(1, t.rec.w + t.rec.l);
  // 1. 出场时间不满：主力级球员场均很少上场
  if (!has('minutes') && rng.chance(0.08)) {
    const p = ps.slice(0, 6).find((x) => x.st.gp >= 6 && x.st.min / x.st.gp < 15 && x.morale < 66);
    if (p) { s.events.push({ id: id(s), kind: 'minutes', pid: p.id, day: s.day, title: `${p.name} 不满出场时间`, body: `${p.name}（综合 ${ovr(p)}，球队第 ${ps.indexOf(p) + 1} 强）场均仅 ${(p.st.min / p.st.gp).toFixed(1)} 分钟，更衣室里开始有怨言。`, options: [
      { id: 'promise', label: '答应增加出场时间', hint: '士气 +12，并把他的出场目标设为 24 分钟；其他轮换球员可能受挤压。' },
      { id: 'earn', label: '让他在训练里争取', hint: '士气 -8；工作狂/领袖型会把压力化为动力（成长 +）。' },
      { id: 'trade', label: '同意他的交易请求', hint: '他会被挂牌，价值打折；全队士气 -3。' }] }); return; }
  }
  // 2. 连败
  const streak = t.rec.streak;
  if (!has('streak') && streak <= -5 && rng.chance(0.5)) {
    s.events.push({ id: id(s), kind: 'streak', day: s.day, title: `连败 ${-streak} 场`, body: `球队陷入 ${-streak} 连败，媒体和球迷都在追问。你要怎么处理更衣室？`, options: [
      { id: 'hard', label: '加练，严抓纪律', hint: '全队士气 -4，但战术默契提升（接下来 5 场球队教练评级 +3）；受伤风险略升。' },
      { id: 'rest', label: '放假一天，缓解压力', hint: '全队士气 +6；老板信任 -2。' },
      { id: 'meeting', label: '召开球员内部会议', hint: '有领袖型球员时士气 +8，否则只有 +2。' }] }); return;
  }
  // 3. 自我型球星要球权
  if (!has('diva') && rng.chance(0.04)) {
    const p = ps.slice(0, 2).find((x) => x.pers === 'diva' && t.tactics.usageBias < 0.6);
    if (p) { s.events.push({ id: id(s), kind: 'diva', pid: p.id, day: s.day, title: `${p.name} 想要更多球权`, body: `${p.name} 认为进攻体系没有把球交给他，私下向媒体抱怨。`, options: [
      { id: 'give', label: '提高球权倾斜（+0.15）', hint: '他士气 +15，其他首发士气 -3；进攻更依赖他。' },
      { id: 'refuse', label: '拒绝，强调团队', hint: '他士气 -12；有 25% 概率进入交易请求状态。' }] }); return; }
  }
  // 4. 导师
  if (!has('mentor') && rng.chance(0.03)) {
    const vet = ps.find((x) => x.age >= 30 && (x.pers === 'leader' || x.r.iq >= 65));
    const young = ps.find((x) => x.age <= 22 && !x.mentor);
    if (vet && young) { s.events.push({ id: id(s), kind: 'mentor', pid: young.id, day: s.day, title: `让 ${vet.name} 带 ${young.name}？`, body: `${vet.name}（${vet.age} 岁）愿意担任新秀 ${young.name} 的导师。`, options: [
      { id: 'yes', label: '安排导师关系', hint: `${young.name} 的成长 +，球商加成；${vet.name} 士气 +5。` },
      { id: 'no', label: '不安排', hint: '无变化。' }] }); (s.events[s.events.length - 1] as GameEvent & { vet?: string }).vet = vet.id; return; }
  }
  // 5. 爱玩球员违纪
  if (!has('party') && rng.chance(0.03) && gp > 10) {
    const p = ps.find((x) => x.pers === 'playful');
    if (p) { s.events.push({ id: id(s), kind: 'party', pid: p.id, day: s.day, title: `${p.name} 深夜外出`, body: `有人拍到 ${p.name} 在比赛前一晚外出。球队规定宵禁。`, options: [
      { id: 'fine', label: '罚款并公开批评', hint: '他士气 -8；全队纪律 +（士气 +2）。' },
      { id: 'private', label: '私下谈话', hint: '他士气 +3；有 30% 概率再犯（下次事件更严重）。' },
      { id: 'ignore', label: '装作不知道', hint: '全队士气 -2；他状态不受影响。' }] }); return; }
  }
}

export function applyEventChoice(s: GameSave, evId: string, opt: string): string {
  const k = s.events.findIndex((e) => e.id === evId); if (k < 0) return '';
  const ev = s.events[k] as GameEvent & { vet?: string };
  const t = s.teams[s.user]; const p = ev.pid ? s.players[ev.pid] : undefined;
  const team = rosterOf(s, t);
  const rng = new Rng(s.rng); let msg = '';
  const mor = (x: Player, d: number) => { x.morale = clamp(x.morale + d, 5, 100); };
  switch (ev.kind) {
    case 'minutes': if (p) {
      if (opt === 'promise') { mor(p, 12); t.minutes[p.id] = 24; msg = `${p.name} 得到了出场承诺（目标 24 分钟）。`; }
      else if (opt === 'earn') { mor(p, -8); if (p.pers === 'grinder' || p.pers === 'leader') { p.train = p.train === 'balanced' ? 'shooting' : p.train; mor(p, 6); msg = `${p.name} 把怨气化成了加练的动力。`; } else msg = `${p.name} 憋着一口气。`; }
      else { mor(p, -10); team.forEach((x) => mor(x, -3)); p.ask = Math.round((p.contract?.salary ?? 2000) * 0.9); msg = `${p.name} 被挂牌，交易页可以看到他。`; (p as Player & { tradeReq?: boolean }).tradeReq = true; }
    } break;
    case 'streak':
      if (opt === 'hard') { team.forEach((x) => mor(x, -4)); t.coachRating += 3; msg = '严格的训练让球队更有秩序。'; }
      else if (opt === 'rest') { team.forEach((x) => mor(x, 6)); t.owner.trust = clamp(t.owner.trust - 2, 0, 100); msg = '球员们松了口气。'; }
      else { const lead = team.some((x) => x.pers === 'leader'); team.forEach((x) => mor(x, lead ? 8 : 2)); msg = lead ? '领袖站了出来，更衣室重新凝聚。' : '会议没起太大作用。'; }
      break;
    case 'diva': if (p) {
      if (opt === 'give') { t.tactics.usageBias = clamp(t.tactics.usageBias + 0.15, 0, 1); mor(p, 15); team.slice(0, 5).filter((x) => x !== p).forEach((x) => mor(x, -3)); msg = `${p.name} 满意了，球权向他倾斜。`; }
      else { mor(p, -12); if (rng.chance(0.25)) { (p as Player & { tradeReq?: boolean }).tradeReq = true; msg = `${p.name} 递交了交易请求。`; } else msg = `${p.name} 压下了不满。`; }
    } break;
    case 'mentor': if (p) {
      if (opt === 'yes' && ev.vet) { p.mentor = ev.vet; const v = s.players[ev.vet]; if (v) mor(v, 5); msg = `${p.name} 有了导师。`; } else msg = '没有安排。';
    } break;
    case 'party': if (p) {
      if (opt === 'fine') { mor(p, -8); team.forEach((x) => mor(x, 2)); msg = '纪律得到了强调。'; }
      else if (opt === 'private') { mor(p, 3); msg = rng.chance(0.3) ? `${p.name} 没有放在心上……` : `${p.name} 点头答应。`; }
      else { team.forEach((x) => mor(x, -2)); msg = '大家心里都有数。'; }
    } break;
  }
  s.events.splice(k, 1);
  s.news.unshift({ y: s.y, day: s.day, text: `${teamName(t)}：${ev.title} → ${msg}` });
  return msg;
}
