// Génère le profil « carrés de contribution » : hero, about, stack, streak, stats, projects, footer.
// Chaque SVG existe en deux variantes (sombre / claire), autonome : aucune police ni image externe.
// Usage : node scripts/carres.mjs [login=Ushxo] [dossier_sortie=assets]
// Données : `gh api` (en CI, GH_TOKEN suffit ; un jeton personnel ajoute les dépôts privés aux compteurs).
// Tout le texte visible est en anglais. Aucun nom de dépôt privé n'est écrit dans les SVG.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [login = 'Ushxo', out = 'assets'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const ICI = dirname(fileURLToPath(import.meta.url));

// ---------- Jetons : un seul accent rouge néon en 5 niveaux ----------
const THEMES = {
  sombre: {
    bg: '#0d1117', bord: '#30363d', texte: '#e6edf3', doux: '#8b949e', accent: '#ff2a3c', tuile: '#161b22',
    niv: ['#161b22', '#3d0c11', '#7a151e', '#b81d2a', '#ff2a3c'], lang: ['#ff2a3c', '#b81d2a', '#7a151e', '#3d0c11', '#2a1117', '#1f242c'],
  },
  // Clair : sur blanc, l'intensité monte en foncé (les rouges sombres du mode sombre y inverseraient la lecture).
  clair: {
    bg: '#ffffff', bord: '#d0d7de', texte: '#1f2328', doux: '#59636e', accent: '#b81d2a', tuile: '#f6f8fa',
    niv: ['#f3e2e4', '#f8b9bf', '#ee7580', '#d93343', '#b81d2a'], lang: ['#b81d2a', '#d93343', '#ee7580', '#f8b9bf', '#f5cfd3', '#e9ecef'],
  },
};
const MONO = 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace';
const W = 860;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
let DECAL = 0; // décalage de départ de la section en cours (s)
const sec = (n) => `${(n + DECAL).toFixed(3).replace(/0+$/, '').replace(/\.$/, '')}s`;
const hash7 = (s) => createHash('sha1').update(s).digest('hex').slice(0, 7);
function aleatoire(graine) { // mulberry32 : « hasard » stable d'un build à l'autre
  let a = graine;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------- Données réelles ----------
const gh = (args) => execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
function gql(query, vars = {}) {
  const args = ['api', 'graphql', '-f', `query=${query}`];
  for (const [k, v] of Object.entries(vars)) args.push('-f', `${k}=${v}`);
  const r = JSON.parse(gh(args));
  if (r.errors) throw new Error(JSON.stringify(r.errors));
  return r.data;
}

function charger() {
  const U = login;
  const cal = gql(
    `query($l:String!){ user(login:$l){ createdAt pullRequests{totalCount}
      contributionsCollection{ restrictedContributionsCount contributionCalendar{ totalContributions weeks{ contributionDays{ date contributionCount contributionLevel } } } } } }`,
    { l: U },
  ).user;
  const NIVEAUX = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };
  const semaines = cal.contributionsCollection.contributionCalendar.weeks.map((w) =>
    w.contributionDays.map((j) => ({ date: j.date, n: j.contributionCount, niv: NIVEAUX[j.contributionLevel] })));
  const total = cal.contributionsCollection.contributionCalendar.totalContributions;

  // Commits : somme des commits visibles, année par année (l'API limite une collection à un an).
  const debut = new Date(cal.createdAt).getUTCFullYear();
  const annee = new Date().getUTCFullYear();
  let commits = 0;
  for (let a = debut; a <= annee; a++) {
    const d = gql(
      `query($l:String!,$f:DateTime!,$t:DateTime!){ user(login:$l){ contributionsCollection(from:$f,to:$t){ totalCommitContributions } } }`,
      { l: U, f: `${a}-01-01T00:00:00Z`, t: a === annee ? new Date().toISOString() : `${a}-12-31T23:59:59Z` },
    );
    commits += d.user.contributionsCollection.totalCommitContributions;
  }

  const repos = gql(`query($l:String!){ user(login:$l){ repositories(ownerAffiliations:OWNER){ totalCount } } }`, { l: U }).user.repositories.totalCount;

  // Dépôts publics (non forkés) : about, projects. Épinglés publics d'abord, sinon les plus récents.
  const g = gql(
    `query($l:String!){ user(login:$l){
      pinnedItems(first:6,types:REPOSITORY){ nodes{ ... on Repository{ name isPrivate } } }
      repositories(ownerAffiliations:OWNER,privacy:PUBLIC,isFork:false,first:100,orderBy:{field:CREATED_AT,direction:DESC}){
        nodes{ name description createdAt stargazerCount url primaryLanguage{ name } } } } }`,
    { l: U },
  ).user;
  const publics = g.repositories.nodes;
  const epingles = g.pinnedItems.nodes.filter((n) => n && n.name && !n.isPrivate).map((n) => publics.find((p) => p.name === n.name)).filter(Boolean);
  const projets = (epingles.length ? epingles : publics.filter((p) => p.name !== U)).slice(0, 4);

  // Langages : octets sur tous les dépôts non forkés du compte (privés inclus si le jeton les voit). Seuls les noms de langages sortent.
  let noms;
  try {
    noms = gh(['api', 'user/repos?affiliation=owner&per_page=100', '--paginate', '-q', `.[]|select(.owner.login=="${U}" and .fork==false)|.name`]).trim().split('\n').filter(Boolean);
  } catch { noms = publics.map((p) => p.name); }
  const langues = {};
  for (const n of noms) {
    const r = JSON.parse(gh(['api', `repos/${U}/${n}/languages`]));
    for (const [k, v] of Object.entries(r)) langues[k] = (langues[k] ?? 0) + v;
  }
  return { total, semaines, commits, debut, prs: cal.pullRequests.totalCount, repos, langues, publics, projets, cree: cal.createdAt, prives: cal.contributionsCollection.restrictedContributionsCount };
}

