// Simulador CNC: interpretador FANUC e reconstrução geométrica.
// Resultados esperados escritos aqui (não "o que o motor antigo fizer").
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
const C=require('../../app/simulador/fanuc_interpreter.js');
const G=require('../../app/simulador/geometry_inference.js');
const root=path.join(__dirname,'../..');
const run=(src,opt)=>C.interpret(src,opt);
const last=r=>{const p=r.points,n=p.x.length-1;return [p.x[n],p.y[n],p.z[n]]};
const near=(a,b,t=1e-6)=>assert.ok(a.every((v,i)=>Math.abs(v-b[i])<=t),JSON.stringify(a)+' ≠ '+JSON.stringify(b));
const codes=r=>r.diagnostics.map(d=>d.code);

// Linear absoluto e incremental; posição inicial desconhecida (NaN) até o primeiro movimento absoluto.
let r=run('G90G54\nG0X10Y5Z2\nG1Z-1F100\nG91G1X5Y-5\nM30');
near(last(r),[15,0,-1]);assert.ok(Number.isNaN(r.points.x[0]));assert.equal(r.firstUncertainLine,null);
// Polegada → mm
near(last(run('G20G90G0X1Y2Z0.5\nM30')),[25.4,50.8,12.7]);

// Arcos: I/J, R curto e longo, círculo completo, helicoidal, plano G18.
r=run('G90G0X0Y0Z0\nG2X10Y0I5J0F100\nM30');near(last(r),[10,0,0]);
{const p=r.points;let maxY=-1;for(let i=0;i<p.y.length;i++)if(Number.isFinite(p.y[i]))maxY=Math.max(maxY,p.y[i]);assert.ok(Math.abs(maxY-5)<0.02,'G2 de (0,0) a (10,0) com centro (5,0) passa por Y+5')}
r=run('G90G0X0Y0Z0\nG3X10Y0R5F100\nM30');{const p=r.points;let minY=1;for(let i=0;i<p.y.length;i++)if(Number.isFinite(p.y[i]))minY=Math.min(minY,p.y[i]);assert.ok(Math.abs(minY+5)<0.02,'G3 R5 passa por Y−5')}
r=run('G90G0X0Y0Z0\nG2X10Y0R-5F100\nM30');assert.equal(r.firstUncertainLine,null);
r=run('G90G0X10Y0Z0\nG3X10Y0I-10J0F100\nM30');{const p=r.points;let minX=99;for(let i=0;i<p.x.length;i++)if(Number.isFinite(p.x[i]))minX=Math.min(minX,p.x[i]);assert.ok(Math.abs(minX+10)<0.02,'círculo completo')}
r=run('G90G0X10Y0Z0\nG3X10Y0Z-6I-10J0F100\nM30');near(last(r),[10,0,-6]);{const p=r.points,m=(p.x.length>>1);assert.ok(p.z[m]<-2&&p.z[m]>-4,'helicoidal: Z varia ao longo do arco')}
r=run('G90G18G0X0Y0Z0\nG2X10Z0I5K0F100\nM30');near(last(r),[10,0,0]);{const p=r.points;let any=false;for(let i=0;i<p.z.length;i++)if(Math.abs(p.z[i])>4)any=true;assert.ok(any,'G18 move em XZ')}
r=run('G90G0X0Y0Z0\nG2X10Y0R2F100\nM30');assert.ok(codes(r).includes('ARCO_INVALIDO'));assert.equal(r.firstUncertainLine,2);

// Ciclos fixos: G81 G98/G99, repetição modal, G83 com picadas, G84 com G95.
r=run('G90G0X0Y0Z50\nG81G98X10Y0Z-20R2F100\nX20\nG80\nM30');
{const p=r.points;const zs=[...p.z].filter(Number.isFinite);assert.equal(Math.min(...zs),-20);near(last(r),[20,0,50])}
r=run('G90G0X0Y0Z50\nG99G81X10Y0Z-20R2F100\nM30');near(last(r),[10,0,2]);
r=run('G90G0X0Y0Z50\nG83G98X0Y0Z-10R1Q4F100\nM30');{const p=r.points;let feeds=0;for(let i=0;i<p.kind.length;i++)if(p.kind[i]===4)feeds++;assert.equal(feeds,3,'R1 até Z−10 com Q4: picadas a −3, −7 e −10');}
r=run('G90G0X0Y0Z50S500M3\nG95G84G98X0Y0Z-10R1F2.309\nG80G94\nM30');assert.equal(r.firstUncertainLine,null);assert.ok(Math.abs(r.points.feed[r.points.feed.length-2]-2.309*500)<1e-3,'G95: avanço efetivo = F × S');

