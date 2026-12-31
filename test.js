process.env.DATA_DIR = require('fs').mkdtempSync(require('os').tmpdir() + '/ff-');
const assert = require('assert'), zlib = require('zlib'), server = require('./server');
server.listen(0, async () => {
  const base = `http://localhost:${server.address().port}`;
  const post = async (u, b, gz) => (await fetch(base+u, { method:'POST', body: gz ? zlib.gzipSync(JSON.stringify(b)) : JSON.stringify(b), headers: gz ? {'content-encoding':'gzip'} : {} })).json();
  try {
    const a = await post('/api/create', { team:'A' }), b = await post('/api/join', { code:a.code, team:'B' });
    const ex = (await post('/api/state', a)).exportPath;
    const pos = ['QB','HB','HB','HB','WR','WR','WR','WR','TE','TE','K','K'];
    const list = [...pos, ...pos].map((p,i) => ({ rosterId:i+1, firstName:'P', lastName:String(i+1), position:p, playerBestOvr:99-i, teamId:1 }));
    await post(ex+'/ps5/1/team/1/roster', { success:true, rosterInfoList:list }, true);
    assert((await post('/api/start', b)).error);
    let s = await post('/api/start', a);
    while (s.draft === 'live') {
      const who = s.turn === 0 ? a : b, v = await post('/api/state', who);
      const have = v.roster.map(p=>p.pos), need = ['QB','RB','RB','WR','WR','TE','K'].find((p,i,arr) => have.filter(x=>x===p).length < arr.filter(x=>x===p).length);
      s = await post('/api/pick', { ...who, player: (v.available.find(p=>p.pos===need) || v.available[0]).id });
    }
    const mine = (await post('/api/state', a)).lineup[0];
    const stat = { success:true, playerPassingStatInfoList:[{ rosterId:Number(mine), seasonIndex:0, passYds:250, passTDs:2, passInts:1 }] };
    await post(ex+'/ps5/1/week/reg/1/passing', stat);
    await post(ex+'/ps5/1/week/reg/1/passing', stat); // repeat must not double
    s = await post('/api/state', a);
    assert.equal(s.weeks[0].games[0].as, 16);
    assert.equal(s.standings[0].name, 'A'); assert.equal(s.standings[0].w, 1);
    assert((await post(ex.slice(0,-2)+'zz/ps5/1/week/reg/1/passing', stat)).error);
    console.log('ALL TESTS PASSED');
  } catch (e) { console.error(e); process.exitCode = 1; }
  server.close();
});
