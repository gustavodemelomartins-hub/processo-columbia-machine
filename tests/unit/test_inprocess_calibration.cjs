// Calibração in-process (O005/T8 Ø25 e O007/T6 raios): todos os passes da cavidade, trechos espalhados no TAP,
// reinterpretação e bloqueios. Usa os originais imutáveis da OS 10-713 (data/cnc/originals).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const K=require(path.join(root,'app/simulador/inprocess_calibration.js'));
const C=require(path.join(root,'app/simulador/fanuc_interpreter.js'));
const contours=JSON.parse(fs.readFileSync(path.join(root,'data/derived/project_data.json'))).contours;
const plans=JSON.parse(fs.readFileSync(path.join(root,'data/process.json'),'utf8')).calibration_plans;
const ctx={os:'OS 10-713',part:'FP 16F H8 12V',machine:'Mini Portal'};
function load(name){const bytes=fs.readFileSync(path.join(root,'data/cnc/originals',name));return {text:bytes.toString('latin1'),sha:crypto.createHash('sha256').update(bytes).digest('hex')}}
const nOf=l=>{const m=/^N(\d+)/.exec(l.trim());return m?+m[1]:null};

// Só acabamento: O005 (T8) e O007 (T6). Desbaste (O003) e furação (T5) fora.
assert.deepEqual(Object.keys(plans).sort(),['O0019.TAP','O005.TAP','O007.TAP']);
assert.equal(plans['O005.TAP'].tool_id,8);assert.equal(plans['O007.TAP'].tool_id,6);assert.equal(plans['O0019.TAP'].tool_id,6);