// ---------- Briques communes ----------
const carre = (x, y, s, fill, style = '', cls = '') =>
  `<rect${cls ? ` class="${cls}"` : ''} x="${x}" y="${y}" width="${s}" height="${s}" rx="${s >= 10 ? 3 : 2}" fill="${fill}"${style ? ` style="${style}"` : ''}/>`;

function svg(T, h, titre, corps, css = '') {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${h}" viewBox="0 0 ${W} ${h}" role="img" aria-label="${esc(titre)}">
<title>${esc(titre)}</title>
<style>
text{font-family:${MONO}}
.p{transform-box:fill-box;transform-origin:center;animation:pop .42s cubic-bezier(.2,.8,.2,1) both}
@keyframes pop{from{opacity:0;transform:scale(.25)}}
.t{animation:fond .5s ease-out both}
@keyframes fond{from{opacity:0;transform:translateY(4px)}}
.u{transform-box:fill-box;transform-origin:center;animation:tuile .5s ease-out both}
@keyframes tuile{from{opacity:.12;transform:scale(.95)}}
.l{transform-box:fill-box;transform-origin:50% 0;animation:trace .3s ease-out both}
@keyframes trace{from{transform:scaleY(0)}}
${css}
${process.env.APERCU_STATIQUE ? '*{animation:none!important}' : ''}
@media (prefers-reduced-motion:reduce){.p,.t,.u,.l{animation:none}}
</style>
<rect x=".5" y=".5" width="${W - 1}" height="${h - 1}" rx="12" fill="${T.bg}" stroke="${T.bord}"/>
${corps}
</svg>
`;
}

const titreCmd = (T, nom, cmd, suite = '', y = 34) =>
  `<text x="28" y="${y}" font-size="13" font-weight="700" fill="${T.accent}">${esc(nom)}</text><text x="${28 + nom.length * 7.9 + 14}" y="${y}" font-size="13" fill="${T.doux}">${esc(cmd)}${suite ? `<tspan fill="${T.accent}" font-weight="700"> ${esc(suite)}</tspan>` : ''}</text>`;

// ---------- 1. Hero : portrait 30x30 + SAMI en lettres 5x7 + tagline ----------
const LETTRES = {
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  I: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'],
};
const TAGLINE = ['Software engineering student at ÉTS, founder of Auron Studio,', 'building web and desktop products in Montréal.'];
function hero(T) {
  const L = T.niv, H = 248;
  // Portrait : grille de niveaux 0 à 4 (scripts/portrait.txt), apparition du centre vers les bords, avec un peu de hasard.
  const grille = readFileSync(join(ICI, 'portrait.txt'), 'utf8').trim().split('\n');
  const ps = 6, pp = 7, px0 = 26, py0 = 19, alea = aleatoire(7);
  let portrait = '';
  grille.forEach((ligne, j) => [...ligne].forEach((ch, i) => {
    const dist = Math.hypot(i - 14.5, j - 14.5) / 20.5;
    portrait += carre(px0 + i * pp, py0 + j * pp, ps, L[+ch], `animation-delay:${sec(dist * 0.85 + alea() * 0.18)}`, 'p');
  }));
  // Nom : lettres 5x7, apparition de gauche à droite, après le portrait.
  const s = 11, pas = 13, nx = 272, ny = 40;
  let nom = '';
  [...'SAMI'].forEach((ch, li) => {
    for (let i = 0; i < 5; i++) for (let j = 0; j < 7; j++) {
      const col = li * 7 + i, d = sec(0.9 + col * 0.045 + j * 0.008);
      const x = nx + col * pas, y = ny + j * pas;
      if (LETTRES[ch][j][i] === '#') nom += carre(x, y, s, L[(col + j) % 5 === 0 ? 3 : 4], `animation-delay:${d}`, 'p');
      else nom += `<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="3" fill="${L[0]}" style="animation:vide .5s ease-out ${d} both;--d:${L[1 + ((col * 3 + j * 5) % 3)]}"/>`;
    }
  });
  const tag = TAGLINE.map((l, i) => `<text class="t" x="${nx}" y="${ny + 7 * pas + 40 + i * 24}" font-size="14" fill="${i ? T.doux : T.texte}" style="animation-delay:${sec(2 + i * 0.25)}">${esc(l)}</text>`).join('');
  return svg(T, H, 'Sami Madani: software engineering student at ÉTS, founder of Auron Studio, Montréal', `${portrait}\n${nom}\n${tag}`, '@keyframes vide{from{fill:var(--d)}}');
}

// ---------- 2. About : git log --graph ----------
const MESSAGES = {
  'domino-echecs': 'feat: Domino chess, a pixel-art Discord Activity',
  'plateau-releases': 'release: Plateau for Windows downloads',
  Ushxo: 'docs: GitHub profile README',
  'archipel-releases': "release: L'Archipel desktop app builds",
  'n8n-claude-contact-triage': 'feat: contact form triage with Claude in n8n',
};
function about(T, D) {
  const entrees = D.publics.slice(0, 5).map((r) => ({ msg: MESSAGES[r.name] ?? `feat: ${r.name}`, date: r.createdAt.slice(0, 10) }));
  entrees.push({ msg: 'init: joined GitHub', date: D.cree.slice(0, 10) });
  const y0 = 70, pas = 34, H = y0 + (entrees.length - 1) * pas + 36, nx = 40;
  let corps = '';
  entrees.forEach((e, i) => {
    const y = y0 + i * pas, d = 0.15 + i * 0.2;
    if (i < entrees.length - 1) corps += `<rect class="l" x="${nx - 1}" y="${y}" width="2" height="${pas}" fill="${T.niv[2]}" style="animation-delay:${sec(d + 0.1)}"/>`;
    corps += `<circle class="t" cx="${nx}" cy="${y}" r="5" fill="${i === 0 ? T.accent : T.bg}" stroke="${T.accent}" stroke-width="2" style="animation-delay:${sec(d)}"/>`;
    const head = i === 0 ? `<tspan fill="${T.accent}" font-weight="700"> (HEAD -> main)</tspan>` : '';
    corps += `<text class="t" x="62" y="${y + 4}" font-size="13" style="animation-delay:${sec(d)}"><tspan fill="${T.accent}" font-weight="700">${hash7(e.msg + e.date)}</tspan>${head}<tspan fill="${T.texte}" dx="10">${esc(e.msg)}</tspan></text>`;
    corps += `<text class="t" x="${W - 28}" y="${y + 4}" font-size="12" fill="${T.doux}" text-anchor="end" style="animation-delay:${sec(d)}">${e.date}</text>`;
  });
  return svg(T, H, 'About: git log --graph of public milestones', `${titreCmd(T, 'about', 'git log --graph')}\n${corps}`);
}

// ---------- 3. Stack : tuiles 7x2, icônes Simple Icons (CC0) en chemins inline ----------
const ICONES = JSON.parse(readFileSync(join(ICI, 'icones.json'), 'utf8'));
function couleurMarque(hex, T) {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  if (T === THEMES.clair) return `#${hex}`;
  if (lum < 0.05) return T.texte; // noir de marque : illisible sur fond sombre
  if (lum < 0.12) return `rgb(${Math.round(r + (255 - r) * 0.55)},${Math.round(g + (255 - g) * 0.55)},${Math.round(b + (255 - b) * 0.55)})`;
  return `#${hex}`;
}
function stack(T) {
  const cols = 7, tw = 108, th = 92, gx = 8, x0 = 28, y0 = 56;
  const rangees = Math.ceil(ICONES.length / cols), H = y0 + rangees * (th + 10) + 14;
  let corps = '';
  ICONES.forEach((ic, k) => {
    const col = k % cols, r = Math.floor(k / cols), x = x0 + col * (tw + gx), y = y0 + r * (th + 10);
    corps += `<g class="u" style="animation-delay:${sec(0.1 + col * 0.09 + r * 0.05)}"><rect x="${x}" y="${y}" width="${tw}" height="${th}" rx="10" fill="${T.tuile}" stroke="${T.bord}"/>
<g transform="translate(${x + tw / 2 - 18} ${y + 16}) scale(1.5)"><path d="${ic.path}" fill="${couleurMarque(ic.hex, T)}"/></g>
<text x="${x + tw / 2}" y="${y + 76}" font-size="12" fill="${T.texte}" text-anchor="middle">${esc(ic.label)}</text></g>`;
  });
  return svg(T, H, `Stack: ${ICONES.map((i) => i.label).join(', ')}`, `${titreCmd(T, 'stack', 'ls ~/stack | wc -l', String(ICONES.length))}\n${corps}`);
}

