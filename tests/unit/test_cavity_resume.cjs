// Retomar usinagem: cavidades, seleção, candidato, saída (encerramento), equivalência e exportação.
// Programas reais não entram aqui além dos que já estão no repositório; o O003 real de 07/12/2026 roda só
// se existir localmente (COLUMBIA_O003_REAL ou data/cnc/privados/, fora do Git).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const C=require('../../app/simulador/fanuc_interpreter.js');
const R=require('../../app/simulador/cavity_resume.js');
const {sinteticoRetomada}=require('../fixtures/simulador/sintetico_retomada.cjs');
const root=path.join(__dirname,'../..');
const prep=text=>{const res=C.interpret(text);return {res,det:R.detect(res),text}};
const gen=(x,ids,name='O003.TAP')=>R.generate(x.res,x.det,ids,{name,sha:'0'.repeat(64)});
const range=(a,b)=>Array.from({length:b-a+1},(_,i)=>a+i);
const ok=g=>assert.equal(g.ok,true,g.blocked.join(' | '));
const linesOf=g=>g.text.split('\r\n');
// Candidato interpretado: cortes (X, Y, Z, F, S, T) = cortes das cavidades escolhidas no original, na ordem.
function cutsMatch(x,g){
 const r2=C.interpret(g.text);assert.equal(r2.firstUncertainLine,null);
 const pick=(p,keep)=>{const a=[];for(let i=1;i<p.x.length;i++)if([1,2,4].includes(p.kind[i])&&keep(i))a.push(p.x[i],p.y[i],p.z[i],p.feed[i],p.rpm[i],p.tool[i]);return a};
 const sel=g.ids.map(id=>x.det.cavities[id-1]);
 assert.deepEqual(pick(r2.points,()=>true),pick(x.res.points,i=>sel.some(c=>i>=c.points[0]&&i<=c.points[1])),'cortes idênticos ao original');
}
// Cada cavidade escolhida aparece com o texto original (do 1º corte ao fim da cavidade).
function blocksIntact(x,g){const L=linesOf(g);for(const id of g.ids){const c=x.det.cavities[id-1];const a=c.lines.firstCut,b=c.lines.end;const at=L.indexOf(x.res.lines[a]);assert.ok(at>0,'cavidade '+id);assert.deepEqual(L.slice(at,at+b-a+1),x.res.lines.slice(a,b+1),'blocos da cavidade '+id+' intactos')}}
const footerText=x=>x.res.lines.slice(x.det.footer);

// 1. Sintético com a forma do O003 de 07/12: 12 cavidades, cavidade 6 em N11335 e 8 em N16003.
const base=prep(sinteticoRetomada());
{
 const cav=base.det.cavities;
 assert.equal(cav.length,12,'12 cavidades');assert.deepEqual(cav.map(c=>c.id),range(1,12));
 assert.equal(cav[5].n.entry,11335);assert.equal(cav[5].n.firstCut,11337);assert.equal(cav[7].n.entry,16003);
 for(let k=1;k<12;k++)assert.equal(cav[k].lines.start,cav[k-1].lines.end+1,'faixas contíguas');
 assert.deepEqual([...new Set(cav.map(c=>Math.round(c.center[0])))].sort((a,b)=>a-b),[-275,-165,-55,55,165,275]);
 assert.ok(cav.every(c=>Math.abs(c.zMin+79.973)<1e-9&&c.tool===3));
}
const XY=prep(sinteticoRetomada({footer:'xyDepois'}));   // encerramento original com X/Y depois do G53 Z
const XYA=prep(sinteticoRetomada({footer:'xyAntes'}));   // X/Y ainda em Z10, antes do G53 Z
const LAT=prep(sinteticoRetomada({footer:'lateral'}));   // diagonal descendo depois do G53 Z
for(const x of [XY,XYA,LAT])assert.ok(x.det.footerXY.length,'encerramento com X/Y');

// 2. Cavidades 6 até 12 (termina na última): encerramento original preservado, inclusive X/Y.
for(const x of [base,XY,XYA]){
 const g=gen(x,range(6,12));ok(g);assert.equal(g.fileName,'O003_RETOMADA_C6-12.TAP');assert.equal(g.exit,'original');
 const L=linesOf(g);assert.deepEqual(L.slice(-footerText(x).length),footerText(x),'encerramento original copiado');
 const at=L.findIndex(l=>l.startsWith('N11335'));
 assert.equal(L.slice(at-3,at+4).join('\n'),'G17G21G40G80G90G94G54\nF4800\nS2000M3\nN11335G0X-87.65Y22.35\nG43G0Z10.H3D3\nM8\nN11336G0Z1.1');
 blocksIntact(x,g);cutsMatch(x,g);assert.equal(g.transitions.length,1);
 const a=x.det.cavities[5].lines.entry+1;assert.deepEqual(L.slice(at+3),x.res.lines.slice(a),'transições entre cavidades seguidas e encerramento = original');
}

