// Faceamento multipasse (O001 da OS 10-713): profundidades, último passe ajustado, paradas a cada N passes,
// conferência passe a passe contra o original e bloqueios. Usa o original imutável (data/cnc/originals).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..');
const F=require(path.join(root,'app/simulador/facing_multipass.js'));
const C=require(path.join(root,'app/simulador/fanuc_interpreter.js'));
const load=n=>fs.readFileSync(path.join(root,'data/cnc/originals',n),'latin1');
const O001=load('O001.TAP');const opt={program:'O001.TAP',sha:'0'.repeat(64),context:{os:'OS 10-713',part:'FP 16F H8 12V',machine:'MINI PORTAL'}};
const CUT=k=>k===1||k===2||k===4;

// Compatibilidade: só faceamento de um nível.
const a=F.analyze(O001);assert.ok(a.ok);assert.equal(a.tool,1);assert.equal(a.zPlane,0);assert.equal(a.clearance,2);assert.equal(a.park,'G53X0.Y900.');
for(const n of ['O003.TAP','O005.TAP','O002.TAP'])assert.equal(F.analyze(load(n)).ok,false,n+' não é faceamento de um nível');

// Profundidades: exemplo do pedido (0 → -2,25, 0,5 mm, sem passe em Z0) e último passe ajustado.
assert.deepEqual(F.depths({zStart:0,zEnd:-2.25,step:0.5}).list,[-0.5,-1,-1.5,-2,-2.25]);
assert.deepEqual(F.depths({zStart:0,zEnd:-1,step:0.2,firstAtStart:true}).list,[0,-0.2,-0.4,-0.6,-0.8,-1]);
assert.deepEqual(F.depths({zStart:0,zEnd:-2,step:1}).list,[-1,-2],'divisão exata: sem passe extra');
assert.equal(F.depths({zStart:0,zEnd:-2.25,step:1}).last,0.25,'último passe menor que a redução');
assert.equal(F.depths({zStart:0,zEnd:1,step:0.5}).ok,false);assert.equal(F.depths({zStart:0,zEnd:-1,step:0}).ok,false);
// Paradas a cada N, nunca depois do último passe.
assert.deepEqual(F.stopsFor(5,2),[2,4]);assert.deepEqual(F.stopsFor(4,2),[2]);assert.deepEqual(F.stopsFor(3,1),[1,2]);assert.deepEqual(F.stopsFor(5,0),[]);assert.deepEqual(F.stopsFor(6,3),[3]);

