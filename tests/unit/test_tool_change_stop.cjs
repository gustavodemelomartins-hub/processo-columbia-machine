// Parada programada para troca/giro de insertos: configuração por máquina, sequência, conferência e bloqueios.
// Casos: O003.TAP do repositório (09/10/2026, T3 S1800 F5400 G54 G43, sem G05) e sintético com G05 P20000.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const C=require('../../app/simulador/fanuc_interpreter.js');
const R=require('../../app/simulador/cavity_resume.js');
const T=require('../../app/simulador/tool_change_stop.js');
const {sinteticoRetomada}=require('../fixtures/simulador/sintetico_retomada.cjs');
const root=path.join(__dirname,'../..');
const machines=JSON.parse(fs.readFileSync(path.join(root,'data/machines.json'),'utf8')).machines;
const prep=text=>{const res=C.interpret(text);return {res,det:R.detect(res)}};
const portal2=T.resolve(machines,'portal-2',null);

// 1. Cadastro: só a Portal 2 tem posição de troca; nada é herdado do perfil base nem de outra máquina.
assert.equal(portal2.status.ready,true,portal2.status.missing.join(', '));
assert.equal(portal2.cfg.retractZ,150);assert.equal(portal2.cfg.changeY,-1497.876);assert.equal(portal2.cfg.changeZ,-406.281);
assert.equal(portal2.cfg.changeX,null,'X mantém a posição atual');assert.equal(portal2.cfg.stopCode,'M00');
{const m=T.resolve(machines,'mini-portal',null);assert.equal(m.cfg,null,'mini-portal sem coordenadas');assert.equal(m.status.ready,false)}
// Portal 1 (14/12/2026): posição de parada G53 X/Y/Z própria, sem retração Z de peça → serve ao faceamento multipasse
// (stopReady), não à Parada programada por cavidade (ready).
{const m=T.resolve(machines,'portal-1',null);assert.equal(m.cfg.changeX,-74.277);assert.equal(m.cfg.changeY,-1696.939);assert.equal(m.cfg.changeZ,-457.692);
 assert.equal(m.cfg.retractZ,null);assert.equal(m.status.ready,false);assert.equal(m.status.stopReady,true);assert.deepEqual(m.status.missing,['retração Z (origem de trabalho)'])}
assert.equal(portal2.status.stopReady,true);
assert.equal(machines.find(m=>m.id==='portal-1').baseProfileId,machines.find(m=>m.id==='portal-2').baseProfileId,'mesmo perfil base');
// Edição local de uma máquina não muda outra; coordenada nova exige nova conferência.
const localP1={'portal-1':T.edit(null,{retractZ:150,changeY:-1400,changeZ:-400})};
assert.equal(T.resolve(machines,'portal-1',localP1).status.ready,false,'sem conferência não libera');
assert.equal(T.resolve(machines,'portal-2',localP1).cfg.changeY,-1497.876,'Portal 2 intacta');
const editedP2=T.edit(portal2.cfg,{changeY:-1490});assert.equal(editedP2.confirmedBy,'','editar coordenada apaga a conferência');
assert.equal(T.resolve(machines,'portal-2',{'portal-2':editedP2}).status.ready,false);
assert.equal(T.resolve(machines,'portal-2',{'portal-2':T.edit(editedP2,{confirmedBy:'Responsável X'})}).status.ready,true);