// 3. Cavidades 8 até 12, com X/Y no encerramento original (caso da fábrica, início N16003).
for(const x of [XY,XYA]){
 const g=gen(x,range(8,12));ok(g);assert.equal(g.exit,'original');
 const L=linesOf(g);assert.ok(L.some(l=>l.startsWith('N16003')));assert.ok(!L.includes('G53G0Z0H0'),'sem subida extra: termina na última cavidade');
 assert.deepEqual(L.slice(-footerText(x).length),footerText(x));blocksIntact(x,g);cutsMatch(x,g);
}

// 4. Somente a cavidade 8 (termina no meio): saída reconstruída com o G53 do próprio programa antes do encerramento.
for(const x of [base,XY,XYA]){
 const g=gen(x,[8]);ok(g);assert.equal(g.exit,'reconstruida');assert.equal(g.fileName,'O003_RETOMADA_C8.TAP');
 assert.deepEqual(linesOf(g).slice(-footerText(x).length-1),['G53G0Z0H0',...footerText(x)],'sobe em Z de máquina e depois o encerramento original');
 assert.match(g.notes.join(' '),/termina na cavidade 8/);blocksIntact(x,g);cutsMatch(x,g);
}

// 5. Cavidades 2, 5 e 9 (alternadas): transições reconstruídas e saída reconstruída.
{
 const g=gen(XY,[9,2,5]);ok(g);assert.deepEqual(g.ids,[2,5,9]);assert.equal(g.fileName,'O003_RETOMADA_C2_5_9.TAP');
 assert.equal(g.transitions.length,3);assert.equal(g.exit,'reconstruida');
 assert.equal((g.text.match(/^G53G0Z0H0$/gm)||[]).length,3,'sobe antes da 5, antes da 9 e antes do encerramento');
 blocksIntact(XY,g);cutsMatch(XY,g);
 const mix=gen(XY,[1,2,3,7,8]);ok(mix);assert.equal(mix.fileName,'O003_RETOMADA_C1-3_7-8.TAP');assert.equal(mix.transitions.length,1);cutsMatch(XY,mix);
}

// 6. Somente a última cavidade.
for(const x of [base,XY]){const g=gen(x,[12]);ok(g);assert.equal(g.exit,'original');assert.deepEqual(linesOf(g).slice(-footerText(x).length),footerText(x));cutsMatch(x,g)}

// 7. Todas as cavidades: o candidato é o original mais os comentários de identificação.
for(const x of [base,XY]){const g=gen(x,range(1,12));ok(g);assert.equal(g.transitions.length,0);
 assert.equal(linesOf(g).filter(l=>!(l.startsWith('(')&&!x.res.lines.includes(l))).join('\r\n'),x.res.lines.join('\r\n'))}

// 8. Encerramento com estado modal divergente: T5 pré-selecionado na cavidade 7 (fora da seleção 12).
{
 const t=sinteticoRetomada({footer:'xyDepois'}).split('\r\n');const i=t.findIndex(l=>l.startsWith('N13700G'));t.splice(i,0,'N13700T5');
 const x=prep(t.join('\r\n'));const g=gen(x,[12]);
 assert.equal(g.exit,'reconstruida','estado diferente antes do encerramento: não copia a saída como se fosse equivalente');
 assert.match(g.notes.join(' '),/estado difere do original \(selTool\)/);ok(g);
 assert.deepEqual(linesOf(g).slice(-footerText(x).length-1),['G53G0Z0H0',...footerText(x)]);cutsMatch(x,g);
 assert.equal(gen(x,range(7,12)).exit,'original','com a cavidade 7 o estado é o do original');
}

// 9. Encerramento com movimento lateral sem retração verificável: candidato existe, exportação bloqueada, linha apontada.
{
 const g=gen(LAT,[8]);
 assert.equal(g.candidate,true,'candidato disponível para análise e simulação');assert.equal(g.exportable,false);assert.equal(g.ok,false);
 const it=g.issues.find(i=>/Encerramento: movimento lateral sem retração verificável/.test(i.msg));assert.ok(it,g.blocked.join(' | '));
 assert.equal(linesOf(g)[it.line-1],'N27014G0X0.Y0.Z50.','aponta o bloco problemático do candidato');
 ok(gen(LAT,range(8,12))); // terminando na última, é o encerramento do original a partir da mesma posição
}

// 10. O003 histórico do repositório: 12 cavidades; N11335 fica dentro da cavidade 2.
{
 const x=prep(fs.readFileSync(path.join(root,'data/cnc/originals/O003.TAP'),'latin1'));const cav=x.det.cavities;
 assert.deepEqual(cav.map(c=>c.n.entry),[14,10812,21683,32437,42862,53517,64056,74510,85164,95700,106451,117322]);
 assert.ok(cav[1].n.entry<11335&&cav[1].n.end>11335);
 const g=gen(x,range(6,12));ok(g);assert.ok(g.text.includes('\r\nN53517G0X26.05Y-153.527\r\nG43G0Z10.H3D3\r\nM8\r\nN53518G0Z1.107\r\n'));
 ok(gen(x,[8]));
}

