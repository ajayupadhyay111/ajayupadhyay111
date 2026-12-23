// Draws assets/stats.svg and assets/invaders.svg from your real GitHub data.
// Runs daily in .github/workflows/arcade.yml. No dependencies.
//   GITHUB_TOKEN=... GITHUB_REPOSITORY_OWNER=<user> node scripts/arcade-stats.mjs
//   node scripts/arcade-stats.mjs --placeholder   (draws the "waiting" version)
import fs from 'node:fs';

const root = new URL('../', import.meta.url);
const glyphs = JSON.parse(fs.readFileSync(new URL('scripts/glyphs.json', root)));
const C = { ink: '#150d2b', bar: '#0d0820', bg: '#170d33', card: '#24124c', line: '#5b3a86', coral: '#ee4f5f', saf: '#ff8a34', gold: '#ffce5c', cream: '#fff1d0', teal: '#2fd3bd', sky: '#58b7ff', leaf: '#5fd068', dim: '#a893c9' };
const LEVELS = { FIRST_QUARTILE: '#8f4fd0', SECOND_QUARTILE: '#ee4f5f', THIRD_QUARTILE: '#ff8a34', FOURTH_QUARTILE: '#ffce5c' };

// ---------- data ----------
async function gql(query, variables) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `bearer ${process.env.GITHUB_TOKEN}`, 'content-type': 'application/json', 'user-agent': 'arcade-stats' },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.errors) throw new Error(`GitHub API ${res.status}: ${JSON.stringify(json.errors ?? json)}`);
  return json.data;
}

async function load(login) {
  const { user } = await gql(`query($login:String!){user(login:$login){
    followers{totalCount} pullRequests{totalCount} issues{totalCount}
    repositories(first:100,ownerAffiliations:OWNER,isFork:false,privacy:PUBLIC,orderBy:{field:STARGAZERS,direction:DESC}){totalCount nodes{stargazerCount languages(first:10,orderBy:{field:SIZE,direction:DESC}){edges{size node{name color}}}}}
    contributionsCollection{contributionYears contributionCalendar{totalContributions weeks{contributionDays{date contributionCount contributionLevel weekday}}}}
  }}`, { login });
  const cc = user.contributionsCollection;
  const years = cc.contributionYears;
  let all = {};
  if (years.length) {
    const parts = years.map((y) => `y${y}:contributionsCollection(from:"${y}-01-01T00:00:00Z",to:"${y}-12-31T23:59:59Z"){contributionCalendar{totalContributions weeks{contributionDays{date contributionCount}}}}`);
    all = (await gql(`query($login:String!){user(login:$login){${parts.join(' ')}}}`, { login })).user;
  }
  const langs = {};
  for (const repo of user.repositories.nodes) for (const { size, node } of repo.languages.edges) {
    (langs[node.name] ??= { name: node.name, color: node.color ?? C.dim, size: 0 }).size += size;
  }
  const calendars = Object.values(all).map((v) => v.contributionCalendar);
  return {
    weeks: cc.contributionCalendar.weeks,
    lastYear: cc.contributionCalendar.totalContributions,
    total: calendars.reduce((n, c) => n + c.totalContributions, 0),
    ...streaks(calendars.flatMap((c) => c.weeks.flatMap((w) => w.contributionDays))),
    prs: user.pullRequests.totalCount, issues: user.issues.totalCount, followers: user.followers.totalCount,
    repos: user.repositories.totalCount, stars: user.repositories.nodes.reduce((n, r) => n + r.stargazerCount, 0),
    langs: Object.values(langs).sort((a, b) => b.size - a.size),
  };
}

export function streaks(days, today = new Date().toISOString().slice(0, 10)) {
  const list = [...new Map(days.filter((d) => d.date <= today).map((d) => [d.date, d.contributionCount]))].sort(([a], [b]) => (a < b ? -1 : 1));
  let longest = 0, run = 0;
  for (const [, n] of list) { run = n ? run + 1 : 0; longest = Math.max(longest, run); }
  let i = list.length - 1, current = 0;
  if (i >= 0 && !list[i][1]) i--; // today can still be empty
  for (; i >= 0 && list[i][1]; i--) current++;
  return { current, longest };
}