// 2. O003 do repositório com paradas depois das cavidades 4 e 8 na Portal 2.
const o3text=fs.readFileSync(path.join(root,'data/cnc/originals/O003.TAP'),'latin1');
const o3=prep(o3text);assert.equal(o3.det.cavities.length,12);
const g=T.generate(o3.res,o3.det,[4,8,12,8],portal2,{name:'O003.TAP',sha:'b'.repeat(64)});
assert.equal(g.exportable,true,(g.blocked||[]).join(' | '));assert.equal(g.test,true);assert.deepEqual(g.stops,[4,8],'sem parada depois da última, sem repetidas');
assert.equal(g.fileName,'O003_PARADA_TESTE_C4_8.TAP');
const L=g.text.split('\r\n');const orig=o3.res.lines;
// Todas as linhas do original, iguais e em ordem; nenhum N repetido.
const kept=L.filter((_,i)=>g.map[i]>=0);assert.deepEqual(kept,orig,'original preservado linha a linha');
const added=L.filter((_,i)=>g.map[i]<0);assert.ok(added.every(l=>!/^N\d/.test(l)),'blocos novos sem N (não repetem numeração)');
assert.match(L[1],/PROGRAMA DE TESTE/);assert.match(L[2],/BLOCO A BLOCO E COM RAPIDO REDUZIDO/);
// Sequência exata de uma parada.
const ins=g.inserted[0];const blk=ins.blocks;
assert.deepEqual(blk.slice(1),['G0Z150.000','M9','M5','G53G0Y-1497.876','G53G0Z-406.281','M00(TROCAR OU GIRAR INSERTOS T3 - CYCLE START CONTINUA)','G53G0Z0H0','G17G21G40G80G90G94G54','G0X203.374Y9.352','S1800M3','G43G0Z10.H3D3','M8','F5400']);
assert.equal(L[ins.lines[0]-2],orig[o3.det.cavities[3].lines.end],'parada logo depois do fim da cavidade 4 (subida G0Z10.)');
assert.equal(L[ins.lines[1]],orig[o3.det.cavities[4].lines.entry],'volta segue no reposicionamento original da cavidade 5');
assert.ok(!blk.some(b=>/X/.test(b)&&/G53/.test(b)),'X não se move na ida à troca');
// Conferência: cortes idênticos, sequências e estado modal restabelecido.
assert.equal(g.verify.ok,true);
let cutsO=0;for(let i=1;i<o3.res.points.kind.length;i++)if([1,2,4].includes(o3.res.points.kind[i]))cutsO++;
assert.equal(g.verify.cutPoints,cutsO,'nenhuma cavidade pulada ou repetida');
assert.deepEqual(g.verify.sequences[0].sequence,['Z','G53 Y','G53 Z','M00','G53 Z','XY','Z']);
// Portal 2: parada programada validada na fábrica (15/12/2026) → registrada como validada, programa novo continua de teste.
assert.ok(g.pending.some(p=>/Parada programada validada fisicamente na PORTAL 2 \(15\/12\/2026, Gustavo\).*programa de teste/.test(p)),'validação física registrada');
assert.match(g.text,/\(PROGRAMA DE TESTE - PARADA PROGRAMADA GERADA NO SIMULADOR\)/);
// Sem validação registrada (mesma posição, sem o registro): pendências físicas listadas.
{const nv=Object.assign({},portal2,{cfg:Object.assign({},portal2.cfg,{physicalValidation:null})});const g0=T.generate(o3.res,o3.det,[4,8],nv,{name:'O003.TAP'});
 assert.ok(g0.pending.some(p=>/T1 e G49/.test(p))&&g0.pending.some(p=>/G53 com G43/.test(p))&&g0.pending.some(p=>/colis/.test(p)),'pendências físicas listadas sem validação');}
// Validação por funcionalidade: posição segura validada não valida outra função.
assert.equal(T.validation(portal2.cfg,'paradaProgramada'),'15/12/2026, Gustavo');assert.equal(T.validation(portal2.cfg,'faceamentoMultipasse'),null);
{const p1=T.resolve(machines,'portal-1',null);assert.equal(T.validation(p1.cfg,'faceamentoMultipasse'),'15/12/2026, Gustavo');assert.equal(T.validation(p1.cfg,'paradaProgramada'),null);
 assert.deepEqual(p1.cfg.physicalValidation.posicaoSegura.coordinates,{changeX:-74.277,changeY:-1696.939,changeZ:-457.692});}
assert.deepEqual(portal2.cfg.physicalValidation.posicaoSegura.coordinates,{changeX:null,changeY:-1497.876,changeZ:-406.281});
// Interpretação do gerado: M00 parado com spindle e refrigeração desligados; XY só na altura de máquina.
{const r2=C.interpret(g.text);const k=r2.modalKeys;const line=L.indexOf(blk[6]);const s=r2.modalAt[line];
 assert.equal(s[k.indexOf('spindle')],5);assert.equal(s[k.indexOf('coolant')],9);
 const xyLine=L.indexOf('G0X203.374Y9.352',ins.lines[0]);const j=(()=>{for(let i=1;i<r2.points.x.length;i++)if(r2.points.block[i]===xyLine)return i})();assert.ok(Number.isNaN(r2.points.z[j]),'XY em Z de máquina')}

