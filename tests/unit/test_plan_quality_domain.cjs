// Paradas planejadas (CNCPlan) e qualidade (QualityDomain): regras puras da apresentação de 11/12/2026.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const P=require('../../app/simulador/plan_domain.js');
const Q=require('../../app/quality/quality_domain.js');
const C=require('../../app/simulador/fanuc_interpreter.js');
const R=require('../../app/simulador/cavity_resume.js');
const {sinteticoRetomada}=require('../fixtures/simulador/sintetico_retomada.cjs');
const root=path.join(__dirname,'../..');

// 1. Paradas: a cada N, nunca depois da última; normalizar, alternar e replanejar.
assert.deepEqual(P.everyN(12,4).map(s=>s.after),[4,8],'1–4, 5–8, 9–12 termina');
assert.deepEqual(P.everyN(12,5).map(s=>s.after),[5,10]);
assert.deepEqual(P.everyN(12,0),[]);
assert.deepEqual(P.normalize([{after:8},{after:4,action:'trocar'},{after:4},{after:12},{after:0}],12).map(s=>[s.after,s.action]),[[4,'virar'],[8,'virar']],'sem repetida, sem depois da última');
assert.deepEqual(P.toggle([{after:4}],12,6).map(s=>s.after),[4,6]);
assert.deepEqual(P.toggle([{after:4},{after:6}],12,4).map(s=>s.after),[6]);
assert.deepEqual(P.replanFrom(P.everyN(12,4),12,3,3).map(s=>s.after),[3,6,9],'desgaste antes: refaz o restante');
const seg=P.segments(12,P.everyN(12,4),Array(12).fill(2));
assert.deepEqual(seg.map(s=>[s.from,s.to,s.cutMin,s.untilMin]),[[1,4,8,8],[5,8,8,16],[9,12,8,24]]);
assert.equal(seg[2].stop,null,'última etapa termina o programa');
const ip=P.insertPlan([{after:4,action:'virar'},{after:8,action:'trocar'}],12,3);
assert.deepEqual([ip.flips,ip.swaps,ip.insertsReplaced,ip.setsUsed,ip.maxCavitiesPerSet],[1,1,3,3,4]);
assert.equal(P.insertPlan([],12,null).insertsReplaced,null,'sem quantidade de insertos: não presume');

// 2. M0/M1 no texto: só M0/M00/M1/M01; M3, M30, M06, M10 não são parada.
const lines=['%','O1','(TROCAR INSERTO)','N10 M0','N20 G0 X0 M01','N30 M30','N40 T1 M06','N50 M10','N60 M03 S1000','/N70 M00','(M0 SO COMENTARIO)'];
const f=P.findStops(lines);
assert.deepEqual(f.map(s=>[s.line,s.code]),[[3,'M0'],[4,'M1'],[9,'M0']]);
assert.equal(f[0].reason,'TROCAR INSERTO','motivo = comentário da linha anterior');
assert.deepEqual(P.findStops(lines,{blockSkip:true}).map(s=>s.line),[3,4],'bloco com / ignorado quando o salto de bloco está ligado');

// 3. M0 inserido só depois do fim da cavidade; nenhuma linha original muda e nenhum movimento é criado.
const text=sinteticoRetomada();const res=C.interpret(text);const det=R.detect(res);
const out=P.insertStops(res.lines,det.cavities,P.everyN(det.cavities.length,4),{sep:'\n',tool:3,header:'Demonstracao'});
assert.equal(out.inserted.length,2);
const L=out.text.split('\n');const orig=L.filter(l=>!/DEMONSTRACAO\)$/.test(l)&&l!=='M0'&&l!=='(DEMONSTRACAO)');
assert.deepEqual(orig,res.lines,'linhas originais intactas e na mesma ordem');
for(const s of out.inserted){assert.equal(L[s.line],'M0');assert.equal(L[s.line-2],res.lines[det.cavities[s.after-1].lines.end],'M0 logo após o fim da cavidade '+s.after)}
const r2=C.interpret(out.text);
const cuts=p=>{const a=[];for(let i=1;i<p.x.length;i++)a.push(p.x[i],p.y[i],p.z[i]);return a};
assert.deepEqual(cuts(r2.points),cuts(res.points),'mesmo percurso: o M0 não move a máquina');
assert.equal(P.findStops(L).filter(s=>s.code==='M0').length>=2,true);
const pilot=P.insertStops(res.lines,det.cavities,[{after:12,action:'piloto'}],{allowLast:true});
assert.equal(pilot.inserted.length,1,'piloto: M0 também depois da última cavidade quando pedido');

