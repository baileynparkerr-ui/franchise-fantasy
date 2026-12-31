const http = require('http'), fs = require('fs'), path = require('path'), zlib = require('zlib'), crypto = require('crypto');
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(path.join(DATA, 'raw'), { recursive: true });
const FILE = path.join(DATA, 'db.json');
const db = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE)) : { leagues: {} };
const save = () => { fs.writeFileSync(FILE + '.tmp', JSON.stringify(db)); fs.renameSync(FILE + '.tmp', FILE); };
const key = () => crypto.randomBytes(12).toString('hex');
const SLOTS = ['QB','RB','RB','WR','WR','TE','FLEX','K'], ROUNDS = 12;
const group = p => ({ HB:'RB', FB:'RB' }[p] || p);
const fits = (slot, pos) => slot === pos || (slot === 'FLEX' && ['RB','WR','TE'].includes(pos));
const n = v => Number(v) || 0;

// PPR scoring. Field names follow the Madden export; verify against a real export.
const SCORE = {
  passing:   s => n(s.passYds)/25 + n(s.passTDs)*4 - n(s.passInts)*2,
  rushing:   s => n(s.rushYds)/10 + n(s.rushTDs)*6 - n(s.rushFum)*2,
  receiving: s => n(s.recCatches) + n(s.recYds)/10 + n(s.recTDs)*6,
  kicking:   s => n(s.fGMade)*3 + n(s.xPMade),
};

function ingest(L, parts, body) {
  if (body.success === false) return 'skipped failed export';
  if (body.leagueTeamInfoList)
    for (const t of body.leagueTeamInfoList) L.nfl[t.teamId] = t.abbrName || t.displayName;
  if (body.rosterInfoList) {
    const i = parts.indexOf('team'), team = i >= 0 ? parts[i+1] : 'fa';
    if (body.rosterInfoList.length) {
      for (const p of Object.values(L.players)) if (p.src === team) p.team = null;
      for (const r of body.rosterInfoList) L.players[r.rosterId] = {
        id: String(r.rosterId), name: `${r.firstName} ${r.lastName}`, pos: group(r.position),
        ovr: n(r.playerBestOvr), team: team === 'fa' ? 'FA' : String(r.teamId), src: team };
    }
  }
  const w = parts.indexOf('week');
  if (w >= 0 && parts[w+1] === 'reg') {
    const week = n(parts[w+2]);
    for (const [cat] of Object.entries(SCORE)) {
      const list = body[`player${cat[0].toUpperCase()+cat.slice(1)}StatInfoList`];
      if (!list || !list.length) continue;
      const season = n(list[0].seasonIndex);
      if (L.season === null) L.season = season;
      if (season !== L.season) continue; // one fantasy season per league
      lock(L, week);
      const W = L.stats[week] ||= {};
      for (const s of list) (W[s.rosterId] ||= {})[cat] = SCORE[cat](s); // re-exports overwrite
    }
  }
  L.updated = new Date().toISOString();
  return 'ok';
}

const roster = (L, t) => L.picks.filter(p => p.team === t).map(p => L.players[p.player]).filter(Boolean);
function starters(L, t) {
  const have = roster(L, t).sort((a,b) => b.ovr - a.ovr), used = new Set(), saved = L.teams[t].lineup;
  return SLOTS.map((slot, i) => {
    let p = saved && have.find(x => x.id === saved[i] && !used.has(x.id) && fits(slot, x.pos));
    p ||= have.find(x => !used.has(x.id) && fits(slot, x.pos) && !(saved||[]).includes(x.id));
    if (p) used.add(p.id);
    return p ? p.id : null;
  });
}
// Lineups freeze when a week's first stats arrive.
function lock(L, week) { if (L.draft === 'done' && !L.locked[week]) L.locked[week] = L.teams.map((_, t) => starters(L, t)); }

function matchups(count, week) { // round robin
  const a = [...Array(count).keys()]; if (a.length % 2) a.push(null);
  const r = (week - 1) % (a.length - 1);
  const rest = a.slice(1), rot = [a[0], ...rest.slice(r), ...rest.slice(0, r)];
  return Array.from({ length: a.length/2 }, (_, i) => [rot[i], rot[a.length-1-i]]).filter(m => !m.includes(null));
}
function results(L) {
  const table = L.teams.map(t => ({ name: t.name, w:0, l:0, t:0, pf:0 }));
  const weeks = Object.keys(L.locked).map(Number).sort((a,b)=>a-b).map(week => {
    const pts = id => Object.values(L.stats[week]?.[id] || {}).reduce((a,b)=>a+b, 0);
    const lines = L.locked[week].map(ids => ids.map(id => id ? { name: L.players[id]?.name, pts: +pts(id).toFixed(2) } : null));
    const total = lines.map(l => +l.reduce((a,x)=>a+(x?.pts||0),0).toFixed(2));
    const games = matchups(L.teams.length, week).map(([a,b]) => {
      table[a].pf += total[a]; table[b].pf += total[b];
      if (total[a] === total[b]) { table[a].t++; table[b].t++; }
      else { const [x,y] = total[a] > total[b] ? [a,b] : [b,a]; table[x].w++; table[y].l++; }
      return { a, b, as: total[a], bs: total[b] };
    });
    return { week, games, lines };
  });
  return { weeks, standings: table.map(t => ({ ...t, pf: +t.pf.toFixed(2) })).sort((a,b) => b.w-a.w || b.pf-a.pf) };
}
const turn = L => { const k = L.picks.length, c = L.teams.length, r = Math.floor(k/c); return r % 2 ? c-1-k%c : k%c; };

