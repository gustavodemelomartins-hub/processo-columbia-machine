// Teste real de 16/12/2026: O005 (acabamento T8 Ø25, G05 P10000, Mitsubishi M80A) com a cavidade 11 retomada
// (O005_RETOMADA_C11_45_79) bloqueada por "estado modal diferente (g05)". Aqui com o O005 do repositório (12 cavidades,
// 3 passes) e a variante sintética com G05 (tests/fixtures/simulador/o005_g05.cjs).
// Causa: a transição montada para uma cavidade do meio não repunha o G05 que o original liga antes da 1ª cavidade
// do percurso; o candidato chegava aos cortes com G05 desligado. Correção: o mesmo bloco G05 do próprio original,
// desligado antes do G53 (como o original faz) e religado na aproximação. A conferência de equivalência não mudou.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const C=require(path.join(root,'app/simulador/fanuc_interpreter.js'));
const R=require(path.join(root,'app/simulador/cavity_resume.js'));
const K=require(path.join(root,'app/simulador/inprocess_calibration.js'));
const {o005G05}=require(path.join(root,'tests/fixtures/simulador/o005_g05.cjs'));
const sha=t=>crypto.createHash('sha256').update(Buffer.from(t,'latin1')).digest('hex');
const codes=t=>t.split('\r\n').map(R.codeOf);
const original=fs.readFileSync(path.join(root,'data/cnc/originals/O005.TAP'),'latin1');

// 1. Retomar: cavidade 11 nos três passes (11, 23, 35 = 11 + 12k), seleções isoladas, várias e a última.
for(const where of ['g54','g43'])for(const cancel of [true,false]){
 const text=o005G05({where,cancel});const res=C.interpret(text),det=R.detect(res);
 assert.equal(det.cavities.length,36,'12 cavidades × 3 passes');
 const blocks=new Set(text.split('\r\n').filter(l=>/G05P/.test(l)).map(l=>l.trim()));
 for(const ids of [[11,23,35],[1,13,25],[2,7,14,19,26,31],[12,24,36],[5],[30],[36],[1]]){
  const g=R.generate(res,det,ids,{name:'O005.TAP'});const tag=where+(cancel?'+P0':'')+' C'+ids.join('_');
  assert.ok(g.exportable,tag+': '+g.blocked.join(' | '));
  assert.ok(g.verify.ok,tag+': equivalência conferida (estado modal, inclusive g05, em todas as linhas copiadas)');
  // Nenhum parâmetro inventado: todo G05 do candidato é um bloco do próprio original.
  for(const l of g.text.split('\r\n').filter(l=>/G05P/.test(l)))assert.ok(blocks.has(l.trim().replace(/^N\d+/,''))||blocks.has(l.trim()),tag+': G05 '+l+' copiado do original');
  // Estado G05 em cada corte = o do original.
  const r2=C.interpret(g.text),k=res.modalKeys.indexOf('g05');
  const cutG05=(r,pts)=>pts.map(i=>r.modalAt[r.points.block[i]][k]);
  const exp=[];for(const id of ids){const c=det.cavities[id-1];for(let i=c.points[0];i<=c.points[1];i++)if(res.points.kind[i]===1||res.points.kind[i]===2)exp.push(i)}
  const act=[];for(let i=1;i<r2.points.x.length;i++)if(r2.points.kind[i]===1||r2.points.kind[i]===2)act.push(i);
  assert.deepEqual(cutG05(r2,act),cutG05(res,exp),tag+': G05 em cada corte igual ao original');
  // Com G05P0 no original, o candidato nunca vai ao G53 com o modo ligado (o original também não).
  if(cancel){const L=codes(g.text);let on=false;L.forEach((c,i)=>{if(/G0*5P10000/.test(c))on=true;if(/G0*5P0(?!\d)/.test(c))on=false;if(/G0*53/.test(c))assert.equal(on,false,tag+': G53 com G05 ligado na linha '+(i+1))})}
 }
}
// Divergência reproduzida no formato do relato: cavidade do meio do 1º percurso, G05 ligado depois do G43.
{const text=o005G05({where:'g43'});const res=C.interpret(text),det=R.detect(res);const g=R.generate(res,det,[11,23,35],{name:'O005.TAP'});
 const L=g.text.split('\r\n');const t0=g.transitions[0];
 assert.deepEqual(L.slice(t0.lines[0]-1,t0.lines[1]).map(l=>l.trim()),['G17G21G40G80G90G94G54','F400','S800M3','N1968G0X-295.64Y52.982','G43G0Z50.H8D8','G05P10000','M8'],'1ª transição: G05 religado na altura do G43, antes da descida');
 assert.equal(g.transitions[1].hs.off[0],'G05P0');assert.ok(/G05P10000/.test(g.transitions[1].hs.on[0]));
 assert.ok(/Modo restabelecido como no original: G05P10000/.test(g.transitions[0].text));
 assert.equal(g.fileName,'O005_RETOMADA_C11_23_35.TAP');}