// 3b. Uma demonstração M0 nunca vira TAP exportável pela geração de uma retomada.
const demoRes=C.interpret(out.text),demoDet=R.detect(demoRes);
for(const ids of [[1,2,3,4,5,6,7,8,9,10,11,12],[8]]){
 const g=R.generate(demoRes,demoDet,ids,{name:'PLANO_DEMO.TAP'});
 assert.equal(g.candidate,true,'demonstração continua disponível para análise virtual');
 assert.equal(g.exportable,false,'retomada de demonstração permanece bloqueada');
 assert.match(g.blocked.join(' '),/demonstração.*produção/i,'motivo de bloqueio explícito');
}
// Selecionar uma cavidade sem o comentário M0 não apaga a proveniência demonstrativa.
const bodyDemo=C.interpret(P.insertStops(res.lines,det.cavities,P.everyN(12,4)).text);
const firstDemo=R.generate(bodyDemo,R.detect(bodyDemo),[12],{name:'DEMO.TAP'});
const secondSource=C.interpret(firstDemo.text);
assert.equal(R.generate(secondSource,R.detect(secondSource),[1],{name:'DERIVADO.TAP'}).exportable,false,'restrição acompanha derivações sucessivas');
for(const marker of ['Demonstração','NAO USAR NA MAQUINA']){
 const marked=C.interpret(text.replace('%','%\r\n('+marker+')'));
 const g=R.generate(marked,R.detect(marked),[8],{name:'DEMO.TAP'});
 assert.equal(g.exportable,false,'marca de origem preserva restrição: '+marker);
}
// M0 já presente em um original, sem marca demonstrativa, não é bloqueio global de retomada.
const withOriginalStop=C.interpret(text.replace('(PERCURSO - CAVIDADES)','(PERCURSO - CAVIDADES)\r\nM0'));
assert.equal(P.findStops(withOriginalStop.lines).length,1);
assert.equal(R.generate(withOriginalStop,R.detect(withOriginalStop),[8],{name:'ORIGINAL.TAP'}).exportable,true);

