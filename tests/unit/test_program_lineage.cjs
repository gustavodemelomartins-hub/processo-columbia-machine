// Programas gerados pelo simulador e reabertos (teste real 15/12/2026: O003 com paradas a cada 9 cavidades, retomado
// da 10 à 34). Aqui com o O003.TAP do repositório (12 cavidades): paradas depois das 4 e 8, retomada da 5 à 12.
// Causa raiz do bloqueio: a retomada tomava os blocos da troca (G53 em coordenada de máquina → Z desconhecido, e o
// bloco de retorno do próprio programa com H0) como entrada da cavidade seguinte.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'../..');
const C=require(path.join(root,'app/simulador/fanuc_interpreter.js'));
const R=require(path.join(root,'app/simulador/cavity_resume.js'));
const T=require(path.join(root,'app/simulador/tool_change_stop.js'));
const LN=require(path.join(root,'app/simulador/program_lineage.js'));
const machines=JSON.parse(fs.readFileSync(path.join(root,'data/machines.json'),'utf8')).machines;
const P2=T.resolve(machines,'portal-2',null),P1=T.resolve(machines,'portal-1',null);
const TL='(MAQUINA DE DESTINO PORTAL 2 - COMANDO MITSUBISHI M80A)';
const orig=fs.readFileSync(path.join(root,'data/cnc/originals/O003.TAP'),'latin1');
const res=C.interpret(orig),det=R.detect(res);assert.equal(det.cavities.length,12);
const cutsOf=(text)=>{const r=C.interpret(text);const p=r.points;let n=0,h=2166136261>>>0;const b=new Float64Array(1),u=new Uint8Array(b.buffer);
  for(let i=1;i<p.x.length;i++)if(p.kind[i]===1||p.kind[i]===2||p.kind[i]===4){n++;for(const v of [p.x[i],p.y[i],p.z[i]]){b[0]=v;for(let k=0;k<8;k++){h^=u[k];h=Math.imul(h,16777619)>>>0}}}return {n,h}};
const expectCuts=ids=>{const p=res.points;let n=0,h=2166136261>>>0;const b=new Float64Array(1),u=new Uint8Array(b.buffer);
  for(const id of ids){const c=det.cavities[id-1];for(let i=c.points[0];i<=c.points[1];i++)if(p.kind[i]===1||p.kind[i]===2||p.kind[i]===4){n++;for(const v of [p.x[i],p.y[i],p.z[i]]){b[0]=v;for(let k=0;k<8;k++){h^=u[k];h=Math.imul(h,16777619)>>>0}}}}return {n,h}};
const range=(a,b)=>Array.from({length:b-a+1},(_,k)=>a+k);
const g43Lines=t=>t.split(/\r\n|\n/).filter(l=>/G43/.test(l.replace(/\([^)]*\)/g,'')));
const m00=t=>t.split(/\r\n|\n/).filter(l=>/^M00/.test(l.trim())).length;

// 0. Reprodução do bloqueio: retomada direta sobre o programa com paradas (comportamento antigo do Retomar).
const stopped=T.generate(res,det,[4,8],P2,{name:'O003.TAP',sha:'ab'.repeat(32),targetLine:TL});assert.ok(stopped.exportable,stopped.blocked.join(' | '));
{const r=C.interpret(stopped.text),d=R.detect(r);assert.equal(d.cavities.length,12,'numeração preservada no programa com paradas');
 const old=R.generate(r,d,range(5,12),{name:'stop.TAP'});assert.equal(old.exportable,false);
 assert.match(old.blocked.join(' '),/altura de chegada do original desconhecida/);assert.match(old.transitions[0].text,/G43 H0/);assert.match(old.transitions[0].text,/ZNaN/);}

// 1. Retomada de um programa original.
{const g=LN.resume(orig,range(5,12),{name:'O003.TAP',res,det});assert.ok(g.exportable,g.blocked.join(' | '));assert.equal(g.fileName,'O003_RETOMADA_C5-12.TAP');
 assert.deepEqual(cutsOf(g.text),expectCuts(range(5,12)));assert.equal(g.lineage.stop,false);}

// 2. Programa com paradas reaberto: camada reconhecida e conferida por regeneração; programa de dentro = original.
const A=LN.analyze(stopped.text);assert.ok(A.stop&&A.stop.ok,A.notes.join(' '));assert.equal(A.stop.innerText.replace(/\r?\n$/,''),orig.replace(/\r?\n$/,''),'programa de dentro idêntico ao original');
assert.deepEqual(A.stop.head.stops,[4,8]);assert.equal(A.stop.head.machine,'PORTAL 2');assert.equal(A.labels,null);

// 3. Retomada imediatamente depois do M0 (cavidade 5 depois da parada da 4): parada seguinte (8) mantida por padrão.
const g5=LN.resume(stopped.text,range(5,12),{machine:P2,targetLine:TL});
assert.ok(g5.exportable,g5.blocked.join(' | '));assert.equal(g5.fileName,'O003_RETOMADA_C5-12_PARADA_TESTE_C8.TAP');
assert.deepEqual(g5.lineage.stopsKept,[8]);assert.deepEqual(g5.lineage.stopsDropped,[4]);
assert.equal(m00(g5.text),1,'parada da 4 não se repete; só a da 8');assert.match(g5.text,/\(PARADA PROGRAMADA 1 DE 1 - APOS CAVIDADE 8 DE 12 - T3\)/);
assert.match(g5.text,/\(CAVIDADES 5-12 DE 12\)/);assert.doesNotMatch(g5.text,/NaN/);
assert.ok(g43Lines(g5.text).every(l=>!/H0(?!\d)/.test(l)),'nenhum G43 com H0');
assert.ok(g5.transitions[0].text.includes('H3')&&!/NaN/.test(g5.transitions[0].text),g5.transitions[0].text);
assert.deepEqual(cutsOf(g5.text),expectCuts(range(5,12)),'cortes idênticos às cavidades 5–12 do original');
assert.ok(g5.verify.ok&&g5.stopprog.verify.ok,'retomada e parada conferidas');
// Aproximação da cavidade 5: XY de entrada do original na altura de máquina, G43 H3 do programa, Z10 do original.
{const L=g5.text.split('\r\n');const i=L.findIndex(l=>/^N42863G0Z1\.107/.test(l));assert.ok(i>0);
 const pre=L.slice(i-6,i).join(' ');assert.match(pre,/N42862G0X203\.374Y9\.352/);assert.match(pre,/G43G0Z10\.H3D3/);}