function api(action, b) {
  if (action === 'create') {
    const code = crypto.randomBytes(4).toString('hex'), k = key();
    db.leagues[code] = { token: key(), teams: [{ name: String(b.team||'Team 1').slice(0,30), key: k }], players: {}, nfl: {}, stats: {}, locked: {}, picks: [], draft: 'waiting', season: null };
    return { code, key: k };
  }
  const L = Object.hasOwn(db.leagues, b.code) ? db.leagues[b.code] : null;
  if (!L) throw 'League not found';
  if (action === 'join') {
    if (L.draft !== 'waiting') throw 'Draft already started';
    if (L.teams.length >= 12) throw 'League is full';
    const k = key(); L.teams.push({ name: String(b.team||`Team ${L.teams.length+1}`).slice(0,30), key: k });
    return { code: b.code, key: k };
  }
  const me = L.teams.findIndex(t => t.key === b.key);
  if (me < 0) throw 'Not a member';
  if (action === 'start') {
    if (me !== 0) throw 'Only the commissioner can start';
    if (L.draft !== 'waiting') throw 'Already started';
    if (L.teams.length < 2) throw 'Need at least 2 teams';
    const pool = Object.values(L.players).filter(p => ['QB','RB','WR','TE','K'].includes(p.pos));
    if (pool.length < L.teams.length * ROUNDS) throw 'Not enough players yet. Export rosters first.';
    L.draft = 'live';
  }
  if (action === 'pick') {
    if (L.draft !== 'live') throw 'Draft is not live';
    if (turn(L) !== me) throw 'Not your turn';
    const p = L.players[b.player];
    if (!p || !['QB','RB','WR','TE','K'].includes(p.pos) || L.picks.some(x => x.player === p.id)) throw 'Player unavailable';
    L.picks.push({ team: me, player: p.id });
    if (L.picks.length === L.teams.length * ROUNDS) L.draft = 'done';
  }
  if (action === 'lineup') {
    const mine = roster(L, me), ids = b.lineup;
    if (!Array.isArray(ids) || ids.length !== SLOTS.length) throw 'Bad lineup';
    const set = ids.filter(Boolean);
    if (new Set(set).size !== set.length) throw 'A player is in two slots';
    if (!ids.every((id,i) => !id || mine.some(p => p.id === id && fits(SLOTS[i], p.pos)))) throw 'Player does not fit that slot';
    L.teams[me].lineup = ids;
  }
  const taken = new Set(L.picks.map(p => p.player));
  return {
    me, draft: L.draft, turn: L.draft === 'live' ? turn(L) : null, updated: L.updated || null,
    teams: L.teams.map(t => t.name), slots: SLOTS, nfl: L.nfl,
    exportPath: me === 0 ? `/export/${b.code}/${L.token}` : null,
    roster: roster(L, me), lineup: L.draft === 'done' ? starters(L, me) : [],
    available: L.draft === 'done' ? [] : Object.values(L.players).filter(p => !taken.has(p.id) && ['QB','RB','WR','TE','K'].includes(p.pos)).sort((a,b)=>b.ovr-a.ovr),
    ...results(L),
  };
}

function read(req, max) {
  return new Promise((ok, no) => {
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if (size > max) { no('Too large'); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      try {
        let buf = Buffer.concat(chunks);
        const enc = req.headers['content-encoding'];
        if (enc === 'gzip') buf = zlib.gunzipSync(buf, { maxOutputLength: max });
        if (enc === 'deflate') buf = zlib.inflateSync(buf, { maxOutputLength: max });
        ok(JSON.parse(buf.toString() || '{}'));
      } catch { no('Bad data'); }
    });
  });
}
const send = (res, code, body, type='application/json') => { res.writeHead(code, { 'Content-Type': type }); res.end(type === 'application/json' ? JSON.stringify(body) : body); };

const server = http.createServer(async (req, res) => {
  try {
    const parts = req.url.split('?')[0].split('/').filter(Boolean);
    if (req.method === 'GET' && !parts.length) return send(res, 200, fs.readFileSync(path.join(__dirname,'public/index.html')), 'text/html; charset=utf-8');
    if (req.method !== 'POST') return send(res, 404, { error: 'Not found' });
    if (parts[0] === 'export') {
      const L = Object.hasOwn(db.leagues, parts[1]) ? db.leagues[parts[1]] : null;
      if (!L || L.token !== parts[2]) return send(res, 404, { error: 'Bad export link' });
      const body = await read(req, 20e6), rest = parts.slice(3);
      const name = rest.join('_').replace(/[^\w-]/g, '').slice(0, 100);
      fs.writeFileSync(path.join(DATA, 'raw', `${parts[1]}_${name}.json`), JSON.stringify(body));
      const out = ingest(L, rest, body); save();
      return send(res, 200, { result: out });
    }
    if (parts[0] === 'api') { const out = api(parts[1], await read(req, 1e5)); save(); return send(res, 200, out); }
    send(res, 404, { error: 'Not found' });
  } catch (e) {
    if (typeof e !== 'string') console.error(e);
    send(res, 400, { error: typeof e === 'string' ? e : 'Something went wrong' });
  }
});
if (require.main === module) server.listen(process.env.PORT || 3000, () => console.log('Running on port ' + (process.env.PORT || 3000)));
module.exports = server;
