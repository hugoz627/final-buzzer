import { CRESTS, crestSvg } from '../src/ui/teamcrest';
import { teamColors } from '../src/core/names';

const TEAM_IDX: Record<string, number> = { YCT: 7, RCF: 11, XYW: 15, YSD: 21 };

const root = document.getElementById('root')!;
root.style.display = 'flex';
root.style.flexWrap = 'wrap';
root.style.gap = '28px';
for (const abbr of Object.keys(CRESTS)) {
  const colors = teamColors(TEAM_IDX[abbr]);
  const def = CRESTS[abbr];
  const col = document.createElement('div');
  col.style.display = 'flex';
  col.style.flexDirection = 'column';
  col.style.alignItems = 'center';
  col.style.gap = '8px';
  col.style.color = '#e8eefc';
  col.innerHTML = `
    <div>${crestSvg(abbr, colors, 220)}</div>
    <div style="background:#161b2a;padding:6px;border-radius:8px">${crestSvg(abbr, colors, 24)}</div>
    <div style="background:#161b2a;padding:6px;border-radius:8px">${crestSvg(abbr, colors, 16)}</div>
    <div>${abbr} ${def.name}</div>`;
  root.appendChild(col);
}
(window as unknown as { ready: boolean }).ready = true;