// Parada mantida usa a posição da máquina de destino (Portal 2 cadastrada), Z antes de Y, M00, volta.
assert.match(g5.text,/G53G0Y-1497\.876\r\nG53G0Z-406\.281\r\nM00\(/);

// 4. Retomada a partir da 9 (depois da parada da 8): nenhuma parada seguinte.
{const g=LN.resume(stopped.text,range(9,12),{machine:P2});assert.ok(g.exportable,g.blocked.join(' | '));assert.equal(m00(g.text),0);assert.equal(g.fileName,'O003_RETOMADA_C9-12.TAP');}

// 5. Cavidades isoladas.
{const g=LN.resume(stopped.text,[5],{machine:P2});assert.ok(g.exportable,g.blocked.join(' | '));assert.deepEqual(cutsOf(g.text),expectCuts([5]));}
{const g=LN.resume(stopped.text,[2,7],{machine:P2});assert.ok(g.exportable,g.blocked.join(' | '));assert.deepEqual(cutsOf(g.text),expectCuts([2,7]));assert.equal(m00(g.text),0);}

// 6. Alterar as paradas: tirar todas, ou trocar por outra (depois da 6 e da 8).
{const g=LN.resume(stopped.text,range(5,12),{machine:P2,keepStops:[]});assert.ok(g.exportable);assert.equal(m00(g.text),0);assert.equal(g.fileName,'O003_RETOMADA_C5-12.TAP');}
{const g=LN.resume(stopped.text,range(5,12),{machine:P2,keepStops:[6,8]});assert.ok(g.exportable,g.blocked.join(' | '));assert.equal(m00(g.text),2);assert.deepEqual(g.lineage.stopsKept,[6,8]);}
// Paradas mantidas sem posição conferida para parada por cavidade (Portal 1 sem retração Z) ou sem máquina: bloqueia.
{const g=LN.resume(stopped.text,range(5,12),{machine:P1});assert.equal(g.exportable,false);assert.match(g.blocked[0],/PORTAL 1 sem posição de troca conferida/);}
{const g=LN.resume(stopped.text,range(5,12),{machine:null});assert.equal(g.exportable,false);}

// 7. Exportação e reimportação do programa modificado: numeração original e paradas futuras preservadas.
const B=LN.analyze(g5.text);assert.ok(B.stop&&B.stop.ok,B.notes.join(' '));assert.deepEqual(B.labels,range(5,12));assert.equal(B.labelTotal,12);assert.deepEqual(B.stop.head.stops,[8]);
assert.equal(R.detect(C.interpret(g5.text)).cavities.length,8);

// 8. Retomada de programa que já passou por uma retomada: posições 2..8 do arquivo = cavidades 6..12 do original.
const g6=LN.resume(g5.text,range(2,8),{machine:P2,targetLine:TL});assert.ok(g6.exportable,g6.blocked.join(' | '));
assert.equal(g6.fileName,'O003_RETOMADA_C6-12_PARADA_TESTE_C8.TAP');assert.deepEqual(g6.lineage.labels,range(6,12));assert.deepEqual(g6.lineage.stopsKept,[8]);
assert.match(g6.text,/\(CAVIDADES 6-12 DE 12\)/);assert.match(g6.text,/APOS CAVIDADE 8 DE 12/);assert.deepEqual(cutsOf(g6.text),expectCuts(range(6,12)));
{const C2=LN.analyze(g6.text);assert.ok(C2.stop&&C2.stop.ok);assert.deepEqual(C2.labels,range(6,12))}
// Retomada simples (sem paradas) reaberta e retomada de novo.
{const r1=LN.resume(orig,range(5,12),{name:'O003.TAP',res,det});const a=LN.analyze(r1.text);assert.equal(a.stop,null);assert.deepEqual(a.labels,range(5,12));
 const r2=LN.resume(r1.text,[3,4,5],{name:r1.fileName});assert.ok(r2.exportable,r2.blocked.join(' | '));assert.equal(r2.fileName,'O003_RETOMADA_C7-9.TAP');assert.deepEqual(cutsOf(r2.text),expectCuts([7,8,9]));}

// 9. Arquivo alterado depois de exportado: a camada não é aceita e o Retomar continua bloqueando (nada é assumido).
{const bad=stopped.text.replace('G53G0Z-406.281','G53G0Z-400.000');const a=LN.analyze(bad);assert.equal(a.stop,null);assert.match(a.notes.join(' '),/não confere/);
 const g=LN.resume(bad,range(5,12),{machine:P2});assert.equal(g.exportable,false);}
// Cabeçalho de outra versão (sem a linha da máquina de destino): blocos iguais, camada aceita.
{const t=stopped.text.replace(TL+'\r\n','');const a=LN.analyze(t);assert.ok(a.stop&&a.stop.ok,a.notes.join(' '))}

console.log('Programas reabertos: parada programada + retomada (O003 4/8 → 5–12), M0 imediato, isoladas, alterar paradas, reimportação com numeração original, retomada de retomada e bloqueios: OK');
