// Retomar usinagem: cavidades, seleção, programa gerado, equivalência e bloqueios.
// Programas reais não entram aqui além dos que já estão no repositório; o O003 real de 07/12/2026 roda só
// se existir localmente (COLUMBIA_O003_REAL ou data/cnc/privados/, fora do Git).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const C=require('../../app/simulador/fanuc_interpreter.js');
const R=require('../../app/simulador/cavity_resume.js');
const {sinteticoRetomada}=require('../fixtures/simulador/sintetico_retomada.cjs');
const root=path.join(__dirname,'../..');
const prep=text=>{const res=C.interpret(text);return {res,det:R.detect(res)}};
const gen=(x,ids,name='O003.TAP')=>R.generate(x.res,x.det,ids,{name,sha:'0'.repeat(64)});
const range=(a,b)=>Array.from({length:b-a+1},(_,i)=>a+i);

// 1. Sintético com a forma do O003 de 07/12: 12 cavidades, ordem de execução, faixas de blocos, cavidade 6 em N11335.
{
 const x=prep(sinteticoRetomada());const cav=x.det.cavities;
 assert.equal(cav.length,12,'12 cavidades');
 assert.deepEqual(cav.map(c=>c.id),range(1,12),'ordem de execução');
 assert.equal(cav[5].n.entry,11335,'cavidade 6 começa no bloco N11335');
 assert.equal(cav[5].n.firstCut,11337);
 for(let k=1;k<12;k++)assert.equal(cav[k].lines.start,cav[k-1].lines.end+1,'faixas contíguas, sem sobreposição');
 const cx=[...new Set(cav.map(c=>Math.round(c.center[0])))].sort((a,b)=>a-b),cy=[...new Set(cav.map(c=>Math.round(c.center[1])))].sort((a,b)=>a-b);
 assert.deepEqual(cx,[-275,-165,-55,55,165,275]);assert.deepEqual(cy,[-105,105]);
 assert.ok(cav.every(c=>Math.abs(c.zMin+79.973)<1e-9&&c.tool===3));
 // Retomar da cavidade 6 até o fim.
 const g=gen(x,range(6,12));
 assert.equal(g.ok,true,g.blocked.join(' | '));assert.equal(g.fileName,'O003_RETOMADA_C6-12.TAP','nome novo, original não é sobrescrito');
 const lines=g.text.split('\r\n');const src=x.res.lines;
 const at=lines.findIndex(l=>l.startsWith('N11335'));assert.ok(at>0,'bloco N11335 presente');
 // Cortes copiados linha a linha, do primeiro corte da cavidade 6 ao último da 12.
 const a=cav[5].lines.entry+1,b=cav[11].lines.end,ga=lines.indexOf(src[a]);assert.equal(ga,at+3);assert.deepEqual(lines.slice(ga,ga+(b-a+1)),src.slice(a,b+1),'movimentos originais intactos');
 // Entrada: só alturas do próprio programa (G43 Z10 H3 do original; Z10 = altura de chegada do original).
 const entry=lines.slice(lines.findIndex(l=>l.startsWith('(CONFERIR')),at+4).join('\n');
 assert.match(entry,/G17G21G40G80G90G94G54\nF4800\nS2000M3\nN11335G0X-87.65Y22.35\nG43G0Z10\.H3D3\nM8\nN11336G0Z1\.1/);
 assert.equal(g.verify.cutPoints,cav.slice(5).reduce((s,c)=>s+c.cutPoints,0),'todos os cortes das cavidades 6–12');
 assert.equal(g.transitions.length,1);
 // Equivalência: interpretar o gerado dá os mesmos pontos de corte (impressão digital) que o trecho do original.
 const r2=C.interpret(g.text);let n2=0;for(let i=0;i<r2.points.kind.length;i++)if([1,2,4].includes(r2.points.kind[i]))n2++;
 assert.equal(n2,g.verify.cutPoints);assert.equal(r2.firstUncertainLine,null);
 // Fim do programa copiado do original.
 assert.deepEqual(lines.slice(-5),src.slice(-5));
 // Cavidade única, intervalo e cavidades independentes.
 const one=gen(x,[6]);assert.equal(one.ok,true);assert.equal(one.fileName,'O003_RETOMADA_C6.TAP');
 const ind=gen(x,[9,2,5]);assert.equal(ind.ok,true,ind.blocked.join(' | '));assert.equal(ind.fileName,'O003_RETOMADA_C2_5_9.TAP');assert.deepEqual(ind.ids,[2,5,9],'ordem original preservada');
 assert.equal(ind.transitions.length,3);
 assert.equal((ind.text.match(/^G53G0Z0H0$/gm)||[]).length,2,'entre cavidades não seguidas sobe em Z de máquina com o bloco do programa');
 const mix=gen(x,[1,2,3,7,8]);assert.equal(mix.ok,true);assert.equal(mix.fileName,'O003_RETOMADA_C1-3_7-8.TAP');assert.equal(mix.transitions.length,1,'1–3 seguem o original; só a 7 tem transição');
 const all=gen(x,range(1,12));assert.equal(all.ok,true);assert.equal(all.text.split('\r\n').filter(l=>!l.startsWith('(')||src.includes(l)).join('\r\n'),src.join('\r\n'),'todas = original + comentários de identificação');
}