// ---------- 4. Streak : heatmap 53 x 7 ----------
const MOIS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function calculerSeries(semaines) {
  const jours = semaines.flat().filter((j) => j.date <= new Date().toISOString().slice(0, 10));
  let plus = 0, cur = 0;
  for (const j of jours) { cur = j.n > 0 ? cur + 1 : 0; plus = Math.max(plus, cur); }
  let serie = 0, i = jours.length - 1;
  if (i >= 0 && jours[i].n === 0) i--; // la journée en cours n'est pas finie : on compte depuis hier
  for (; i >= 0 && jours[i].n > 0; i--) serie++;
  return { plus, serie, jours };
}
function streak(T, D) {
  const s = 9, pas = 11, x0 = 28, y0 = 76, H = 200;
  const { plus, serie } = calculerSeries(D.semaines);
  let cases = '', mois = '', dernierMois = -1, dernierLabel = -9;
  D.semaines.forEach((sem, w) => {
    const m = new Date(sem[0].date + 'T00:00:00Z').getUTCMonth();
    if (m !== dernierMois && w < D.semaines.length - 2 && w - dernierLabel >= 3 && !(w === 0 && new Date(D.semaines[2][0].date + 'T00:00:00Z').getUTCMonth() !== m)) {
      dernierLabel = w; mois += `<text x="${x0 + w * pas}" y="${y0 - 10}" font-size="10" fill="${T.doux}">${MOIS[m]}</text>`;
    }
    dernierMois = m;
    sem.forEach((j, r) => { cases += carre(x0 + w * pas, y0 + r * pas, s, T.niv[j.niv], `animation-delay:${sec(0.1 + w * 0.032 + r * 0.004)}`, 'p'); });
  });
  const xr = x0 + 53 * pas + 36;
  const stats = [[D.total.toLocaleString('en-US'), 'contributions in the last year'], [String(plus), 'longest streak (days)'], [String(serie), 'current streak (days)']];
  const resume = stats.map(([v, l], i) => `<text class="t" x="${xr}" y="${y0 + 14 + i * 40}" font-size="22" font-weight="700" fill="${T.accent}" style="animation-delay:${sec(1.2 + i * 0.2)}">${esc(v)}</text><text class="t" x="${xr}" y="${y0 + 29 + i * 40}" font-size="11" fill="${T.doux}" style="animation-delay:${sec(1.2 + i * 0.2)}">${esc(l)}</text>`).join('');
  const lx = x0 + 53 * pas - 5 * (s + 4) - 62;
  const legende = `<text x="${lx}" y="${y0 + 7 * pas + 16}" font-size="10" fill="${T.doux}">Less</text>${T.niv.map((c, i) => carre(lx + 34 + i * (s + 4), y0 + 7 * pas + 8, s, c)).join('')}<text x="${lx + 34 + 5 * (s + 4) + 2}" y="${y0 + 7 * pas + 16}" font-size="10" fill="${T.doux}">More</text>`;
  return svg(T, H, `GitHub activity over the last year: ${D.total} contributions, longest streak ${plus} days, current streak ${serie} days`,
    `${titreCmd(T, 'streak', 'gh api graphql  # contributionCalendar')}\n${mois}\n${cases}\n${legende}\n${resume}`);
}

