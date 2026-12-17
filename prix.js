/* Robot des prix, lancé par GitHub toutes les heures. Il relève les jeux payants les plus populaires de Steam,
   demande leurs prix à GG.deals (clé gardée dans les secrets du dépôt), et écrit prix.json, lu par Sacre sans aucune clé.
   Limites de GG.deals : 100 jeux par minute, 1000 par heure. On reste en dessous : un jeu est revu environ une fois par jour. */
const fs = require('fs'), KEY = (process.env.GGDEALS_KEY || '').trim(), GG = process.env.GG_API || 'https://api.gg.deals', OLD = process.env.ANCIEN || 'https://raw.githubusercontent.com/' + process.env.GITHUB_REPOSITORY + '/prix/prix.json';
const MAX = +process.env.MAX || 20000, PAR_TOUR = +process.env.PAR_TOUR || 850, PAUSE = process.env.PAUSE ? +process.env.PAUSE : 35e3, H = 36e5, now = () => Math.floor(Date.now() / H), w = ms => new Promise(r => setTimeout(r, ms));
const get = async u => { try { const r = await fetch(u, { signal: AbortSignal.timeout(30e3) }); let j = null; try { j = await r.json(); } catch (e) {} return { s: r.status, j }; } catch (e) { return { s: 0, j: null }; } };
const num = v => { const n = v == null || v === '' ? NaN : Math.round(parseFloat(v) * 100); return n >= 0 ? n : null; };

const stop = m => { console.log('::error::' + m); process.exit(1); };

/* liste des jeux payants déjà sortis, par lots de 1000 : d'abord les meilleures ventes, puis les plus joués */
async function populaires(max) { const L = new Set(), q = { released_only: true, type_filters: { include_games: true }, price_filters: { exclude_free_items: true } };
  for (const [sort, fin] of [[10, 6000], [11, max * 1.5]]) for (let s = 0; s < fin && L.size < max; s += 1000) { let r;
    for (let k = 0; k < 3; k++) { r = await get('https://api.steampowered.com/IStoreQueryService/Query/v1/?input_json=' + encodeURIComponent(JSON.stringify({ query: { start: s, count: 1000, sort, filters: q }, context: { language: 'french', country_code: 'FR' } }))); if (r.j && r.j.response) break; await w(5000); }
    const ids = r.j && r.j.response && r.j.response.ids || []; if (!ids.length) break; ids.forEach(x => L.add(String(x.appid))); await w(300); }
  return [...L].filter(a => /^\d+$/.test(a)).slice(0, max); }

(async () => { const vite = process.argv[2] === 'vite', local = 'sortie/prix.json'; /* « vite » : au tout premier lancement, les 100 jeux les plus populaires, sans attendre */
  if (!KEY) stop('Il manque le secret GGDEALS_KEY (Settings > Secrets and variables > Actions).');
  let old = {}; const deja = !vite && fs.existsSync(local);
  if (deja) old = JSON.parse(fs.readFileSync(local, 'utf8')).j; else { const was = await get(OLD); if (was.s !== 200 && was.s !== 404) stop('Anciens prix illisibles (' + was.s + '), je réessaierai au prochain tour.'); old = was.j && was.j.j || {}; }
  if (vite && Object.keys(old).length) return console.log('Des prix sont déjà en ligne, pas besoin du départ rapide.'), process.exit(3);
  const top = await populaires(vite ? 1000 : MAX); console.log(top.length + ' jeux trouvés'); if (!top.length && !Object.keys(old).length) stop('Steam ne donne pas sa liste de jeux.');
  const ids = top.length >= MAX * .8 || vite ? top : [...new Set([...top, ...Object.keys(old)])].slice(0, MAX), out = {}; ids.forEach(a => { if (old[a]) out[a] = old[a]; });
  const rang = new Map(ids.map((a, i) => [a, i])), age = a => out[a] ? out[a][5] : 0, todo = ids.slice().sort((a, b) => age(a) - age(b) || rang.get(a) - rang.get(b)).slice(0, vite ? 100 : PAR_TOUR); let n = 0, ko = '';
  for (let k = 0; k < todo.length; k += 50) { const lot = todo.slice(k, k + 50); if (k ? !vite : deja) await w(k ? PAUSE : PAUSE * 2);
    const r = await get(`${GG}/v1/prices/by-steam-app-id/?ids=${lot.join(',')}&key=${encodeURIComponent(KEY)}&region=fr`), j = r.j, dit = String(j && j.data && j.data.message || '').split(KEY).join('***').replace(/\s+/g, ' ').slice(0, 120);
    if (!j || !j.success) { ko = /key/i.test(dit) ? `GG.deals refuse la clé (${dit}). Refais le secret GGDEALS_KEY.` : `GG.deals a répondu ${r.s || 'rien'}${dit ? ' : ' + dit : j ? '' : ', sans donnée lisible'}.`; break; }
    for (const a of lot) { const x = j.data && j.data[a], p = x && x.prices, m = /^https:\/\/gg\.deals\/([\w\-/.]+)$/.exec(x && x.url || ''); out[a] = p && (!p.currency || p.currency === 'EUR') ? [num(p.currentRetail), num(p.currentKeyshops), num(p.historicalRetail), num(p.historicalKeyshops), m ? m[1] : '', now()] : [null, null, null, null, '', now()]; if (p) n++; } }
  if (!n) stop(ko || 'GG.deals n\'a donné aucun prix.'); console.log(`::notice::${n} prix relevés, ${Object.keys(out).length} jeux suivis. ${ko}`);
  fs.mkdirSync('sortie', { recursive: true }); fs.writeFileSync(local, JSON.stringify({ v: 1, at: Date.now(), source: 'https://gg.deals/', j: out }));
  fs.writeFileSync('sortie/README.md', 'Prix fournis par [GG.deals](https://gg.deals/). Fichier écrit automatiquement.\n');
})();