// Macro B: variáveis, expressões, WHILE, IF GOTO.
r=run('#1=12\nT#1M6\nG90G0X[#1*2]Y0Z0\n#100=3\nWHILE[#100GT0]DO1\nG91G1X1F100\n#100=#100-1\nEND1\nG90\nIF[#1EQ12]GOTO20\nG0X999\nN20G0Y7\nM30');
near(last(r),[27,7,0]);assert.equal(r.points.tool[r.points.tool.length-1],12);

// Subprograma no mesmo arquivo; subprograma ausente interrompe sem inventar.
r=run('O1\nG90G0X0Y0Z0\nM98P100L2\nM30\nO100\nG91G1X1F100\nM99');near(last(r),[2,0,0]);
r=run('G90G0X0Y0Z0\nM98P7777\nG0X50\nM30');assert.ok(codes(r).includes('SUBPROGRAMA_AUSENTE'));near(last(r),[0,0,0]);

// Casos documentados (não exigir concordância cega com o motor anterior).
// GG53 (O009): palavra malformada → sinalizada, sem movimento, estado deixa de ser confirmado.
r=run('G90G54G0X0Y0Z10\nGG53G0Z150H0\nG0X5\nM30');assert.ok(codes(r).includes('PALAVRA_MALFORMADA'));near(last(r),[5,0,10]);assert.equal(r.firstUncertainLine,2);
// M32 (O001): função específica não cadastrada → sinalizada; não gera nem altera movimento.
r=run('G90G0X0Y0Z50\nM32\nG0Z2\nM30');assert.ok(codes(r).includes('M_NAO_INTERPRETADO'));near(last(r),[0,0,2]);assert.equal(r.firstUncertainLine,2);
// G41 sem valor real de D: percurso nominal, com aviso.
r=run('G90G0X0Y0Z0\nG41G1X10D3F100\nG40G1X20\nM30');assert.ok(codes(r).includes('RAIO_NAO_VERIFICADO'));near(last(r),[20,0,0]);
// G53: coordenadas de máquina não cadastradas → eixo desconhecido (NaN), nunca zero inventado.
r=run('G90G0X1Y2Z3\nG53G0Z0H0\nM30');{const z=last(r)[2];assert.ok(Number.isNaN(z))}
// Código G desconhecido e eixo rotativo: bloco ignorado.
r=run('G90G0X0Y0Z0\nG12.1\nG0X5\nM30');assert.ok(codes(r).includes('G_NAO_INTERPRETADO'));near(last(r),[5,0,0]);
r=run('G90G0X0Y0Z0\nG0X5A90\nM30');assert.ok(codes(r).includes('EIXO_NAO_SUPORTADO'));near(last(r),[0,0,0]);
// Salto de bloco "/": executado por padrão (chave desligada), pulado quando pedido.
near(last(run('G90G0X0Y0Z0\n/G0X9\nM30')),[9,0,0]);near(last(run('G90G0X0Y0Z0\n/G0X9\nM30',{blockSkip:true})),[0,0,0]);
// Estado modal por linha
r=run('G90G54G0X0Y0Z5\nG43H3Z2\nS2000M3\nG1Z-1F4800\nM30');{const k=r.modalKeys;const s=r.modalAt[3];assert.equal(s[k.indexOf('motion')],1);assert.equal(s[k.indexOf('F')],4800);assert.equal(s[k.indexOf('S')],2000);assert.equal(s[k.indexOf('H')],3);assert.equal(s[k.indexOf('lenComp')],43)}

// TAPs reais: tudo reconhecido, exceto os casos documentados.
const originals=path.join(root,'data/cnc/originals');
const expected={'O001.TAP':['M_NAO_INTERPRETADO'],'O009.TAP':['PALAVRA_MALFORMADA']};
for(const name of Object.keys(JSON.parse(fs.readFileSync(path.join(originals,'SHA256.json'))))){
 if(name==='O003.TAP')continue; // grande: coberto pelo oráculo e pelo teste de navegador
 const res=run(C.decodeBytes(fs.readFileSync(path.join(originals,name))));
 const errs=[...new Set(res.diagnostics.filter(d=>d.severity==='erro').map(d=>d.code))];
 assert.deepEqual(errs,expected[name]||[],name);
}
// Ferramentas do cabeçalho do CAM e Z mínimo (O004: T12 e T4).
r=run(C.decodeBytes(fs.readFileSync(path.join(originals,'O004.TAP'))));
assert.deepEqual(r.summary.tools.map(t=>t.t),[12,4]);assert.deepEqual(r.camTools.map(t=>t.t).sort((a,b)=>a-b),[4,12]);