// ---------- 5. Stats : barres de carrés empilés (log) + waffle 10x10 des langages ----------
const BARRES_MAX = 8, ECHELLE = 3; // 10^3 = barre pleine
const hauteur = (v) => (v <= 0 ? 0 : Math.max(1, Math.round((Math.log10(1 + v) / ECHELLE) * BARRES_MAX)));
function repartir(parts, total) { // plus forts restes : la somme tombe exactement sur `total`
  const somme = parts.reduce((a, b) => a + b, 0);
  const brut = parts.map((p) => (p / somme) * total);
  const res = brut.map(Math.floor);
  let reste = total - res.reduce((a, b) => a + b, 0);
  brut.map((b, i) => [b - Math.floor(b), i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (reste-- > 0) res[i]++; });
  return res;
}
function stats(T, D) {
  const s = 12, pas = 15, H = 252, base = 196, ecart = 86, x0 = 36;
  const { plus, jours } = calculerSeries(D.semaines);
  const joursActifs = jours.filter((j) => j.n > 0).length;
  const donnees = [['commits', D.commits], ['PRs', D.prs], ['repos', D.repos], ['active days', joursActifs], ['best streak', plus]].filter(([, v]) => v > 0);
  let barres = '';
  donnees.forEach(([nom, v], i) => {
    const cx = x0 + i * ecart, h = hauteur(v);
    for (let r = 0; r < h; r++) {
      const niv = Math.max(1, Math.min(4, 1 + Math.floor((r / Math.max(1, BARRES_MAX - 1)) * 4)));
      [0, 1].forEach((k) => { barres += carre(cx + k * pas, base - (r + 1) * pas + (pas - s), s, T.niv[niv], `animation-delay:${sec(0.1 + i * 0.12 + r * 0.03 + k * 0.01)}`, 'p'); });
    }
    const top = base - h * pas - 4;
    barres += `<text class="t" x="${cx + pas - 1.5}" y="${top}" font-size="14" font-weight="700" fill="${T.texte}" text-anchor="middle" style="animation-delay:${sec(0.3 + i * 0.12 + h * 0.03)}">${v}</text>`;
    barres += `<text x="${cx + pas - 1.5}" y="${base + 20}" font-size="11" fill="${T.doux}" text-anchor="middle">${nom}</text>`;
  });
  // Waffle : 5 langages principaux + « Other », octets réels de tous les dépôts du compte.
  const tri = Object.entries(D.langues).sort((a, b) => b[1] - a[1]);
  const somme = tri.reduce((a, [, v]) => a + v, 0);
  const garde = tri.slice(0, 5), autres = somme - garde.reduce((a, [, v]) => a + v, 0);
  const noms = [...garde.map(([n]) => n), ...(autres > 0 ? ['Other'] : [])];
  const parts = [...garde.map(([, v]) => v), ...(autres > 0 ? [autres] : [])];
  const cases = repartir(parts, 100);
  const wx = 488, wy = 62, wp = 15, ws = 12;
  let waffle = '', n = 0;
  cases.forEach((nb, idx) => { for (let q = 0; q < nb; q++, n++) {
    // De gauche à droite : colonne par colonne, la dernière colonne se remplit en dernier.
    const col = Math.floor(n / 10), lig = n % 10;
    waffle += carre(wx + col * wp, wy + lig * wp, ws, T.lang[idx], `animation-delay:${sec(0.1 + col * 0.09 + lig * 0.006)}`, 'p');
  } });
  const lx = wx + 10 * wp + 22;
  const legende = noms.map((nm, idx) => `${carre(lx, wy + 2 + idx * 24, 11, T.lang[idx])}<text x="${lx + 19}" y="${wy + 12 + idx * 24}" font-size="12" fill="${T.texte}">${esc(nm)}</text><text x="${W - 28}" y="${wy + 12 + idx * 24}" font-size="12" fill="${T.doux}" text-anchor="end">${(parts[idx] / somme * 100).toFixed(1)}%</text>`).join('');
  const note = `<text x="28" y="${H - 14}" font-size="10" fill="${T.doux}">log scale · GitHub API · commits and PRs since ${D.debut} · other stats over the last year · languages by bytes</text>`;
  return svg(T, H, `GitHub stats: ${donnees.map(([n, v]) => `${v} ${n}`).join(', ')}; top languages ${garde.map(([n, v]) => `${n} ${(v / somme * 100).toFixed(1)}%`).join(', ')}`,
    `${titreCmd(T, 'stats', `gh api users/${login}`)}<text x="${wx}" y="34" font-size="13" fill="${T.doux}">languages</text>\n${barres}\n${waffle}${legende}\n${note}`);
}