const cutsOf=t=>{const r=C.interpret(t);const out=[];for(let i=1;i<r.points.x.length;i++)if(CUT(r.points.kind[i]))out.push([r.points.x[i],r.points.y[i],r.points.z[i]]);return {r,out}};
const orig=cutsOf(O001).out;
for(const [cfg,zs,stops] of [
  [{zStart:0,zEnd:-2.25,step:0.5,firstAtStart:false,stopEvery:2},[-0.5,-1,-1.5,-2,-2.25],[2,4]],
  [{zStart:0,zEnd:-1,step:0.2,firstAtStart:true,stopEvery:0},[0,-0.2,-0.4,-0.6,-0.8,-1],[]],
  [{zStart:0,zEnd:-2.25,step:1,firstAtStart:false,stopEvery:1},[-1,-2,-2.25],[1,2]],
  [{zStart:0,zEnd:-1.5,step:0.5,firstAtStart:false,stopEvery:3},[-0.5,-1,-1.5],[]]]){
 const g=F.generate(O001,cfg,opt);
 assert.ok(g.exportable,JSON.stringify(cfg)+' '+g.blocked.join(' | '));assert.ok(g.test);
 assert.deepEqual(g.passes.map(p=>p.z),zs);assert.deepEqual(g.stops,stops);
 assert.deepEqual(g.checks.map(c=>c.id),['passes','coords','modal','moves','stops','end']);assert.ok(g.checks.every(c=>c.ok));
 // Cada passe = cortes do original com Z deslocado; nada mais muda em XY.
 const {r,out}=cutsOf(g.text);assert.equal(out.length,orig.length*zs.length);
 zs.forEach((z,k)=>{for(let i=0;i<orig.length;i++){const q=out[k*orig.length+i],o=orig[i];assert.equal(q[0],o[0]);assert.equal(q[1],o[1]);assert.ok(Math.abs(q[2]-z)<1e-9)}});
 assert.ok(Math.min(...out.map(c=>c[2]))>=cfg.zEnd-1e-9,'nunca passa do Z final');
 // M00: só nas paradas pedidas, depois de M9/M5 e da posição final do programa; nenhuma depois do último passe.
 const L=g.text.split(/\r\n/);const m0=L.map((l,i)=>/^M00/.test(l)?i:-1).filter(i=>i>=0);assert.equal(m0.length,stops.length);
 for(const i of m0){assert.match(L.slice(i-6,i).join(' '),/M9[\s\S]*M05[\s\S]*G53G0Z150H0[\s\S]*G53X0\.Y900\./);const s=r.modalAt[i];const k=r.modalKeys;assert.equal(s[k.indexOf('spindle')],5);assert.equal(s[k.indexOf('coolant')],9)}
 const lastPass=L.findIndex(l=>l.startsWith('(PASSE '+zs.length+' DE'));assert.ok(!L.slice(lastPass).some(l=>/^M00/.test(l)),'sem parada depois do último passe');
 // Identificação, original preservado, aproximação na folga do original acima do passe anterior.
 for(const tag of ['(FACEAMENTO MULTIPASSE - PROGRAMA DE TESTE','(ORIGEM O001.TAP','(MAQUINA MINI PORTAL)','(SIMULACAO NAO CERTIFICA AUSENCIA DE COLISAO)'])assert.ok(g.text.includes(tag),tag);
 assert.match(L[L.length-2],/M30/);
 const appr=L.filter(l=>/^N17G0Z/.test(l)).map(l=>Number(l.slice(6)));const surf=[cfg.firstAtStart?cfg.zStart:Math.max(cfg.zStart,0),...zs].slice(0,zs.length);
 assert.deepEqual(appr,surf.map(z=>Math.round((z+2)*1e4)/1e4));
 assert.ok(Math.abs(g.time.feedMin-a.feedTimeMin*zs.length)<0.05,'tempo recalculado ≈ corte × passes (mergulho maior conta)');
}
// M32 (função da máquina) só como cópia do original: pendência explícita, não bloqueio.
const g1=F.generate(O001,{zStart:0,zEnd:-1,step:0.5},opt);assert.match(g1.pending.join(' '),/M32/);
assert.equal(g1.fileName,'O001_MULTIPASSE_2P_Z-1.TAP');assert.equal(F.generate(O001,{zStart:0,zEnd:-2.25,step:0.5,stopEvery:2},opt).fileName,'O001_MULTIPASSE_5P_Z-2_25_M00C2.TAP');
// Bloqueios: sem posição final do programa não há parada; configuração inválida não gera.
const noPark=O001.replace(/\r?\nG53X0\.Y900\./,'');
assert.equal(F.generate(noPark,{zStart:0,zEnd:-1,step:0.5,stopEvery:1},opt).exportable,false,'parada sem posição segura do programa');
assert.equal(F.generate(noPark,{zStart:0,zEnd:-1,step:0.5,stopEvery:0},opt).exportable,true,'sem parada continua possível');
assert.equal(F.generate(O001,{zStart:0,zEnd:-1,step:-1},opt).candidate,false);
assert.equal(F.generate(O001,{zStart:60,zEnd:59,step:0.5},opt).candidate,false,'aproximação acima do G43 do programa');
assert.equal(F.generate(O001.replace('N18G1Z0F1000','N18G91G1Z0F1000'),{zStart:0,zEnd:-1,step:0.5},opt).candidate,false,'modo incremental');
console.log('Faceamento multipasse O001: profundidades, último passe, paradas a cada N, conferência passe a passe e bloqueios: OK');