for(const [program,expected] of [['O005.TAP',['ACABAMENTO 0,3_G41','ACABAMENTO 0,1_G41','ACABAMENTO 0,0_G41']],['O007.TAP',['RAIO 0,2 L1_G41','RAIO 0,1 L1_G41','RAIO 0,0 L1_G41']]]){
 const {text,sha}=load(program),toolId=plans[program].tool_id,base={sha,toolId,contours,program,context:ctx};
 const a=K.analyze(text,base);
 assert.ok(a.ok,program+': '+a.issues.join(' '));
 assert.deepEqual(a.finishing.map(s=>s.name),expected,program+': três passes de acabamento lidos do próprio programa');
 assert.equal(a.cavities.length,12);
 for(const c of a.cavities){assert.ok(c.complete);assert.equal(c.perStrategy.length,3);c.perStrategy.forEach(p=>assert.ok(p.regions>0&&p.cutPoints>0))}
 if(program==='O007.TAP')assert.deepEqual(a.excluded.map(e=>e.name),['CANTO R5 L1'],'furação nos cantos (G81) não é passe de acabamento');
 const lines=text.replace(/\r\n?/g,'\n').split('\n');
 const strategyLines=a.finishing.map(s=>s.line);
 // Primeira, intermediária e última cavidade: todos os passes, trechos de todas as estratégias e mesma contagem de cortes.
 for(const id of [1,6,12]){
  const g=K.generate(text,Object.assign({purpose:'piloto',ids:[id]},base));
  assert.ok(g.exportable,program+' C'+id+': '+g.blocked.join(' | '));
  assert.ok(g.test);assert.equal(g.fileName,program.replace('.TAP','')+'_CALIB_PILOTO_C'+id+'.TAP');
  assert.deepEqual(g.checks.map(c=>c.id),['passes','coords','comp','length','cutting','hs','moves','modal','end']);
  assert.ok(g.checks.every(c=>c.ok));
  const cav=a.cavities.find(c=>c.id===id);
  const total=cav.perStrategy.reduce((s,p)=>s+p.cutPoints,0);
  const res=C.interpret(g.text);let cuts=0;for(let i=1;i<res.points.x.length;i++)if([1,2,4].includes(res.points.kind[i]))cuts++;
  assert.equal(cuts,total,'todos os pontos de corte da cavidade, em todos os passes');
  // Trechos espalhados: as linhas copiadas vêm das três estratégias, em ordem crescente (ordem original).
  const ns=g.text.split(/\r?\n/).map(nOf).filter(n=>n!==null);
  const origN=lines.map(nOf);const strategyN=strategyLines.map(l=>origN[l-1]);
  const inEach=strategyN.map((n0,k)=>ns.some(n=>n>n0&&(k+1>=strategyN.length||n<strategyN[k+1])));
  assert.deepEqual(inEach,[true,true,true],program+' C'+id+': trechos das três estratégias');
  const body=ns.filter(n=>n>strategyN[0]);for(let i=1;i<body.length;i++)assert.ok(body[i]>body[i-1],'ordem original preservada');
  // Identificação e segurança no cabeçalho do gerado.
  for(const tag of ['(CALIBRACAO IN-PROCESS - PROGRAMA DE TESTE','(FINALIDADE CAVIDADE PILOTO)','(ORIGEM '+program,'SHA256 '+sha.slice(0,16).toUpperCase(),'CAVIDADES '+id+' DE 12','(PASSE 3 DE 3','(SIMULACAO NAO CERTIFICA AUSENCIA DE COLISAO)','(PROCESSO NA MINI PORTAL)'])assert.ok(g.text.includes(tag),tag);
  assert.ok(/M30/.test(g.text.split(/\r?\n/).slice(-3).join(' ')),'encerramento do original');
  assert.ok(!/G41/.test(g.text.split(/\r?\n/).filter((l,i)=>nOf(l)===null&&i>30).join(' ')),'nenhuma linha criada liga compensação');
 }
 // Programa único (pedido de 14/12/2026): piloto → M00 de inspeção → demais, sem repetir a piloto, ordem original.
 for(const id of [1,6,12]){
  const g=K.generate(text,Object.assign({purpose:'completo',ids:[id]},base));
  assert.ok(g.exportable,program+' completo C'+id+': '+g.blocked.join(' | '));
  assert.equal(g.fileName,program.replace('.TAP','')+'_INPROCESS_PILOTO_C'+id+'_M00.TAP');
  assert.deepEqual(g.checks.map(c=>c.id),['passes','coords','comp','length','cutting','hs','moves','modal','stop','end']);assert.ok(g.checks.every(c=>c.ok));
  assert.deepEqual(g.physIds,[id,...a.cavities.map(c=>c.id).filter(x=>x!==id)],'piloto primeiro, demais em ordem');assert.equal(g.remaining,11);
  const res=C.interpret(g.text);const k=res.modalKeys;let cuts=0;for(let i=1;i<res.points.x.length;i++)if([1,2,4].includes(res.points.kind[i]))cuts++;
  const all=a.cavities.reduce((t,c)=>t+c.perStrategy.reduce((u,p)=>u+p.cutPoints,0),0);assert.equal(cuts,all,'todas as cavidades, cada uma uma vez');
  const L=g.text.split(/\r?\n/);const m0=L.map((l,i)=>/^M00/.test(l)?i:-1).filter(i=>i>=0);assert.equal(m0.length,1,'uma parada');
  const pilotPts=a.cavities.find(c=>c.id===id).perStrategy.reduce((t,p)=>t+p.cutPoints,0);let before=0;for(let i=1;i<res.points.x.length;i++)if([1,2,4].includes(res.points.kind[i])&&res.points.block[i]<m0[0])before++;
  assert.equal(before,pilotPts,'antes da M00 só a piloto, com todos os passes');
  const st=res.modalAt[m0[0]];assert.equal(st[k.indexOf('spindle')],5);assert.equal(st[k.indexOf('coolant')],9);assert.match(L.slice(m0[0]-4,m0[0]).join(' '),/G53[\s\S]*M9[\s\S]*M5/);
  // Depois da M00: spindle, rotação, refrigeração, G43 e compensação do original antes do 1º corte das demais (conferido em "cutting"/"modal").
  let j=-1;for(let i=1;i<res.points.x.length;i++)if([1,2,4].includes(res.points.kind[i])&&res.points.block[i]>m0[0]){j=i;break}
  const sj=res.modalAt[res.points.block[j]];assert.ok([3,4].includes(sj[k.indexOf('spindle')]));assert.equal(sj[k.indexOf('lenComp')],43);
  assert.ok(g.text.includes('(PARADA M00 PARA INSPECAO DEPOIS DA PILOTO - CYCLE START CONTINUA)'));
 }
 assert.equal(K.generate(text,Object.assign({purpose:'completo',ids:[1,2]},base)).candidate,false,'completo parte de uma piloto');
 // Repasse da mesma cavidade: mesmo corte, outra identificação.
 const p1=K.generate(text,Object.assign({purpose:'piloto',ids:[6]},base)),r2=K.generate(text,Object.assign({purpose:'repasse',ids:[6],attempt:2},base));
 assert.ok(r2.exportable);assert.equal(r2.fileName,program.replace('.TAP','')+'_CALIB_REPASSE_C6_T2.TAP');assert.ok(r2.text.includes('(FINALIDADE REPASSE DA CAVIDADE PILOTO - TENTATIVA 2)'));
 const body=t=>t.split(/\r?\n/).filter(l=>nOf(l)!==null).join('\n');assert.equal(body(r2.text),body(p1.text),'repasse = mesmos blocos do piloto');
 // Demais cavidades sem a piloto aprovada.
 const rest=K.generate(text,Object.assign({purpose:'demais',ids:[1,2,3,4,5,7,8,9,10,11,12]},base));
 assert.ok(rest.exportable,rest.blocked.join(' | '));assert.equal(rest.fileName,program.replace('.TAP','')+'_CALIB_DEMAIS_C1-5_7-12.TAP');
 const pilotN=new Set(p1.text.split(/\r?\n/).map(nOf).filter(n=>n!==null&&n>nOf(lines[a.finishing[0].line-1])));
 const restN=new Set(rest.text.split(/\r?\n/).map(nOf).filter(n=>n!==null));
 const cavRegionN=[...pilotN].filter(n=>!restN.has(n));assert.ok(cavRegionN.length>100,'cortes da piloto ficam fora do programa das demais');
 // Bloqueios
 assert.equal(K.generate(text,Object.assign({purpose:'piloto',ids:[1,2]},base)).candidate,false,'piloto = uma cavidade');
 assert.equal(K.generate(text,Object.assign({purpose:'piloto',ids:[1],expectedSha:'0'.repeat(64)},base)).candidate,false,'SHA diferente do original');
 const shrunk=contours.map((poly,i)=>i!==3?poly:poly.map(([x,y])=>{const cx=poly.reduce((s,q)=>s+q[0],0)/poly.length,cy=poly.reduce((s,q)=>s+q[1],0)/poly.length;return [cx+(x-cx)*0.3,cy+(y-cy)*0.3]}));
 const amb=K.generate(text,Object.assign({purpose:'piloto',ids:[1]},base,{contours:shrunk}));
 assert.equal(amb.exportable,false);assert.match(amb.blocked[0],/não caem claramente|passa por|não corresponde/,'proximidade não é prova');
 const unknown=lines.slice();const at=a.finishing[1].line+3;unknown.splice(at,0,'G76X0.Y0.');
 const u=K.generate(unknown.join('\n'),Object.assign({purpose:'piloto',ids:[1]},base));assert.equal(u.exportable,false,'código não interpretado bloqueia');
}
// O0019 (raios do lado L2, T6): identificado pelas estratégias, mas os contornos cadastrados são do lado L1 → incompatível, sem programa.
{const {text,sha}=load('O0019.TAP');const r=K.generate(text,{purpose:'completo',ids:[1],sha,toolId:6,contours,program:'O0019.TAP',context:ctx});assert.equal(r.candidate,false);assert.match(r.blocked[0],/não caem claramente dentro de um contorno/)}
// Ferramenta sem contorno (T5 só fura) e ferramenta ausente.
{const {text,sha}=load('O007.TAP');const r=K.analyze(text,{sha,toolId:5,contours,program:'O007.TAP'});assert.equal(r.ok,false);assert.match(r.issues[0],/Nenhum corte de contorno|trocada|outra troca/)}
{const {text,sha}=load('O005.TAP');const r=K.analyze(text,{sha,toolId:3,contours,program:'O005.TAP'});assert.equal(r.ok,false)}
// Sugestão de corretor: cota interna, G41, D em raio; nunca aplicada sozinha.
const items=[{id:'a',label:'A',nominal_mm:105.7,feature:'interna'},{id:'b',label:'B',nominal_mm:243.4,feature:'interna'}];
let s=K.wearSuggestion(items,{a:105.6,b:243.3},{comp:41,mode:'radius_difference'});assert.equal(s.value,-0.05);
s=K.wearSuggestion(items,{a:105.8,b:243.5},{comp:41,mode:'radius_difference'});assert.equal(s.value,0.05);
s=K.wearSuggestion(items,{a:105.6,b:243.5},{comp:41,mode:'radius_difference'});assert.match(s.why,/diferentes/);
assert.equal(K.wearSuggestion(items,{a:105.6},{comp:40,mode:'radius_difference'}).value,null);
assert.equal(K.wearSuggestion(items,{a:105.6},{comp:41,mode:null}).value,null);
assert.equal(K.wearSuggestion([{id:'r',nominal_mm:null}],{r:5},{comp:41,mode:'radius_difference'}).value,null);
console.log('Calibração in-process O005/O007: 3 passes por cavidade, trechos espalhados, 1ª/6ª/12ª, repasse, demais sem piloto, bloqueios e corretor: OK');
