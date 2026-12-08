// Oráculo de regressão: os 21 TAPs reais no interpretador do Simulador CNC × easy_gcode_plot (motor de referência).
// O motor de referência não é a verdade do FANUC físico: as divergências esperadas ficam listadas aqui, com o motivo.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),os=require('node:os'),{spawnSync}=require('node:child_process');
const C=require('../../app/simulador/fanuc_interpreter.js');
const root=path.join(__dirname,'../..');const out=path.join(os.tmpdir(),'columbia_oracle.json');
const py=spawnSync(process.env.PYTHON||'python',[path.join(root,'scripts/oracle_simulador.py'),out],{stdio:['ignore','ignore','inherit']});
assert.equal(py.status,0,'oráculo Python falhou');
const oracle=JSON.parse(fs.readFileSync(out,'utf8'));
// Linhas em que o resultado esperado é diferente do motor de referência, de propósito.
const EXPECTED_ONLY_REFERENCE={'O009.TAP':['10']}; // GG53: o motor aceita em silêncio; aqui é bloco não interpretado, sem movimento.
const summary={};
for(const [name,ref] of Object.entries(oracle)){
 const r=C.interpret(C.decodeBytes(fs.readFileSync(path.join(root,'data/cnc/originals',name))));
 const ends={};const p=r.points;for(let i=0;i<p.x.length;i++)if(p.block[i]>=0)ends[p.block[i]+1]=[p.x[i],p.y[i],p.z[i]];
 let same=0;const onlyRef=[];
 for(const [line,e] of Object.entries(ref.ends)){
  const m=ends[line];if(!m){onlyRef.push(line);continue}
  for(let k=0;k<3;k++){
   // NaN: eixo após G53 sem cadastro da máquina — o motor de referência coloca a máquina no zero da peça.
   if(Number.isNaN(m[k]))continue;
   assert.ok(Math.abs(m[k]-e[k])<=1e-3,`${name} linha ${line} eixo ${'XYZ'[k]}: ${m[k]} ≠ referência ${e[k]}`);
  }
  same++;
 }
 assert.deepEqual(onlyRef,EXPECTED_ONLY_REFERENCE[name]||[],name+': linhas com movimento só no motor de referência');
 summary[name]=same;
}
assert.equal(Object.keys(summary).length,21);
console.log('Oráculo: 21 TAPs, posições finais iguais ao motor de referência em',Object.values(summary).reduce((a,b)=>a+b),'linhas; divergência documentada: GG53 no O009.');
