// Génère les sections « carrés de contribution » : hero, streak, stats, pied de page.
// Chaque SVG existe en deux variantes (sombre / claire), autonome, sans police ni image externe.
// Usage : node scripts/carres.mjs [login=Ushxo] [dossier_sortie=assets]
// Données : `gh api graphql` (en CI, GH_TOKEN=${{ secrets.GITHUB_TOKEN }} suffit).
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [login = 'Ushxo', out = 'assets'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const EXCLUS = new Set((process.env.LANGUES_EXCLUES ?? 'HTML,CSS,PLpgSQL,Shell,PowerShell,Batchfile,GDShader').split(',').map((s) => s.trim()).filter(Boolean));

// ---------- Jetons : un seul accent rouge néon en 5 niveaux ----------
const THEMES = {
  sombre: { bg: '#0d1117', bord: '#30363d', texte: '#e6edf3', doux: '#8b949e', accent: '#ff2a3c', niv: ['#161b22', '#3d0c11', '#7a151e', '#b81d2a', '#ff2a3c'] },
  // Clair : sur blanc, l'intensité monte en foncé (les rouges sombres du mode sombre y inverseraient la lecture).
  clair: { bg: '#ffffff', bord: '#d0d7de', texte: '#1f2328', doux: '#59636e', accent: '#b81d2a', niv: ['#f3e2e4', '#f8b9bf', '#ee7580', '#d93343', '#b81d2a'] },
};
const MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace";
const W = 860;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
let DECAL = 0; // décalage de départ de la section en cours (s)
const sec = (n) => `${(n + DECAL).toFixed(3).replace(/0+$/, '').replace(/\.$/, '')}s`;

// ---------- Données réelles ----------
function gql(query, vars = {}) {
  const args = ['api', 'graphql', '-f', `query=${query}`];
  for (const [k, v] of Object.entries(vars)) args.push('-f', `${k}=${v}`);
  const r = JSON.parse(execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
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

  // Nombre de dépôts du compte (public + privé selon le jeton) et langages des dépôts publics non forkés (octets).
  const repos = gql(`query($l:String!){ user(login:$l){ repositories(ownerAffiliations:OWNER){ totalCount } } }`, { l: U }).user.repositories.totalCount;
  let curseur = null;
  const langues = {};
  for (;;) {
    const d = gql(
      `query($l:String!,$a:String){ user(login:$l){ repositories(ownerAffiliations:OWNER,privacy:PUBLIC,isFork:false,first:100,after:$a){ pageInfo{hasNextPage endCursor}
        nodes{ languages(first:20,orderBy:{field:SIZE,direction:DESC}){ edges{ size node{ name } } } } } } }`,
      curseur ? { l: U, a: curseur } : { l: U },
    ).user.repositories;
    for (const r of d.nodes) {
      for (const e of r.languages.edges) if (!EXCLUS.has(e.node.name)) langues[e.node.name] = (langues[e.node.name] ?? 0) + e.size;
    }
    if (!d.pageInfo.hasNextPage) break;
    curseur = d.pageInfo.endCursor;
  }
  return {
    total, semaines, commits, debut,
    prs: cal.pullRequests.totalCount, repos, langues,
    prives: cal.contributionsCollection.restrictedContributionsCount,
  };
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
${css}
${process.env.APERCU_STATIQUE ? '*{animation:none!important}' : ''}
@media (prefers-reduced-motion:reduce){.p,.t{animation:none}}
</style>
<rect x=".5" y=".5" width="${W - 1}" height="${h - 1}" rx="12" fill="${T.bg}" stroke="${T.bord}"/>
${corps}
</svg>
`;
}

// Titre façon commande : « stats  gh api … ».
const titreCmd = (T, nom, cmd, y = 34) =>
  `<text x="28" y="${y}" font-size="13" font-weight="700" fill="${T.accent}">${esc(nom)}</text><text x="${28 + nom.length * 7.9 + 14}" y="${y}" font-size="13" fill="${T.doux}">${esc(cmd)}</text>`;

// ---------- 1. Hero : SAMI en lettres 5x7 de carrés ----------
const LETTRES = {
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  I: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'],
};
function hero(T) {
  const nom = 'SAMI', s = 15, pas = 18, x0 = 40, y0 = 58, H = 214;
  const colonnes = [];
  [...nom].forEach((ch, li) => {
    for (let i = 0; i < 5; i++) colonnes.push({ ch, i, col: li * 7 + i });
  });
  const L = T.niv;
  let formes = '';
  let k = 0;
  for (const { ch, i, col } of colonnes) {
    for (let j = 0; j < 7; j++) {
      const allume = LETTRES[ch][j][i] === '#';
      const x = x0 + col * pas, y = y0 + j * pas;
      const d = sec(0.15 + col * 0.068 + j * 0.011);
      k++;
      if (allume) {
        const niv = (col + j) % 5 === 0 ? 3 : 4; // léger grain, la forme reste nette
        formes += carre(x, y, s, L[niv], `animation-delay:${d}`, 'p');
      } else {
        // Cases vides : elles « se dissolvent » depuis un niveau plus clair vers le fond.
        const depart = L[1 + ((col * 3 + j * 5) % 3)];
        formes += `<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="3" fill="${L[0]}" style="animation:vide .5s ease-out ${d} both;--d:${depart}"/>`;
      }
    }
  }
  // Colonnes d'espacement entre lettres : cases vides aussi pour garder la grille continue.
  for (let li = 0; li < 3; li++) for (let e = 0; e < 2; e++) for (let j = 0; j < 7; j++) {
    const col = li * 7 + 5 + e;
    formes += `<rect x="${x0 + col * pas}" y="${y0 + j * pas}" width="${s}" height="${s}" rx="3" fill="${L[0]}" style="opacity:.55"/>`;
  }
  const xt = 590;
  const lignes = [
    ['génie logiciel @ ÉTS', T.texte, 1.7],
    ["fondateur d'Auron Studio", T.texte, 1.95],
    ['Montréal', T.doux, 2.2],
  ];
  const texte = lignes.map(([l, col, d], i) =>
    `${carre(xt, y0 + 22 + i * 30 - 9, 9, L[4 - i], `animation-delay:${sec(d)}`, 'p')}<text class="t" x="${xt + 20}" y="${y0 + 22 + i * 30}" font-size="14" fill="${col}" style="animation-delay:${sec(d)}">${esc(l)}</text>`).join('');
  const css = `@keyframes vide{from{fill:var(--d)}}`;
  return svg(T, H, 'Sami Madani : génie logiciel à l’ÉTS, fondateur d’Auron Studio, Montréal',
    `${titreCmd(T, 'whoami', 'echo $USER')}\n${formes}\n${texte}`, css);
}

// ---------- 2. Streak : heatmap 53 x 7 ----------
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
function calculerSeries(semaines) {
  const jours = semaines.flat().filter((j) => j.date <= new Date().toISOString().slice(0, 10));
  let plus = 0, cur = 0;
  for (const j of jours) { cur = j.n > 0 ? cur + 1 : 0; plus = Math.max(plus, cur); }
  let serie = 0, i = jours.length - 1;
  if (i >= 0 && jours[i].n === 0) i--; // la journée en cours n'est pas finie : on compte depuis hier
  for (; i >= 0 && jours[i].n > 0; i--) serie++;
  return { plus, serie };
}
function streak(T, D) {
  const s = 9, pas = 11, x0 = 28, y0 = 76, H = 200;
  const { plus, serie } = calculerSeries(D.semaines);
  let cases = '', mois = '', dernierMois = -1, dernierLabel = -9;
  D.semaines.forEach((sem, w) => {
    const m = new Date(sem[0].date + 'T00:00:00Z').getUTCMonth();
    if (m !== dernierMois && w < D.semaines.length - 2 && w - dernierLabel >= 3 && !(w === 0 && new Date(D.semaines[2][0].date + 'T00:00:00Z').getUTCMonth() !== m)) { dernierLabel = w; mois += `<text x="${x0 + w * pas}" y="${y0 - 10}" font-size="10" fill="${T.doux}">${MOIS[m]}</text>`; }
    dernierMois = m;
    sem.forEach((j, r) => {
      cases += carre(x0 + w * pas, y0 + r * pas, s, T.niv[j.niv], `animation-delay:${sec(0.1 + w * 0.032 + r * 0.004)}`, 'p');
    });
  });
  const xr = x0 + 53 * pas + 36;
  const stats = [
    [D.total.toLocaleString('fr-CA').replace(/ | /g, ' '), 'contributions sur 12 mois'],
    [String(plus), `plus longue série (jours)`],
    [String(serie), 'série actuelle (jours)'],
  ];
  const resume = stats.map(([v, l], i) => `<text class="t" x="${xr}" y="${y0 + 14 + i * 40}" font-size="22" font-weight="700" fill="${T.accent}" style="animation-delay:${sec(1.2 + i * 0.2)}">${esc(v)}</text><text class="t" x="${xr}" y="${y0 + 29 + i * 40}" font-size="11" fill="${T.doux}" style="animation-delay:${sec(1.2 + i * 0.2)}">${esc(l)}</text>`).join('');
  const lx = x0 + 53 * pas - 5 * (s + 4) - 62;
  const legende = `<text x="${lx}" y="${y0 + 7 * pas + 16}" font-size="10" fill="${T.doux}">moins</text>${T.niv.map((c, i) => carre(lx + 38 + i * (s + 4), y0 + 7 * pas + 8, s, c)).join('')}<text x="${lx + 38 + 5 * (s + 4) + 2}" y="${y0 + 7 * pas + 16}" font-size="10" fill="${T.doux}">plus</text>`;
  return svg(T, H, `Activité GitHub sur 12 mois : ${D.total} contributions, plus longue série ${plus} jours, série actuelle ${serie} jours`,
    `${titreCmd(T, 'streak', 'gh api graphql  # contributionCalendar')}\n${mois}\n${cases}\n${legende}\n${resume}`);
}

// ---------- 3. Stats : barres de carrés empilés (échelle log) + waffle des langages ----------
const BARRES_MAX = 8, ECHELLE = 3; // 10^3 = barre pleine
const hauteur = (v) => (v <= 0 ? 0 : Math.max(1, Math.round((Math.log10(1 + v) / ECHELLE) * BARRES_MAX)));
function repartir(parts, total) { // plus forts restes, somme exacte
  const brut = parts.map((p) => (p / parts.reduce((a, b) => a + b, 0)) * total);
  const res = brut.map(Math.floor);
  let reste = total - res.reduce((a, b) => a + b, 0);
  brut.map((b, i) => [b - Math.floor(b), i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (reste-- > 0) res[i]++; });
  return res;
}
function stats(T, D) {
  const s = 12, pas = 15, H = 244, base = 192, ecart = 90;
  const tri = Object.entries(D.langues).sort((a, b) => b[1] - a[1]);
  const avecWaffle = tri.length >= 2; // un seul langage ne fait pas un waffle : on le retire
  const x0 = avecWaffle ? 52 : Math.round((W - (4 * ecart + 2 * pas)) / 2);
  const jours = D.semaines.flat().filter((j) => j.date <= new Date().toISOString().slice(0, 10));
  const joursActifs = jours.filter((j) => j.n > 0).length;
  const { plus } = calculerSeries(D.semaines);
  const donnees = [['commits', D.commits], ['PR', D.prs], ['repos', D.repos], ['jours actifs', joursActifs], ['série max', plus]];
  let barres = '';
  donnees.forEach(([nom, v], i) => {
    const cx = x0 + i * ecart, h = hauteur(v);
    const col = [0, 1].map((k) => cx + k * pas); // barre large de 2 carrés
    if (h === 0) col.forEach((x) => { barres += carre(x, base - s, s, T.niv[0], `animation-delay:${sec(0.1 + i * 0.12)}`, 'p'); });
    for (let r = 0; r < h; r++) {
      const niv = Math.max(1, Math.min(4, 1 + Math.floor((r / Math.max(1, BARRES_MAX - 1)) * 4)));
      col.forEach((x, k) => { barres += carre(x, base - (r + 1) * pas + (pas - s), s, T.niv[niv], `animation-delay:${sec(0.1 + i * 0.12 + r * 0.03 + k * 0.01)}`, 'p'); });
    }
    const top = base - Math.max(h, 1) * pas - 4;
    barres += `<text class="t" x="${cx + pas - 1.5}" y="${top}" font-size="14" font-weight="700" fill="${T.texte}" text-anchor="middle" style="animation-delay:${sec(0.3 + i * 0.12 + h * 0.03)}">${v}</text>`;
    barres += `<text x="${cx + pas - 1.5}" y="${base + 20}" font-size="11" fill="${T.doux}" text-anchor="middle">${nom}</text>`;
  });
  // Waffle 10 x 6 des langages (octets des dépôts publics).
  const garde = tri.slice(0, 4), autres = tri.slice(4).reduce((a, [, v]) => a + v, 0);
  const parts = [...garde.map(([, v]) => v), ...(autres > 0 ? [autres] : [])];
  const noms = [...garde.map(([n]) => n), ...(autres > 0 ? ['autres'] : [])];
  const somme = parts.reduce((a, b) => a + b, 0);
  let waffle = '', legende = '';
  if (avecWaffle && somme > 0) {
    const cases = repartir(parts, 60);
    const niveauDe = (idx) => (noms[idx] === 'autres' ? 1 : 4 - idx);
    const wx = 520, wy = 70, wp = 19, ws = 16;
    let n = 0;
    cases.forEach((nb, idx) => { for (let q = 0; q < nb; q++, n++) {
      const col = n % 10, ligne = Math.floor(n / 10);
      waffle += carre(wx + col * wp, wy + ligne * wp, ws, T.niv[niveauDe(idx)], `animation-delay:${sec(0.1 + n * 0.025)}`, 'p');
    } });
    const lx = wx + 10 * wp + 28;
    legende = noms.map((nm, idx) => {
      const pct = Math.round((parts[idx] / somme) * 100);
      return `${carre(lx, wy + 4 + idx * 24, 10, T.niv[niveauDe(idx)])}<text x="${lx + 18}" y="${wy + 13 + idx * 24}" font-size="12" fill="${T.texte}">${esc(nm)}</text><text x="${lx + 128}" y="${wy + 13 + idx * 24}" font-size="12" fill="${T.doux}" text-anchor="end">${pct} %</text>`;
    }).join('');
  }
  const note = `<text x="28" y="${H - 14}" font-size="10" fill="${T.doux}">échelle logarithmique · API GitHub · commits et PR depuis ${D.debut} · jours actifs et série sur 12 mois</text>`;
  const sousTitre = waffle ? `<text x="520" y="52" font-size="11" fill="${T.doux}">langages · dépôts publics</text>` : '';
  return svg(T, H, `Statistiques GitHub : ${D.commits} commits, ${D.prs} pull requests, ${D.repos} dépôts, ${joursActifs} jours actifs sur 12 mois, plus longue série ${plus} jours`,
    `${titreCmd(T, 'stats', `gh api users/${login}`)}\n${barres}\n${sousTitre}${waffle}${legende}\n${note}`);
}

// ---------- 4. Pied de page : $ git push origin main ----------
function pied(T, D) {
  const H = 128, n = 48, s = 12, pas = 16, x0 = 28, y = 62;
  let cases = '';
  for (let i = 0; i < n; i++) cases += carre(x0 + i * pas, y, s, T.niv[Math.min(4, 1 + Math.floor((i / n) * 4.99))], `animation-delay:${sec(0.5 + i * 0.03)}`, 'p');
  const fin = 0.5 + n * 0.03 + 0.4;
  const total = String(D.total);
  return svg(T, H, 'git push origin main : merci de ta visite',
    `<text x="28" y="36" font-size="14" font-weight="700" fill="${T.accent}">$</text><text x="46" y="36" font-size="14" fill="${T.texte}">git push origin main</text>
${cases}
<text class="t" x="28" y="${y + 40}" font-size="12" fill="${T.doux}" style="animation-delay:${sec(fin)}">Writing objects: 100% (${total}/${total}), done. merci de ta visite</text>`);
}

// ---------- Écriture ----------
const D = charger();
for (const [nom, T] of Object.entries(THEMES)) {
  // Départs échelonnés : hero 0 s, terminal 1,2 s (statiques.mjs), streak 2,6 s, stats 4,2 s, pied 5,6 s.
  DECAL = 0; writeFileSync(join(out, `hero-${nom}.svg`), hero(T));
  DECAL = 2.6; writeFileSync(join(out, `streak-${nom}.svg`), streak(T, D));
  DECAL = 4.2; writeFileSync(join(out, `stats-${nom}.svg`), stats(T, D));
  DECAL = 5.6; writeFileSync(join(out, `pied-${nom}.svg`), pied(T, D));
}
const { plus, serie } = calculerSeries(D.semaines);
console.log(JSON.stringify({ total: D.total, plusLongue: plus, serieActuelle: serie, commits: D.commits, prs: D.prs, repos: D.repos, langues: D.langues, prives: D.prives }));