// 3. Mutação do gerado: a conferência pega corte alterado, Y antes de Z, spindle ligado, estado não restabelecido.
const tamper=(fn)=>{const L2=g.text.split('\r\n');fn(L2);return T.verify(o3.res,o3.det,Object.assign({},g,{text:L2.join('\r\n')}),portal2.cfg)};
const at=(t,from=0)=>{const i=L.indexOf(t,from);assert.ok(i>=0,t);return i};
let v=tamper(L2=>{const i=at(orig[o3.det.cavities[5].lines.firstCut+3]);L2[i]=L2[i].replace(/X(-?[\d.]+)/,(m,x)=>'X'+(+x+0.001))});assert.equal(v.ok,false,'corte alterado');
v=tamper(L2=>{const a=at('G0Z150.000'),b=at('G53G0Y-1497.876');[L2[a],L2[b]]=[L2[b],L2[a]]});assert.equal(v.ok,false,'Y antes da retração');assert.ok(v.problems.some(p=>/sequência/.test(p.msg)));
v=tamper(L2=>{L2[at('M5')]='(SEM M5)'});assert.equal(v.ok,false,'spindle ligado');
v=tamper(L2=>{L2[at('S1800M3',ins.lines[0])]='S1800M5'});assert.equal(v.ok,false,'spindle não religado');
v=tamper(L2=>{L2[at('M8',ins.lines[0])]='(SEM M8)'});assert.equal(v.ok,false,'refrigeração não restabelecida');assert.ok(v.problems.some(p=>/coolant/.test(p.msg)));
v=tamper(L2=>{L2[at('G0X203.374Y9.352',ins.lines[0])]='G0X203.374Y9.352Z150.'});assert.equal(v.ok,false,'XY fora da altura de máquina');

// 4. Bloqueios: máquina sem configuração, sem conferência, retração baixa, sem máquina.
for(const id of ['portal-1','mini-portal']){const r=T.generate(o3.res,o3.det,[4],T.resolve(machines,id,null),{name:'O003.TAP'});assert.equal(r.candidate,false);assert.equal(r.exportable,false)}
{const r=T.generate(o3.res,o3.det,[4],T.resolve(machines,'portal-1',localP1),{name:'O003.TAP'});assert.equal(r.candidate,true,'simula com valores digitados');assert.equal(r.exportable,false,'exportação bloqueada sem conferência')}
{const low=T.resolve(machines,'portal-2',{'portal-2':T.edit(portal2.cfg,{retractZ:5,confirmedBy:'X'})});const r=T.generate(o3.res,o3.det,[4],low,{name:'O003.TAP'});assert.equal(r.exportable,false);assert.ok(r.blocked.some(b=>/abaixo da altura/.test(b)))}
assert.equal(T.generate(o3.res,o3.det,[4],null,{}).candidate,false);
assert.equal(T.generate(o3.res,o3.det,[12],portal2,{}).candidate,false,'só depois da última: nada a fazer');

// 5. Sintético com G05 P20000 (forma do O003 informado: T3, S1800, F5400, G54, G43, G05 P20000).
const syn=prep(sinteticoRetomada({g05:true,s:1800,f:5400}));
{const k=syn.res.modalKeys;const l=syn.det.cavities[2].lines.end;assert.equal(syn.res.modalAt[l][k.indexOf('g05')],20000,'G05 P20000 guardado no estado modal')}
const gs=T.generate(syn.res,syn.det,[3,6,9],portal2,{name:'O003.TAP'});
assert.equal(gs.exportable,true,(gs.blocked||[]).join(' | '));
const b0=gs.inserted[0].blocks;assert.equal(b0[1],'G05P0','G05 desligado antes de sair da peça');assert.ok(b0.indexOf('G05P20000')>b0.indexOf('G43G0Z10.H3D3'),'G05 P20000 do original religado na volta');
assert.ok(gs.pending.some(p=>/G05/.test(p)),'G05 com G53/M00 fica pendente de manual');
{const L2=gs.text.split('\r\n');L2[L2.indexOf('G05P20000')]='(SEM G05)';const vv=T.verify(syn.res,syn.det,Object.assign({},gs,{text:L2.join('\r\n')}),portal2.cfg);assert.equal(vv.ok,false);assert.ok(vv.problems.some(p=>/g05/.test(p.msg)))}

// 6. Original intacto (hash) depois de tudo.
const sha=require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(root,'data/cnc/originals/O003.TAP'))).digest('hex');
assert.equal(sha,JSON.parse(fs.readFileSync(path.join(root,'data/originals.sha256.json'),'utf8'))['data/cnc/originals/O003.TAP']);
console.log('Parada programada: Portal 2 cadastrada, demais bloqueadas, O003 com paradas 4 e 8 conferido (cortes, ordem, Z antes de Y, M5/M9, M00, G43/H, M8, G05, F), mutações detectadas: OK');