// 2. O003 histórico do repositório (127.982 blocos): 12 cavidades; N11335 fica dentro da cavidade 2.
{
 const text=fs.readFileSync(path.join(root,'data/cnc/originals/O003.TAP'),'latin1');const x=prep(text);const cav=x.det.cavities;
 assert.equal(cav.length,12);
 assert.deepEqual(cav.map(c=>c.n.entry),[14,10812,21683,32437,42862,53517,64056,74510,85164,95700,106451,117322]);
 const c2=cav[1];assert.ok(c2.n.entry<11335&&c2.n.end>11335,'N11335 pertence à cavidade 2 neste arquivo');
 const g=gen(x,range(6,12));assert.equal(g.ok,true,g.blocked.join(' | '));
 assert.ok(g.text.includes('\r\nN53517G0X26.05Y-153.527\r\nG43G0Z10.H3D3\r\nM8\r\nN53518G0Z1.107\r\n'));
 assert.equal(g.verify.cutPoints,cav.slice(5).reduce((s,c)=>s+c.cutPoints,0));
}

// 3. Bloqueios: nada é exportado quando a transição ou o estado não podem ser verificados.
{
 const base=sinteticoRetomada();const x0=prep(base);
 const mutate=(fn)=>prep(fn(base.split('\r\n')).join('\r\n'));
 const lineOf=(lines,n)=>{const i=lines.findIndex(l=>new RegExp('^N'+n+'\\D').test(l));assert.ok(i>=0,'N'+n+' no sintético');return i};
 // código desconhecido dentro de uma cavidade escolhida
 let x=mutate(l=>{const i=lineOf(l,11400);l[i]=l[i]+'M32';return l});let g=gen(x,[6]);
 assert.equal(g.ok,false);assert.match(g.blocked.join(' '),/Código não interpretado/);assert.equal(g.text,null,'sem texto para exportar');
 // ... mas numa cavidade posterior não escolhida e antes do fim, não bloqueia a retomada de cavidades anteriores
 x=mutate(l=>{const i=lineOf(l,20400);l[i]=l[i]+'M32';return l});assert.equal(gen(x,[6]).ok,true);
 // compensação de raio ativa na entrada
 x=mutate(l=>{const i=lineOf(l,9100);l[i]=l[i].replace('G1','G41D3G1');return l});g=gen(x,[6]);
 assert.equal(g.ok,false);assert.match(g.blocked.join(' '),/compensação de raio G41/);
 // subprograma / desvio
 x=mutate(l=>{l.splice(lineOf(l,27013),0,'N27012M98P9999');return l});assert.match(gen(x,[6]).blocked.join(' '),/desvio de fluxo ou subprograma/);
 // sem retorno em Z de máquina no programa
 x=mutate(l=>l.map(s=>s.replace('G53G0Z0H0','G0Z200.')));g=gen(x,[6]);assert.equal(g.ok,false);assert.match(g.blocked.join(' '),/G53/);
 // sem G43 (altura de aproximação não verificável)
 x=mutate(l=>l.map(s=>s.replace('G43G0Z10.H#1D#1','G0Z10.')));g=gen(x,[6]);assert.equal(g.ok,false);assert.match(g.blocked.join(' '),/G43/);
 // altura entre cavidades abaixo do corte mais alto
 x=mutate(l=>{for(let n of [11334,9073]){const i=lineOf(l,n);l[i]=l[i].replace(/Z[\d.]+$/,'Z0.5')}return l});g=gen(x,[6]);assert.equal(g.ok,false);assert.match(g.blocked.join(' '),/abaixo do corte mais alto/);
 // incremental / G52
 x=mutate(l=>{const i=lineOf(l,11);l[i]='N11G54G52X1.';return l});assert.match(gen(x,[6]).blocked.join(' '),/G52/);
 // fim do programa com XY
 x=mutate(l=>{const i=lineOf(l,27012);l[i]='N27012G0X0Y0';return l});assert.match(gen(x,[6]).blocked.join(' '),/fim do programa move X\/Y/);
 // troca de ferramenta antes da cavidade escolhida
 x=mutate(l=>{const i=lineOf(l,11334);l.splice(i+1,0,'N11334T4M6');return l});g=gen(x,[6]);assert.equal(g.ok,false);assert.match(g.blocked.join(' '),/ferramenta T4/);
 // seleção vazia
 assert.equal(gen(x0,[]).ok,false);
 // A verificação de equivalência pega adulteração do gerado.
 const good=gen(x0,[6]);const bad=Object.assign({},good,{text:good.text.replace(/\r\nN11400G1X[-\d.]+/,'\r\nN11400G1X0.')});
 const v=R.verify(x0.res,x0.det,[x0.det.cavities[5]],bad);assert.equal(v.ok,false);assert.match(v.problems.join(' '),/Movimento diferente na linha/);
 // Ponto de chegada fora da altura verificada também é recusado.
 const low=Object.assign({},good,{text:good.text.replace('G43G0Z10.H3D3','G43G0Z0.5H3D3')});
 assert.equal(R.verify(x0.res,x0.det,[x0.det.cavities[5]],low).ok,false);
}