// ---------- 6. Projects : cartes façon dépôts épinglés ----------
const DESCRIPTIONS = {
  'n8n-claude-contact-triage': 'Contact form triage with Claude AI in n8n: urgency, summary, draft reply, posted to Discord.',
  'archipel-releases': "Published builds of the L'Archipel desktop app: signed installers and update files.",
  'plateau-releases': 'Plateau for Windows downloads (a licence is required).',
  'domino-echecs': 'Chess against Domino the cat: a pixel-art Discord Activity.',
};
function coupe(texte, max) {
  const lignes = []; let l = '';
  for (const mot of texte.split(' ')) { if ((l + ' ' + mot).trim().length > max) { lignes.push(l.trim()); l = mot; } else l += ' ' + mot; }
  lignes.push(l.trim());
  return lignes.slice(0, 2);
}
function projects(T, D) {
  const cw = 398, ch = 112, x0 = 28, y0 = 54, H = y0 + 2 * (ch + 12) + 6;
  let corps = '';
  D.projets.forEach((p, k) => {
    const x = x0 + (k % 2) * (cw + 8), y = y0 + Math.floor(k / 2) * (ch + 12), d = 0.1 + k * 0.25;
    const lignes = coupe(DESCRIPTIONS[p.name] ?? p.description ?? '', 47);
    const bx = x + 16 + p.name.length * 8.4 + 12;
    corps += `<g class="u" style="animation-delay:${sec(d)}"><rect x="${x}" y="${y}" width="${cw}" height="${ch}" rx="8" fill="${T.tuile}" stroke="${T.bord}"/>
<text x="${x + 16}" y="${y + 28}" font-size="14" font-weight="700" fill="${T.accent}">${esc(p.name)}</text>
<rect x="${bx}" y="${y + 14}" width="46" height="20" rx="10" fill="none" stroke="${T.doux}" stroke-opacity=".6"/><text x="${bx + 23}" y="${y + 28}" font-size="11" fill="${T.doux}" text-anchor="middle">Public</text>
${lignes.map((l, i) => `<text x="${x + 16}" y="${y + 54 + i * 18}" font-size="12" fill="${T.doux}">${esc(l)}</text>`).join('')}
${p.primaryLanguage ? `<circle cx="${x + 22}" cy="${y + ch - 20}" r="5" fill="${T.accent}"/><text x="${x + 34}" y="${y + ch - 16}" font-size="12" fill="${T.doux}">${esc(p.primaryLanguage.name)}</text>` : ''}
<text x="${x + (p.primaryLanguage ? 34 + p.primaryLanguage.name.length * 7.4 + 22 : 16)}" y="${y + ch - 16}" font-size="12" fill="${T.doux}">★ ${p.stargazerCount}</text></g>`;
  });
  return svg(T, H, `Projects: ${D.projets.map((p) => p.name).join(', ')}`, `${titreCmd(T, 'projects', 'gh repo list --pinned')}\n${corps}`);
}