// 4. Inspeção: classificação pelos limites; sem limite não classifica; não conforme nunca libera.
const plans=JSON.parse(fs.readFileSync(path.join(root,'data/process.json'),'utf8')).inspection_plans;
const p8=plans['8'];
assert.deepEqual(Q.limits(p8.items[0]),{nominal:105.7,lower:105.6,upper:105.8});
assert.equal(Q.classify(p8.items[0],'105,80'),'conforme','limite incluso, vírgula aceita');
assert.equal(Q.classify(p8.items[0],105.81),'nao_conforme');
assert.equal(Q.classify(p8.items[0],''),'pendente');
assert.equal(Q.classify({nominal_mm:null},3),'sem_limite');
assert.equal(Q.classify({type:'atributo'},'nok'),'nao_conforme');
const t={started:true,completed:true};
assert.equal(Q.stepState({started:false,completed:false},p8,{}),'aguardando_usinagem');
assert.equal(Q.stepState({started:true,completed:false},p8,{}),'em_execucao');
assert.equal(Q.stepState(t,p8,{}),'aguardando_inspecao');
assert.equal(Q.stepState(t,null,{}),'concluida','etapa sem plano segue como antes');
const nc={rounds:[{values:{'cav-b-105':105.9,'cav-b-243':243.4}}]};
assert.equal(Q.stepState(t,p8,nc),'nao_conforme');
assert.equal(Q.canRelease(p8,nc,'Qualidade').ok,false,'não conforme nunca é aprovado automaticamente');
const ok={rounds:[...nc.rounds,{values:{'cav-b-105':105.72,'cav-b-243':243.38}}]};
assert.equal(Q.stepState(t,p8,ok),'aguardando_liberacao');
assert.equal(Q.canRelease(p8,ok,'').ok,false,'liberação pede responsável');
assert.equal(Q.canRelease(p8,ok,'Qualidade').ok,true);
assert.equal(Q.stepState(t,p8,{...ok,released:{by:'Qualidade'}}),'liberada');
const p10=plans['10'];
assert.equal(Q.evaluate(p10,{'raio-degrau':'ok'}).overall,'conforme','cota opcional sem medida não bloqueia');
assert.equal(Q.evaluate(p10,{'raio-degrau':'ok','raio-canto':2}).overall,'avaliacao','cota sem limite cadastrado = avaliação humana');
assert.equal(p10.items.find(i=>i.id==='raio-canto').nominal_mm,null,'raio de canto sem valor inventado');

// 5. Calibração da cavidade piloto: 9 passos na ordem.
const cp=JSON.parse(fs.readFileSync(path.join(root,'data/process.json'),'utf8')).calibration_plans;
assert.deepEqual(Object.keys(cp).sort(),['O0019.TAP','O005.TAP','O007.TAP'],'calibração só no acabamento Ø25 e nos raios (T6)');
assert.ok(!cp['O003.TAP'],'nunca no desbaste O003');assert.equal(cp['O0019.TAP'].tool_id,6);
assert.equal(cp['O005.TAP'].tool_id,8);assert.equal(cp['O007.TAP'].tool_id,6);
const plan={items:cp['O005.TAP'].items};
const steps=[{},{pilot:3},{pilot:3,pilotSimulated:true},{pilot:3,pilotSimulated:true,stopReached:true}];
assert.deepEqual(steps.map(r=>Q.calibStep(plan,r)),[0,1,2,3]);
let r={pilot:3,pilotSimulated:true,stopReached:true,rounds:[{values:{'cav-b-105':105.9,'cav-b-243':243.4}}]};
assert.equal(Q.calibStep(plan,r),4,'registrar compensação atual');
r.compensation=12.5;assert.equal(Q.calibStep(plan,r),5);
r.wearDecided=true;assert.equal(Q.calibStep(plan,r),6,'fora do limite: conferir de novo');
r.rounds.push({values:{'cav-b-105':105.7,'cav-b-243':243.4}});assert.equal(Q.calibStep(plan,r),7);
r.validated={by:'Q'};assert.equal(Q.calibStep(plan,r),8);r.released={by:'Q'};assert.equal(Q.calibStep(plan,r),9);
assert.equal(Q.CALIB_STEPS.length,9);

// 6. T5 (Ø12) só fura (G81) no O006/O007: não há contorno com raio para calibrar.
for(const name of ['O006.TAP','O007.TAP']){
 const tx=fs.readFileSync(path.join(root,'data/cnc/originals',name),'latin1').split(/\r?\n/);let tool=null,next=null,g41=false,g81=false;
 for(const l of tx){const v=/#1=(\d+)/.exec(l);if(v)next=Number(v[1]);if(/M0?6(?!\d)/.test(l.replace(/\([^)]*\)/g,'')))tool=next;if(tool===5){if(/G41/.test(l))g41=true;if(/G81/.test(l))g81=true}}
 assert.equal(g41,false,name+': T5 sem G41');assert.equal(g81,true,name+': T5 com G81');
}
console.log('Paradas planejadas, inspeção e calibração: OK');