// 11. Pendências: candidato quando dá para montar (com a linha do problema); sem candidato quando montar exigiria inventar.
{
 const mutate=fn=>prep(fn(sinteticoRetomada().split('\r\n')).join('\r\n'));
 const lineOf=(lines,n)=>{const i=lines.findIndex(l=>new RegExp('^N'+n+'\\D').test(l));assert.ok(i>=0,'N'+n);return i};
 const soft=(g,re)=>{assert.equal(g.candidate,true);assert.equal(g.exportable,false);assert.match(g.blocked.join(' '),re);assert.ok(g.issues.some(i=>re.test(i.msg)&&i.line),'pendência aponta linha do candidato');return g};
 let x=mutate(l=>{const i=lineOf(l,11400);l[i]+='M32';return l});let g=soft(gen(x,[6]),/Código não interpretado/);
 assert.ok(linesOf(g)[g.issues.find(i=>/Código não/.test(i.msg)).line-1].endsWith('M32'),'linha apontada é a do M32');
 x=mutate(l=>{const i=lineOf(l,20500);l[i]+='M32';return l});ok(gen(x,[6]));
 x=mutate(l=>{const i=lineOf(l,9100);l[i]=l[i].replace('G1','G41D3G1');return l});soft(gen(x,[6]),/compensação de raio G41/);
 x=mutate(l=>{const i=lineOf(l,11);l[i]='N11G54G52X1.';return l});soft(gen(x,[6]),/G52/);
 x=mutate(l=>{const i=lineOf(l,11334);l.splice(i+1,0,'N11334T4M6');return l});soft(gen(x,[6]),/ferramenta T4/);
 x=mutate(l=>{for(const n of [11334,9073]){const i=lineOf(l,n);l[i]=l[i].replace(/Z[\d.]+$/,'Z0.5')}return l});soft(gen(x,[6]),/abaixo do corte mais alto/);
 x=mutate(l=>{l.splice(lineOf(l,27013),0,'N27012M98P9999');return l});g=gen(x,[6]);assert.equal(g.candidate,false);assert.match(g.blocked.join(' '),/desvio de fluxo ou subprograma/);
 x=mutate(l=>l.map(s=>s.replace('G43G0Z10.H#1D#1','G0Z10.')));g=gen(x,[6]);assert.equal(g.candidate,false);assert.match(g.blocked.join(' '),/G43/);
 x=mutate(l=>l.map(s=>s.replace('G53G0Z0H0','G0Z200.')));g=gen(x,[2,5]);assert.equal(g.candidate,false);assert.match(g.blocked.join(' '),/G53/);
 assert.equal(gen(base,[]).candidate,false);
 const good=gen(base,[6]);const bad=Object.assign({},good,{text:good.text.replace(/\r\nN11400G1X[-\d.]+/,'\r\nN11400G1X0.')});
 const v=R.verify(base.res,base.det,[base.det.cavities[5]],bad);assert.equal(v.ok,false);assert.match(v.problems.map(p=>p.msg).join(' '),/Movimento diferente na linha/);
 const low=Object.assign({},good,{text:good.text.replace('G43G0Z10.H3D3','G43G0Z0.5H3D3')});assert.equal(R.verify(base.res,base.det,[base.det.cavities[5]],low).ok,false);
}

// 12. Caso real (O003 de 07/12/2026): só com o arquivo local, nunca publicado.
{
 const dir=path.join(root,'data/cnc/privados');
 const candidates=[process.env.COLUMBIA_O003_REAL,...(fs.existsSync(dir)?fs.readdirSync(dir).map(f=>path.join(dir,f)):[])].filter(f=>f&&fs.existsSync(f)&&fs.statSync(f).isFile());
 const real=candidates.find(f=>{const t=fs.readFileSync(f,'latin1');return /(^|\n)\s*N11335\D/.test(t)&&/O0*3\D/.test(t.slice(0,200))});
 if(!real)console.log('  Caso real O003 (07/12/2026) pulado: arquivo não está nesta máquina (fica fora do repositório público).');
 else{
  const x=prep(fs.readFileSync(real,'latin1'));const cav=x.det.cavities;
  assert.equal(cav.length,12,'O003 real: 12 cavidades');
  assert.ok(cav[5].n.entry===11335||cav[5].n.firstCut===11335,'O003 real: cavidade 6 em N11335 (entrada N'+cav[5].n.entry+', 1º corte N'+cav[5].n.firstCut+')');
  for(const ids of [range(6,12),range(8,12),[8],[2,5,9],[12],range(1,12)])ok(gen(x,ids,path.basename(real)));
  console.log('  Caso real O003: cavidade 6 N'+cav[5].n.entry+', cavidade 8 N'+cav[7].n.entry+'; seleções obrigatórias liberadas.');
 }
}
console.log('Retomada por cavidade: ok');
