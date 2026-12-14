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
 for(const tag of ['(FACEAMENTO MULTIPASSE - PROGRAMA DE TESTE','(ORIGEM O001.TAP','(PROCESSO NA MINI PORTAL)','(SIMULACAO NAO CERTIFICA AUSENCIA DE COLISAO)'])assert.ok(g.text.includes(tag),tag);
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

// ---------- Último passe de acabamento (14/12/2026) ----------
const fin={on:true,stockMm:0.2,stop:true,feedPct:60,rpm:900};
let d=F.depths({zStart:0,zEnd:-2.05,step:0.5,finish:fin});
assert.deepEqual(d.list,[-0.5,-1,-1.5,-1.85,-2.05],'desbaste até Z final + 0,20 e acabamento no Z final');assert.equal(d.finishIndex,4);assert.equal(d.roughZ,-1.85);
assert.deepEqual(F.depths({zStart:0,zEnd:-1.2,step:0.5,finish:fin}).list,[-0.5,-1,-1.2],'desbaste já cai no Z de acabamento');
assert.deepEqual(F.depths({zStart:0,zEnd:-0.2,step:0.5,finish:fin}).list,[-0.2],'só o acabamento quando o sobremetal é a remoção toda');
assert.equal(F.depths({zStart:0,zEnd:-0.1,step:0.5,finish:fin}).ok,false,'sobremetal maior que a remoção');
assert.equal(F.depths({zStart:0,zEnd:-1,step:0.5,finish:{...fin,stockMm:0}}).ok,false);
// Paradas: antes do acabamento e a cada N, sem M00 duplicada quando coincidem.
assert.deepEqual(F.stopsFor(5,2,true),[2,4]);assert.deepEqual(F.stopsFor(5,3,true),[3,4]);assert.deepEqual(F.stopsFor(5,0,true),[4]);assert.deepEqual(F.stopsFor(1,0,true),[]);
for(const [cfg,label] of [[{zStart:0,zEnd:-2.05,step:0.5,stopEvery:2,finish:{...fin,rpm:1100}},'S1100 e parada coincidente'],[{zStart:0,zEnd:-2.05,step:0.2,stopEvery:3,finish:{...fin,feedPct:50}},'50% e a cada 3'],[{zStart:0,zEnd:-1,step:1,stopEvery:0,finish:{...fin,stop:false}},'sem parada de acabamento']]){
 const g=F.generate(O001,cfg,opt);assert.ok(g.exportable,label+': '+g.blocked.join(' | '));
 const n=g.passes.length,L=g.text.split('\r\n');assert.ok(g.passes[n-1].finish&&g.passes.slice(0,-1).every(p=>!p.finish));
 const m0=L.filter(l=>/^M00/.test(l)).length;assert.equal(m0,g.stops.length,label+': uma M00 por parada');assert.equal(new Set(g.stops).size,g.stops.length);
 if(cfg.finish.stop)assert.ok(g.stops.includes(n-1),label+': parada antes do acabamento');else assert.ok(!g.stops.includes(n-1)||cfg.stopEvery&&(n-1)%cfg.stopEvery===0);
 if(cfg.finish.stop)assert.ok(L.some(l=>/^M00\(VIRAR INSERTOS PARA O ACABAMENTO/.test(l)));
 // Só os cortes do acabamento mudam de avanço; mergulho e o resto com o original; S só no passe de acabamento.
 const r=C.interpret(g.text);const p=r.points;const fLine=L.findIndex(l=>/^\(PASSE \d+ DE \d+ .*ACABAMENTO/.test(l));
 const ff=Math.round(1000*cfg.finish.feedPct/100*1e4)/1e4;let finCuts=0,roughCuts=0;
 for(let i=1;i<p.x.length;i++){if(!CUT(p.kind[i]))continue;const fin_=p.block[i]>fLine;const plunge=/^N18/.test(L[p.block[i]]);
  if(fin_&&!plunge){finCuts++;assert.equal(p.feed[i],ff);assert.equal(p.rpm[i],cfg.finish.rpm)}else{roughCuts++;assert.equal(p.feed[i],1000);if(!fin_)assert.equal(p.rpm[i],900)}}
 assert.ok(finCuts>0&&roughCuts>0);assert.ok(g.checks.find(c=>c.id==='finish').ok);
 assert.equal(L.filter(l=>/^N11S/.test(l)).slice(-1)[0],'N11S'+cfg.finish.rpm+'M3');assert.ok(L.filter(l=>/^N11S/.test(l)).slice(0,-1).every(l=>l==='N11S900M3'));
 assert.match(g.fileName,/_ACAB\.TAP$/);assert.match(g.text,/\(ULTIMO PASSE DE ACABAMENTO Z-/);
}
// Valores inválidos do acabamento bloqueiam.
assert.equal(F.generate(O001,{zStart:0,zEnd:-1,step:0.5,finish:{...fin,feedPct:0}},opt).exportable,false);
assert.equal(F.generate(O001,{zStart:0,zEnd:-1,step:0.5,finish:{...fin,feedPct:120}},opt).exportable,false);
assert.equal(F.generate(O001,{zStart:0,zEnd:-1,step:0.5,finish:{...fin,rpm:null}},opt).exportable,false);
// ---------- Parada na posição de troca da máquina de destino ----------
const P2={id:'portal-2',name:'PORTAL 2',cfg:{retractZ:150,changeX:null,changeY:-1497.876,changeZ:-406.281,confirmedBy:'teste'},status:{ready:true}};
let gm=F.generate(O001,{zStart:0,zEnd:-2.05,step:0.5,stopEvery:0,finish:fin},{...opt,machine:P2});assert.ok(gm.exportable,gm.blocked.join(' | '));
let Lm=gm.text.split('\r\n');let i0=Lm.findIndex(l=>/^M00/.test(l));
assert.deepEqual(Lm.slice(i0-2,i0),['G53G0Y-1497.876','G53G0Z-406.281']);assert.ok(Lm.slice(i0-6,i0-2).includes('N39G53G0Z150H0'),'sobe ao Z de máquina do programa antes');
assert.equal(Lm[i0+2],'N10G53G0Z150H0','volta pelo G53 Z do programa');assert.equal(gm.stopPosition.kind,'maquina');
// Máquina sem posição conferida: posição final do próprio programa; nunca a de outra máquina.
gm=F.generate(O001,{zStart:0,zEnd:-2.05,step:0.5,finish:fin},{...opt,machine:{...P2,status:{ready:false}}});assert.ok(gm.exportable);assert.ok(!/1497/.test(gm.text));assert.equal(gm.stopPosition.kind,'programa');
// Portal 1 (cadastro real, 14/12/2026): X/Y juntos e Z sozinho na troca; paradas a cada 2 e antes do acabamento;
// conferência da ida e volta; retração Z de peça não exigida no faceamento.
{const T=require('../../app/simulador/tool_change_stop.js');const machines=JSON.parse(fs.readFileSync(path.join(__dirname,'../../data/machines.json'),'utf8')).machines;
 const P1=T.resolve(machines,'portal-1',null);assert.equal(P1.status.ready,false);assert.equal(P1.status.stopReady,true);
 const g1=F.generate(O001,{zStart:-1,zEnd:-2,step:0.25,stopEvery:2,finish:fin},{...opt,machine:P1});assert.ok(g1.exportable,g1.blocked.join(' | '));
 assert.deepEqual(g1.stops,[2,4]);const L1=g1.text.split('\r\n');const ms=L1.map((l,i)=>/^M00/.test(l)?i:-1).filter(i=>i>=0);assert.equal(ms.length,2);
 for(const i of ms){assert.deepEqual(L1.slice(i-2,i),['G53G0X-74.277Y-1696.939','G53G0Z-457.692']);assert.equal(L1[i+2],'N10G53G0Z150H0')}
 assert.ok(g1.checks.find(c=>c.id==='route').ok);assert.equal(g1.stopPosition.machine,'PORTAL 1');assert.ok(!/1497|406\.281/.test(g1.text),'nada da Portal 2');
}
console.log('Faceamento multipasse O001: profundidades, último passe, paradas a cada N, conferência passe a passe, acabamento (sobremetal, S, F só no corte, M00 sem duplicar), parada na posição da máquina de destino e bloqueios: OK');