// ---------- drawing ----------
const r = (n) => +n.toFixed(2);
const pct = (t) => `${r(t * 100)}%`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const width = (s, size, font = 'b') => [...s].reduce((n, c) => n + (glyphs[font][c] ?? glyphs[font]['?'])[0], 0) * size;
function text(str, x, y, size, fill, { font = 'b', align = 'left', attrs = '' } = {}) {
  str = String(str);
  if (align === 'right') x -= width(str, size, font);
  if (align === 'middle') x -= width(str, size, font) / 2;
  let cx = 0, d = '';
  for (const c of str) {
    const [w, path] = glyphs[font][c] ?? glyphs[font]['?'];
    d += path.replace(/M(-?[\d.]+) (-?[\d.]+)/g, (_, a, b) => `M${+a + cx} ${b}`);
    cx += w;
  }
  return `<path ${attrs} transform="translate(${r(x)} ${r(y)}) scale(${size})" fill="${fill}" d="${d}"/>`;
}
const rect = (x, y, w, h, fill, attrs = '') => `<rect x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(h)}" fill="${fill}" ${attrs}/>`;
const notch = (w, h, n, o = 0) => `M${2 * n + o} ${o}H${w - 2 * n + o}V${n + o}H${w - n + o}V${2 * n + o}H${w + o}V${h - 2 * n + o}H${w - n + o}V${h - n + o}H${w - 2 * n + o}V${h + o}H${2 * n + o}V${h - n + o}H${n + o}V${h - 2 * n + o}H${o}V${2 * n + o}H${n + o}V${n + o}H${2 * n + o}Z`;
function panel(w, h, title, css, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" shape-rendering="crispEdges"><title>${esc(title)}</title><style>${css}@media (prefers-reduced-motion:reduce){*{animation:none!important}}</style><defs><clipPath id="fr"><path d="${notch(w, h, 4)}"/></clipPath></defs><g clip-path="url(#fr)">${rect(0, 0, w, h, C.bg)}${body}</g><path fill="${C.line}" fill-rule="evenodd" d="${notch(w, h, 4)}${notch(w - 8, h - 8, 4, 4)}"/></svg>`;
}
const header = (w, left, right) => rect(0, 0, w, 52, C.bar) + text(left, 22, 36, 2.5, C.gold, { font: 'h' }) + text(right, w - 22, 36, 2, C.saf, { font: 'h', align: 'right' });
const num = (n) => n.toLocaleString('en-US');

function pixels(rows, colors, s = 1) {
  const paths = {};
  rows.forEach((row, y) => [...row].forEach((c, x) => { if (colors[c]) paths[c] = (paths[c] ?? '') + `M${x * s} ${y * s}h${s}v${s}h-${s}z`; }));
  return Object.entries(paths).map(([c, d]) => `<path fill="${colors[c]}" d="${d}"/>`).join('');
}

export function drawStats(d) {
  const W = 840, H = 420;
  let css = '@keyframes row{0%{opacity:1}14.28%,100%{opacity:0}}@keyframes fl{50%{transform:scaleY(1.12) scaleX(.94)}}@keyframes fi{50%{transform:scaleY(1.3)}}@keyframes gr{0%{transform:scaleX(0)}25%,100%{transform:scaleX(1)}}@keyframes sh{to{transform:translateX(16px)}}@keyframes bk{50%{opacity:.15}}';
  const rows = [['CONTRIBUTIONS', d?.total], ['LAST 12 MONTHS', d?.lastYear], ['PULL REQUESTS', d?.prs], ['ISSUES', d?.issues], ['PUBLIC REPOS', d?.repos], ['STARS', d?.stars], ['FOLLOWERS', d?.followers]];
  const colors = [C.gold, C.saf, C.coral, '#d67be0', C.sky, C.teal, C.leaf];
  let o = header(W, 'HIGH SCORES', d ? 'LIVE FROM GITHUB' : 'INSERT COIN');
  rows.forEach(([label, value], i) => {
    const y = 72 + i * 46;
    o += `<g opacity="${i ? 0 : 1}" style="animation:row 7s ${i - 7}s step-end infinite">${rect(22, y, 430, 40, '#4a2a94')}${rect(22, y, 4, 40, C.saf)}</g>`;
    o += text(i + 1, 38, y + 28, 2, colors[i], { font: 'h' }) + text(label, 72, y + 27, 1.75, C.cream, { font: 'h' }) + text(value == null ? '---' : num(value), 440, y + 28, 2, colors[i], { font: 'h', align: 'right' });
  });
  // streak
  o += rect(472, 72, 346, 132, C.card) + rect(472, 72, 346, 4, C.coral);
  const flame = pixels(['....a....', '...aa..a.', '..aaa.aa.', '.aaaaaaa.', '.aabbaaaa', 'aabbbbaaa', 'aabbccbaa', 'aabcccbaa', '.abcccba.', '..bbcbb..'], { a: C.coral, b: C.saf, c: C.gold }, 9);
  o += `<g transform="translate(538 186)"><g style="animation:fl .5s steps(3) infinite"><g transform="translate(-40 -90)">${flame}</g></g></g>`;
  o += text(d ? num(d.current) : '--', 606, 132, 4, C.gold, { font: 'h' }) + text('DAY STREAK', 606, 158, 1.75, C.cream, { font: 'h' }) + text(`Longest: ${d ? num(d.longest) + (d.longest === 1 ? ' day' : ' days') : '--'}`, 606, 186, 1.75, C.dim);
  // languages
  o += rect(472, 216, 346, 174, C.card) + rect(472, 216, 346, 4, C.teal);
  const total = d ? d.langs.reduce((n, l) => n + l.size, 0) : 0;
  const top = d ? d.langs.slice(0, 5) : [];
  if (!top.length) o += text(d ? 'No public code yet' : 'Scores load after', 645, 292, 2, C.cream, { align: 'middle' }) + (d ? '' : text('the first daily run', 645, 318, 2, C.cream, { align: 'middle' }));
  top.forEach((l, i) => {
    const y = 230 + i * 31, share = l.size / total, w = Math.max(6, 110 * (l.size / top[0].size));
    const name = l.name.length > 12 ? l.name.slice(0, 11) + '.' : l.name;
    o += text(name, 486, y + 20, 1.6, C.cream) + rect(632, y + 6, 110, 14, C.bar) + `<g transform="translate(632 ${y + 6})"><rect width="${r(w)}" height="14" fill="${esc(l.color)}" style="animation:gr 7s ${r(i * 0.15)}s steps(20) infinite both"/>${rect(0, 0, w, 3, '#fff', `opacity=".3" style="animation:gr 7s ${r(i * 0.15)}s steps(20) infinite both"`)}</g>` + text((share * 100).toFixed(share < 0.1 ? 1 : 0) + '%', 808, y + 20, 1.6, C.gold, { align: 'right' });
  });
  return panel(W, H, d ? `GitHub stats. ${rows.map(([a, b]) => `${a.toLowerCase()}: ${b}`).join(', ')}. Current streak ${d.current} days, longest ${d.longest}. Top languages: ${top.map((l) => l.name).join(', ')}` : 'GitHub stats, waiting for the first run', css, o);
}

export function drawInvaders(d) {
  const W = 840, H = 270, D = 26, step = 14, X0 = 49, Y0 = 78, shipY = 226, start = 0.03, sweep = 0.75, back = 0.92;
  const weeks = d ? d.weeks.slice(-53) : Array.from({ length: 53 }, () => ({ contributionDays: Array.from({ length: 7 }, (_, weekday) => ({ weekday, contributionCount: 0 })) }));
  let css = '@keyframes st{50%{opacity:.15}}@keyframes wig{50%{transform:translateY(1.5px)}}@keyframes th{50%{transform:scaleY(.4)}}';
  let defs = '', o = header(W, 'COMMIT INVADERS', d ? `SCORE ${num(d.lastYear)}` : 'READY?');
  const alien = ['a.aa.a', '.aaaa.', 'a.aa.a', 'aaaaaa', '.a..a.', 'a....a'];
  for (const [k, c] of Object.entries(LEVELS)) defs += `<g id="${k}">${pixels(alien, { a: c }, 2)}</g>`;
  for (let i = 0; i < 40; i++) o += rect((i * 211) % W, 56 + ((i * 97) % 200), 2, 2, C.cream, `opacity=".5" style="animation:st ${1.5 + (i % 5) * 0.6}s ${(i % 7) * 0.3}s step-end infinite"`);
  const at = (i) => start + (sweep * i) / (weeks.length - 1);
  let empty = '';
  weeks.forEach((w, i) => {
    const x = X0 + i * step;
    let cells = '';
    for (const day of w.contributionDays) {
      const y = Y0 + day.weekday * step;
      if (day.contributionCount && LEVELS[day.contributionLevel]) cells += `<use href="#${day.contributionLevel}" x="${x}" y="${y}"/>`;
      empty += `M${x + 4} ${y + 4}h4v4h-4z`;
    }
    if (!cells) return;
    const t = at(i), hit = t + 0.012;
    css += `@keyframes a${i}{0%,${pct(hit)}{opacity:1}${pct(hit + 0.0005)},${pct(back)}{opacity:0}${pct(back + 0.0005)},100%{opacity:1}}`;
    css += `@keyframes b${i}{0%,${pct(t)}{opacity:0;transform:translateY(0)}${pct(t + 0.0005)}{opacity:1}${pct(hit)}{opacity:1;transform:translateY(-${shipY - Y0 - 8}px)}${pct(hit + 0.0005)},100%{opacity:0;transform:translateY(0)}}`;
    css += `@keyframes c${i}{0%,${pct(hit)}{opacity:0;transform:scale(.3)}${pct(hit + 0.0005)}{opacity:1}${pct(hit + 0.02)}{opacity:0;transform:scale(1.6)}100%{opacity:0}}`;
    o += `<g style="animation:a${i} ${D}s linear infinite">${cells}</g>${rect(x + 4, shipY - 14, 4, 16, C.teal, `opacity="0" style="animation:b${i} ${D}s linear infinite"`)}<g transform="translate(${x + 6} ${Y0 + 48})"><path fill="${C.cream}" opacity="0" style="animation:c${i} ${D}s linear infinite" d="M-2 -40h4v12h-4zM-2 28h4v12h-4zM-14 -14h4v4h-4zM10 -14h4v4h-4zM-14 12h4v4h-4zM10 12h4v4h-4zM-3 -3h6v6h-6z"/></g>`;
  });
  css += `@keyframes ship{0%,${pct(start)}{transform:translateX(${X0}px)}${pct(start + sweep)}{transform:translateX(${X0 + (weeks.length - 1) * step}px)}${pct(0.86)}{transform:translateX(${X0 + (weeks.length - 1) * step}px)}100%{transform:translateX(${X0}px)}}`;
  const ship = pixels(['....a....', '....a....', '...bbb...', '.b.bcb.b.', 'bb.bcb.bb', 'bbbbbbbbb', 'bb.bbb.bb'], { a: C.teal, b: C.cream, c: C.coral }, 3);
  o += `<g style="animation:ship ${D}s linear infinite"><g transform="translate(-7 ${shipY})">${ship}<g transform="translate(13.5 21)">${rect(-4, 0, 8, 9, C.saf, 'style="animation:th .2s step-end infinite"')}</g></g></g>`;
  if (!d) o += rect(270, 104, 300, 46, C.bar) + text('Waiting for first run', 420, 134, 2, C.cream, { align: 'middle' });
  return panel(W, H, d ? `Commit Invaders: ${d.lastYear} contributions in the last 12 months` : 'Commit Invaders, waiting for the first run', css, `<defs>${defs}</defs><path fill="#2c1a57" d="${empty}"/>${o}`);
}

const main = process.argv[1] && import.meta.url === new URL(`file://${fs.realpathSync(process.argv[1])}`).href;
if (main) {
  const data = process.argv.includes('--placeholder') ? null : await load(process.env.GITHUB_REPOSITORY_OWNER);
  fs.mkdirSync(new URL('assets/', root), { recursive: true });
  fs.writeFileSync(new URL('assets/stats.svg', root), drawStats(data));
  fs.writeFileSync(new URL('assets/invaders.svg', root), drawInvaders(data));
  console.log(data ? `Drew stats: ${data.total} contributions, ${data.current} day streak` : 'Drew placeholders');
}