// 4. Caso real pedido (O003 de 07/12/2026, cavidade 6 em N11335): só com o arquivo local, nunca publicado.
{
 const dir=path.join(root,'data/cnc/privados');
 const candidates=[process.env.COLUMBIA_O003_REAL,...(fs.existsSync(dir)?fs.readdirSync(dir).map(f=>path.join(dir,f)):[])].filter(f=>f&&fs.existsSync(f)&&fs.statSync(f).isFile());
 const real=candidates.find(f=>/(^|\n)\s*N11335\D/.test(fs.readFileSync(f,'latin1'))&&/O0*3\D/.test(fs.readFileSync(f,'latin1').slice(0,200)));
 if(!real)console.log('  Caso real O003 (07/12/2026) pulado: arquivo não está nesta máquina (fica fora do repositório público).');
 else{
  const x=prep(fs.readFileSync(real,'latin1'));const cav=x.det.cavities;
  assert.equal(cav.length,12,'O003 real: 12 cavidades');
  assert.ok(cav[5].n.entry===11335||cav[5].n.firstCut===11335,'O003 real: cavidade 6 começa em N11335 (entrada N'+cav[5].n.entry+', 1º corte N'+cav[5].n.firstCut+')');
  const g=gen(x,range(6,12),path.basename(real));assert.equal(g.ok,true,g.blocked.join(' | '));
  console.log('  Caso real O003: cavidade 6 entrada N'+cav[5].n.entry+', 1º corte N'+cav[5].n.firstCut+'; '+g.verify.cutPoints+' pontos de corte equivalentes.');
 }
}
console.log('Retomada por cavidade: ok');
