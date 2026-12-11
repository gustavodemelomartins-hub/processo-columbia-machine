const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto');
const C=require('../../app/simulador/fanuc_interpreter.js'),R=require('../../app/simulador/cavity_resume.js'),G=require('../../app/simulador/geometry_inference.js');
const bytes=fs.readFileSync('data/cnc/originals/O007.TAP'),res=C.interpret(bytes.toString('latin1'));res.resume=R.detect(res);
const DATA=JSON.parse(fs.readFileSync('data/derived/project_data.json','utf8')),CAVITY_DATA=JSON.parse(fs.readFileSync('data/derived/cavity_data.json','utf8'));
const tools=Object.fromEntries(res.camTools.map(t=>[t.t,{diameter:t.diameter,tipRadius:t.tipRadius}]));
const source=fs.readFileSync('app/simulador/sim_panels.js','utf8'),a=source.indexOf('function prepareCavities(){'),b=source.indexOf('// Cavidades físicas →',a);
const F=fs.existsSync('app/simulador/physical_cavities.js')?require('../../app/simulador/physical_cavities.js'):null;
function prepare(known){const P={res};vm.runInNewContext(source.slice(a,b)+';prepareCavities();',{P,settings:{tools},cur:{name:'O007.TAP',sha:crypto.createHash('sha256').update(bytes).digest('hex'),os:known?{name:'O007.TAP'}:null},CNCGeometry:G,CNCPhysical:F,DATA,CAVITY_DATA,PROCESS_CONFIG:JSON.parse(fs.readFileSync('data/process.json','utf8'))});return P;}
const P=prepare(true);
assert.equal(P.phys.length,12,'O007: doze cavidades físicas, não os168agrupamentos de furos/cantos');
assert.equal(P.processCavities,true);
assert.deepEqual(Array.from(P.phys,c=>c.contourId),[6,7,8,5,2,1,3,4,9,10,11,12],'ordem real da primeira passagem de acabamento');
const ids=P.phys.flatMap(c=>Array.from(c.regions));assert.equal(ids.length,224);assert.equal(new Set(ids).size,224,'cada trecho de acabamento pertence a uma única cavidade');
assert.ok(ids.every(id=>res.resume.cavities[id-1].tool===6&&!res.resume.cavities[id-1].cycle),'furos T5/T6 fora da seleção piloto de acabamento');
assert.equal(P.physicalStats.cycleExcluded,168);assert.equal(P.physicalStats.ambiguous,0);
for(const c of P.phys){assert.deepEqual(Array.from(c.outline,q=>Array.from(q)),DATA.contours[c.contourId-1]);assert.ok(c.regions.length>=18);}
const pilotRegions=P.phys[0].regions;
const candidate=R.generate(res,res.resume,Array.from(pilotRegions),{name:'O007.TAP'});
assert.equal(candidate.candidate,true,'candidato pode ser analisado, mas não é validação');
assert.equal(candidate.exportable,false,'classificar12cavidades não libera a trocaT5→T6');
assert.ok(candidate.issues.some(x=>/ferramenta T6 diferente/.test(x.msg)));
const unknown=prepare(false);assert.ok(unknown.phys.length>12,'nome O007 não basta sem vínculo SHA/cadastro');
// Uma conclusão fora da ordem de primeira visita deve marcar a cavidade concluída, não a primeira da lista.
const completionSource=source.slice(source.indexOf('function simDoneIds()'),source.indexOf('function selectionCutMin'));
const done=vm.runInNewContext(completionSource+';[...simDoneIds()];',{P:{ownCav:[{id:1,endPt:3},{id:2,endPt:1}],t:[0,1,2,3],time:1,idMap:[6,9]},simDoneCount:()=>1});
assert.deepEqual(Array.from(done),[9]);
console.log('O007:12cavidades,224trechosT6,168ciclosfora e conclusão multipasse:OK');

// A ordem do ultimo repasse difere da primeira visita: mapear por contorno.
const D=require('../../app/simulador/inprocess_demo.js');const demo=D.generate(bytes.toString('latin1'),DATA.contours,[2,6],{sha:crypto.createHash('sha256').update(bytes).digest('hex')});assert.equal(demo.candidate,true);
const child=C.interpret(demo.text);child.resume=R.detect(child);const childP={res:child};vm.runInNewContext(source.slice(a,b)+';prepareCavities();',{P:childP,settings:{tools},cur:{parent:{os:{name:'O007.TAP'},cavGeo:P.phys},ids:[2,6]},CNCGeometry:G,CNCPhysical:F,DATA,CAVITY_DATA,PROCESS_CONFIG:JSON.parse(fs.readFileSync('data/process.json','utf8'))});assert.deepEqual(Array.from(childP.idMap),[6,2],'Conclusao conserva IDs fisicos na ordem do repasse');
