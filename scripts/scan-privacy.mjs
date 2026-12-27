// 公开仓库隐私扫描：邮箱、本机路径、密钥特征、提交作者。推送前运行：npm run scan
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 });
const problems = [];
const files = git('ls-files').split('\n').filter(Boolean);
const SKIP = /\.(png|jpg|jpeg|gif|ico|woff2?|lock)$|package-lock\.json$|scan-privacy\.mjs$/;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const OK_EMAIL = /(@users\.noreply\.github\.com|@example\.(com|org)|@types\/|@playwright\/|@vitest\/|@rollup\/|@esbuild\/|@babel\/|@jridgewell\/|@isaacs\/|@sinclair\/|@vitejs\/|@anthropic)/;
const PATHS = [/[A-Za-z]:\\Users\\/i, /\/Users\/[a-z0-9_-]+\//i, /\/home\/[a-z0-9_-]+\//i, /systemprofile/i, /C:\/Windows\//i];
const SECRETS = [/gh[pousr]_[A-Za-z0-9]{20,}/, /AKIA[0-9A-Z]{16}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /sk-[A-Za-z0-9]{32,}/, /xox[baprs]-[A-Za-z0-9-]{10,}/];
const THIRD = [/nba\.com/i, /getty ?images/i, /espn\.com/i];

for (const f of files) {
  if (SKIP.test(f)) continue;
  let text; try { text = readFileSync(f, 'utf8'); } catch { continue; }
  for (const m of text.match(EMAIL) ?? []) if (!OK_EMAIL.test(m)) problems.push(`${f}: 邮箱 ${m}`);
  for (const r of PATHS) if (r.test(text)) problems.push(`${f}: 疑似本机路径 ${r}`);
  for (const r of SECRETS) if (r.test(text)) problems.push(`${f}: 疑似密钥 ${r}`);
  for (const r of THIRD) if (r.test(text)) problems.push(`${f}: 第三方来源 ${r}`);
}
// 全部提交的作者与提交者邮箱
// PR 的 CI 里 HEAD 是 GitHub 临时合成的合并提交（不属于仓库历史），只扫 PR 分支本身的提交
const revs = process.env.GITHUB_EVENT_NAME === 'pull_request' ? ['HEAD^2'] : ['--all'];
const log = git('log', ...revs, '--format=%H|%an|%ae|%cn|%ce|%B%x00').split('\0').filter((x) => x.trim());
for (const e of log) {
  const [h, an, ae, cn, ce, ...rest] = e.trim().split('|');
  for (const mail of [ae, ce]) if (!/@users\.noreply\.github\.com$/.test(mail) && !/^noreply@github\.com$/.test(mail)) problems.push(`提交 ${h.slice(0, 8)}: 邮箱 ${mail}（${an}/${cn}）`);
  const body = rest.join('|');
  for (const m of body.match(EMAIL) ?? []) if (!/noreply/.test(m)) problems.push(`提交 ${h.slice(0, 8)}: 信息中含邮箱 ${m}`);
}
if (problems.length) { console.error('隐私扫描发现问题：\n' + problems.join('\n')); process.exit(1); }
console.log(`隐私扫描通过：${files.length} 个文件，${log.length} 个提交。`);