// ---------- 7. Footer : $ git push origin main ----------
function pied(T, D) {
  const H = 128, n = 48, s = 12, pas = 16, x0 = 28, y = 62;
  let cases = '';
  for (let i = 0; i < n; i++) cases += carre(x0 + i * pas, y, s, T.niv[Math.min(4, 1 + Math.floor((i / n) * 4.99))], `animation-delay:${sec(0.5 + i * 0.03)}`, 'p');
  const fin = 0.5 + n * 0.03 + 0.4, total = String(D.total);
  return svg(T, H, 'git push origin main: thanks for stopping by',
    `<text x="28" y="36" font-size="14" font-weight="700" fill="${T.accent}">$</text><text x="46" y="36" font-size="14" fill="${T.texte}">git push origin main</text>
${cases}
<text class="t" x="28" y="${y + 40}" font-size="12" fill="${T.doux}" style="animation-delay:${sec(fin)}">Writing objects: 100% (${total}/${total}), done. Thanks for stopping by.</text>`);
}

// ---------- Écriture ----------
const D = charger();
// Départs échelonnés (s) : on simule le défilement, chaque section démarre après la précédente.
const SECTIONS = [['hero', hero, 0], ['about', about, 1.2], ['stack', stack, 2.4], ['streak', streak, 3.6], ['stats', stats, 5], ['projects', projects, 6.4], ['pied', pied, 7.6]];
for (const [nom, T] of Object.entries(THEMES)) {
  for (const [id, f, decal] of SECTIONS) { DECAL = decal; writeFileSync(join(out, `${id}-${nom}.svg`), f(T, D)); }
}
const { plus, serie, jours } = calculerSeries(D.semaines);
const somme = Object.values(D.langues).reduce((a, b) => a + b, 0);
console.log(JSON.stringify({
  total: D.total, plusLongue: plus, serieActuelle: serie, joursActifs: jours.filter((j) => j.n > 0).length, commits: D.commits, prs: D.prs, repos: D.repos,
  langues: Object.entries(D.langues).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k} ${(v / somme * 100).toFixed(1)}%`), projets: D.projets.map((p) => p.name),
}));