// G05 ligado antes do G43 no original (depois do G54): a transição liga antes do XY de entrada.
{const text=o005G05({where:'g54'});const res=C.interpret(text),det=R.detect(res);const g=R.generate(res,det,[11,23,35],{name:'O005.TAP'});
 const t1=g.transitions[1];const L=g.text.split('\r\n').slice(t1.lines[0]-1,t1.lines[1]).map(l=>l.trim());
 assert.ok(L.indexOf('G05P10000')<L.findIndex(l=>/^N\d+G0X/.test(l)),'G05 antes do XY, como no original');assert.ok(L.indexOf('G05P0')<L.indexOf('G53G0Z0H0'));}
// O original sem G05 continua igual (nenhum G05 aparece).
{const res=C.interpret(original),det=R.detect(res);const g=R.generate(res,det,[11,23,35],{name:'O005.TAP'});assert.ok(g.exportable);assert.doesNotMatch(g.text,/G0*5P/);}
// Parâmetro do próprio programa preservado (outro P): nada é trocado por um valor padrão.
{const text=o005G05({where:'g43',param:'20000'});const res=C.interpret(text),det=R.detect(res);const g=R.generate(res,det,[11,23,35],{name:'O005.TAP'});assert.ok(g.exportable);assert.doesNotMatch(g.text,/G05P10000/);assert.match(g.text,/G05P20000/);}

// 2. In-Process de acabamento para TAP aberto (sem plano da OS): compatibilidade, passes, conferências e nomes.
for(const [name,ok,why] of [['O005.TAP',true],['O007.TAP',true],['O003.TAP',false,/compensação de raio/],['O001.TAP',false,/não interpretado/]]){
 const t=fs.readFileSync(path.join(root,'data/cnc/originals',name),'latin1');const r=C.interpret(t);const k=K.compat(r,R.detect(r));
 assert.equal(k.ok,ok,name+': '+(k.why||''));if(!ok)assert.match(k.why,why);
}
{const r=C.interpret(original);const k=K.compat(r,R.detect(r));assert.equal(k.toolId,8);assert.equal(k.cavities.length,12);
 assert.deepEqual(k.strategies,['ACABAMENTO 0,3_G41','ACABAMENTO 0,1_G41','ACABAMENTO 0,0_G41']);
 assert.deepEqual(k.cavities[10].regions,[11,23,35],'cavidade 11 = um trecho em cada passe');}
{const t=fs.readFileSync(path.join(root,'data/cnc/originals/O007.TAP'),'latin1');const r=C.interpret(t);const k=K.compat(r,R.detect(r));
 assert.equal(k.toolId,6);assert.deepEqual(k.strategies,['RAIO 0,2 L1_G41','RAIO 0,1 L1_G41','RAIO 0,0 L1_G41'],'furação (G81) fora');
 const all=k.cavities.flatMap(c=>c.regions);assert.equal(new Set(all).size,all.length,'cada trecho em um só lugar');
 const g=K.generate(t,{auto:true,purpose:'selecao',ids:[1],program:'O007.TAP',sha:sha(t)});assert.ok(g.exportable,g.blocked.join(' | '));assert.equal(g.fileName,'O007_INPROCESS_C1.TAP');}
