const assert=require('node:assert/strict'),fs=require('node:fs');
const C=require('../../app/simulador/fanuc_interpreter.js'),R=require('../../app/simulador/cavity_resume.js'),F=require('../../app/simulador/physical_cavities.js'),D=require('../../app/simulador/inprocess_demo.js'),P=require('../../app/simulador/plan_domain.js');
const text=fs.readFileSync('data/cnc/originals/O007.TAP','latin1'),contours=JSON.parse(fs.readFileSync('data/derived/project_data.json')).contours;
const sha='f0ba11efbd524138fedf6317564790d91c2a649b3ab6d8ae8bddcd686f2ed673';
const orig=C.interpret(text),det=R.detect(orig),physical=F.group(orig,det.cavities,contours,6);
const cut=k=>k===1||k===2||k===4;
function cuts(res,regions){const out=[];for(const c of regions)for(let i=c.points[0];i<=c.points[1];i++)if(cut(res.points.kind[i]))out.push(['x','y','z','kind','tool','feed','rpm','comp'].map(k=>res.points[k][i]));return out;}
for(const ids of [...Array.from({length:12},(_,i)=>[i+1]),[1,3],[12,2,7],Array.from({length:12},(_,i)=>i+1)]){
 const result=D.generate(text,contours,ids,{sha});
 assert.equal(result.candidate,true,JSON.stringify(result.issues));assert.equal(result.exportable,false);assert.equal(result.demo,true);assert.equal(result.baseVerified,true);assert.equal(result.verify.ok,true);assert.deepEqual(result.issues,[]);
 assert.match(result.text,/DEMONSTRACAO - NAO USAR NA MAQUINA/);assert.match(result.text,/__RAIO 0,0 L1_G41/);assert.doesNotMatch(result.text,/G81|__RAIO 0,[12] L1_G41|#1=5/);
 const parsed=C.interpret(result.text),generatedRegions=R.detect(parsed).cavities;
 assert.ok(generatedRegions.every(c=>c.tool===6&&!c.cycle));
 const selected=new Set(physical.cavities.filter(c=>ids.includes(c.id)).flatMap(c=>c.regions));
 const expected=det.cavities.filter(c=>selected.has(c.id)&&c.lines.firstCut>=3593&&c.lines.lastCut<=5311);
 assert.deepEqual(cuts(parsed,generatedRegions),cuts(orig,expected),'cada corte selecionado vem do último passe original, na ordem original');
 assert.deepEqual(result.physIds,[...ids].sort((a,b)=>a-b));
 const reg=F.group(parsed,generatedRegions,contours,6);assert.deepEqual(reg.cavities.map(c=>c.contourId).sort((a,b)=>a-b),physical.cavities.filter(c=>ids.includes(c.id)).map(c=>c.contourId).sort((a,b)=>a-b));
}
const stop=D.generate(text,contours,[1],{sha,stopAfterLast:true}),stopped=C.interpret(stop.text),stopRegions=R.detect(stopped).cavities,stops=P.findStops(stopped.lines);
assert.equal(stops.length,1);assert.equal(stops[0].code,'M0');assert.equal(stops[0].line,stopRegions.at(-1).lines.end+2);assert.equal(stop.exportable,false);
const noStop=D.generate(text,contours,[1],{sha});assert.deepEqual(cuts(stopped,stopRegions),cuts(C.interpret(noStop.text),R.detect(C.interpret(noStop.text)).cavities));
for(const [source,geometry,ids,opt] of [[text.replace('__RAIO 0,0','__RAIO 0,9'),contours,[1],{sha}],[text,contours,[1],{}],[text,contours,[],{sha}],[text,contours,[13],{sha}],[text,contours,['1'],{sha}],[text,[],[1],{sha}],[text,Array(12).fill([]),[1],{sha}]]){const r=D.generate(source,geometry,ids,opt);assert.equal(r.candidate,false);assert.equal(r.exportable,false);assert.equal(r.text,'');assert.ok(r.issues.length);}
const tampered=contours.map(c=>c.map(q=>[q[0]+10000,q[1]+10000]));assert.equal(D.generate(text,tampered,[1],{sha}).candidate,false);
console.log('In-process O007: repasse0,0 T6,12seleções,cortes/modais conferidos,M0 e bloqueio de produção:OK');
