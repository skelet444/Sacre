/* Robot des prix, lancé par GitHub toutes les 2 heures. Il relève les jeux payants les plus populaires de Steam,
   demande leurs prix à GG.deals (clé gardée dans les secrets du dépôt), et écrit prix.json, lu par Sacre sans aucune clé.
   Limites de GG.deals : 100 jeux par minute, 1000 par heure. On reste en dessous. */
const fs = require('fs'), KEY = process.env.GGDEALS_KEY || '', GG = process.env.GG_API || 'https://api.gg.deals', OLD = process.env.ANCIEN || 'https://raw.githubusercontent.com/' + process.env.GITHUB_REPOSITORY + '/prix/prix.json';
const MAX = +process.env.MAX || 5000, PAR_TOUR = +process.env.PAR_TOUR || 900, PAUSE = process.env.PAUSE ? +process.env.PAUSE : 35e3, H = 36e5, now = () => Math.floor(Date.now() / H), w = ms => new Promise(r => setTimeout(r, ms));
const get = async u => { try { const r = await fetch(u, { signal: AbortSignal.timeout(30e3) }); let j = null; try { j = await r.json(); } catch (e) {} return { s: r.status, j }; } catch (e) { return { s: 0, j: null }; } };
const num = v => { const n = v == null || v === '' ? NaN : Math.round(parseFloat(v) * 100); return n >= 0 ? n : null; };

async function populaires() { const L = []; let rate = 0;
  for (let s = 0; L.length < MAX && s < MAX * 2 && rate < 4; s += 50) {
    const r = await get(`https://store.steampowered.com/search/results/?query=&infinite=1&cc=FR&l=french&category1=998&ndl=1&ignore_preferences=1&start=${s}&count=50`);
    if (!r.j || typeof r.j.results_html !== 'string') { rate++; s -= 50; await w(15e3); continue; }
    r.j.results_html.split('data-ds-appid="').slice(1).forEach(x => { const a = /^(\d+)"/.exec(x), p = /data-price-final="(\d+)"/.exec(x); if (a && p && +p[1] > 0) L.push(a[1]); }); await w(700); }
  return [...new Set(L)].slice(0, MAX); }

(async () => {
  if (!KEY) { console.error('Il manque le secret GGDEALS_KEY (Settings > Secrets and variables > Actions).'); process.exit(1); }
  const was = await get(OLD); if (was.s !== 200 && was.s !== 404) { console.error('Anciens prix illisibles, je réessaierai au prochain tour.'); process.exit(1); }
  const old = was.j && was.j.j || {}, top = await populaires(); console.log(top.length + ' jeux populaires trouvés');
  const ids = [...new Set([...top, ...(top.length < MAX * .8 ? Object.keys(old) : [])])].slice(0, MAX), out = {}; ids.forEach(a => { if (old[a]) out[a] = old[a]; });
  const rang = new Map(ids.map((a, i) => [a, i])), todo = ids.slice().sort((a, b) => (out[a] ? out[a][5] : 0) - (out[b] ? out[b][5] : 0) || rang.get(a) - rang.get(b)).slice(0, PAR_TOUR); let n = 0, ko = '';
  for (let k = 0; k < todo.length; k += 50) { const lot = todo.slice(k, k + 50); if (k) await w(PAUSE);
    const r = await get(`${GG}/v1/prices/by-steam-app-id/?ids=${lot.join(',')}&key=${encodeURIComponent(KEY)}&region=fr`), j = r.j;
    if (!j || !j.success) { ko = /key/i.test(j && j.data && j.data.message || '') ? 'GG.deals refuse la clé.' : 'GG.deals a répondu ' + r.s + '.'; break; }
    for (const a of lot) { const x = j.data && j.data[a], p = x && x.prices, m = /^https:\/\/gg\.deals\/([\w\-/.]+)$/.exec(x && x.url || ''); out[a] = p && (!p.currency || p.currency === 'EUR') ? [num(p.currentRetail), num(p.currentKeyshops), num(p.historicalRetail), num(p.historicalKeyshops), m ? m[1] : '', now()] : [null, null, null, null, '', now()]; if (p) n++; } }
  console.log(n + ' prix relevés, ' + Object.keys(out).length + ' jeux suivis. ' + ko); if (!n) process.exit(1);
  fs.mkdirSync('sortie', { recursive: true }); fs.writeFileSync('sortie/prix.json', JSON.stringify({ v: 1, at: Date.now(), source: 'https://gg.deals/', j: out }));
  fs.writeFileSync('sortie/README.md', 'Prix fournis par [GG.deals](https://gg.deals/). Fichier écrit automatiquement.\n');
})();