// Reconstrução geométrica — caso sintético com a geometria informada para o O003 de 07/12/2026.
{
 const src=fs.readFileSync(path.join(root,'tests/fixtures/simulador/sintetico_12_cavidades.nc'),'utf8');const res=run(src);
 const tools={};for(const t of res.camTools)tools[t.t]=t;assert.deepEqual(tools[3].diameter,32);
 const g=G.infer(res,{tools});
 assert.equal(g.features.length,12);assert.ok(g.features.every(f=>f.type==='Cavidade (contorno)'));
 for(const f of g.features){assert.ok(Math.abs(f.envelope[0]-97.3)<0.05&&Math.abs(f.envelope[1]-197.3)<0.05,'envelope '+f.envelope);assert.equal(f.zMin,-79.973)}
 assert.equal(g.patterns.length,1);const p=g.patterns[0];
 assert.deepEqual(p.grid,[2,6]);assert.deepEqual(p.centersX,[-275,-165,-55,55,165,275]);assert.deepEqual(p.centersY,[105,-105]);assert.equal(p.pitchX,110);assert.equal(p.pitchY,210);
 assert.ok(g.centered);assert.ok(g.zTopCompatible);
 // A região interna não usinada fica marcada e não é afirmada como vazio do laser.
 assert.ok(g.features.every(f=>f.innerOpening&&/O TAP não decide/.test(f.innerNote)));
}
// Real: O001 é faceamento; O0011 são 10 furos em grade 2×5.
{
 const res=run(C.decodeBytes(fs.readFileSync(path.join(originals,'O001.TAP'))));const tools={};for(const t of res.camTools)tools[t.t]=t;
 assert.deepEqual(G.infer(res,{tools}).features.map(f=>f.type),['Faceamento']);
 const r2=run(C.decodeBytes(fs.readFileSync(path.join(originals,'O0011.TAP'))));const t2={};for(const t of r2.camTools)t2[t.t]=t;const g2=G.infer(r2,{tools:t2});
 assert.equal(g2.holes.length,10);assert.deepEqual(g2.patterns[0].grid,[2,5]);assert.ok(g2.holes.every(h=>h.zMin===-46));
}
// Dexel: remoção com ferramenta de topo reto e tombamento preservando o material.
{
 const d=new G.Dexel(-10,-10,1,20,20,0,-20);const v=d.sweep(-5,0,-2,5,0,-2,2,0);
 assert.ok(Math.abs(v-(10*4+Math.PI*4)*2)<12,'volume ~ rasgo 10×4×2 + pontas: '+v);
 assert.equal(d.top[10*20+10],-2);d.flip('X',20);assert.equal(d.bottom[(19-10)*20+10],-18,'após tombar, o rasgo vira o fundo');assert.equal(d.top[(19-10)*20+10],0);
}
// Material independente da velocidade: o mesmo alvo dá o mesmo dexel, em um passo, em fatias
// pequenas (play rápido) ou voltando por retomadas; cada segmento é varrido exatamente uma vez.
{
 const M=require('../../app/simulador/material_engine.js');
 const r=run(C.decodeBytes(fs.readFileSync(path.join(root,'data/cnc/originals/O002.TAP'))));const n=r.points.x.length;
 const tools={};for(const t of r.camTools)tools[t.t]={diameter:t.diameter,tipRadius:t.tipRadius};
 const nx=300,ny=150,cell=3.2,mk=()=>M.create({x0:-nx*cell/2,y0:-ny*cell/2,cell,nx,ny,top:new Float32Array(nx*ny),bottom:new Float32Array(nx*ny).fill(-20),points:r.points,tools});
 const a=mk();a.advanceTo(n-1);assert.equal(a.swept,n-1);assert.ok(a.removed>0);
 const b=mk();let k=0;while(b.done<n-1)b.advanceTo(b.done+1+(k++%37));assert.equal(b.hash(),a.hash(),'fatias pequenas = um passo');assert.equal(b.swept,n-1);
 const c=mk();c.advanceTo(n*.8);c.advanceTo(n*.15);c.advanceTo(n*.5);c.advanceTo(n-1);assert.equal(c.hash(),a.hash(),'voltar e avançar = um passo');assert.equal(c.swept,n-1);
 const d=mk();d.advanceTo(n*.4);const mid=d.hash();d.advanceTo(n-1);d.advanceTo(n*.4);assert.equal(d.hash(),mid,'voltar restaura o estado exato');
}
console.log('Interpretador FANUC e geometria: OK');