for(const where of ['g54','g43']){
 const text=o005G05({where}),s=sha(text);
 const g=K.generate(text,{auto:true,purpose:'selecao',ids:[11],program:'O005.TAP',sha:s});
 assert.ok(g.exportable,where+': '+g.blocked.join(' | '));assert.equal(g.fileName,'O005_INPROCESS_C11.TAP');
 assert.deepEqual(g.checks.map(c=>c.id),['passes','coords','comp','length','cutting','hs','moves','modal','end']);assert.ok(g.checks.every(c=>c.ok));
 assert.match(g.checks.find(c=>c.id==='passes').detail,/ACABAMENTO 0,3_G41: 247 de 247 pontos · ACABAMENTO 0,1_G41: 240 de 240 pontos · ACABAMENTO 0,0_G41: 240 de 240 pontos/);
 assert.match(g.checks.find(c=>c.id==='hs').detail,/mesmo G05 do original em todos os cortes/);
 assert.match(g.text,/\(FINALIDADE CAVIDADES SELECIONADAS - TODOS OS PASSES DE ACABAMENTO\)/);assert.match(g.text,/\(PASSE 3 DE 3 ACABAMENTO 0,0_G41\)/);
 assert.doesNotMatch(g.text,/NaN|H0D|M0*0(?![\d.])/);
 // Aproximação e saída: só blocos e alturas do programa (G43 Z50 do original, G53 do original) e encerramento original.
 assert.equal((g.text.match(/G43G0Z50\.H8D8/g)||[]).length,3);assert.match(g.text,/G53G0Z0H0\r\nG05P0\r\nN6888M9|G05P0\r\nG53G0Z0H0/);
 // Várias cavidades, repasse (tentativa 2) e restantes.
 const g2=K.generate(text,{auto:true,purpose:'selecao',ids:[11,3],attempt:2,program:'O005.TAP',sha:s});
 assert.ok(g2.exportable);assert.equal(g2.fileName,'O005_INPROCESS_C3_11_T2.TAP');assert.match(g2.text,/TENTATIVA 2/);assert.deepEqual(g2.regionIds,[3,11,15,23,27,35]);
 const rest=[1,2,4,5,6,7,8,9,10,12];const g3=K.generate(text,{auto:true,purpose:'restantes',ids:rest,program:'O005.TAP',sha:s});
 assert.ok(g3.exportable,g3.blocked.join(' | '));assert.equal(g3.fileName,'O005_INPROCESS_RESTANTES_C1-2_4-10_12.TAP');assert.equal(g3.regionIds.length,30);
 // Última cavidade: encerramento original copiado.
 const g4=K.generate(text,{auto:true,purpose:'selecao',ids:[12],program:'O005.TAP',sha:s});assert.ok(g4.exportable);
}
// Sem SHA conferido ou com programa de desbaste: não monta.
assert.equal(K.generate(original,{auto:true,purpose:'selecao',ids:[1],program:'O005.TAP'}).candidate,false);
{const t=fs.readFileSync(path.join(root,'data/cnc/originals/O003.TAP'),'latin1');const g=K.generate(t,{auto:true,purpose:'selecao',ids:[1],program:'O003.TAP',sha:sha(t)});assert.equal(g.candidate,false);assert.match(g.blocked[0],/In-Process indisponível: nenhum corte com compensação/);}
console.log('In-Process de acabamento e G05: retomada com G05 do próprio programa (4 variantes × 8 seleções), O005/O007 compatíveis, O003/O001 não, todos os passes, repasse e restantes conferidos.');
