// Processos (engenharia → operador): leitura do TAP, tipo de operação, setups da OS 10-713 como biblioteca, pendências.
// Só programas sintéticos: desenho e programas reais de outras peças nunca entram no repositório.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const D=require('../../app/engenharia/process_domain.js'),S=require('../../app/engenharia/process_store.js');
const {desbaste,furacao}=require('../fixtures/processos/sinteticos.cjs');
const root=path.join(__dirname,'../..');const cfg=JSON.parse(fs.readFileSync(path.join(root,'data/process.json'),'utf8')),data=JSON.parse(fs.readFileSync(path.join(root,'data/derived/project_data.json'),'utf8'));

// 1. Leitura: cabeçalho do CAM, ferramenta, rotação, avanço, Z mínimo, G05.
const a=D.readTap(desbaste(),'O0099.TAP');
assert.equal(a.number,99);assert.equal(a.header.estimatedSeconds,41*60);assert.deepEqual(a.toolTable.map(t=>[t.t,t.diameter,t.tipRadius]),[[3,32,3]]);
assert.equal(a.tools.length,1);assert.deepEqual(a.tools[0].rpm,[2000]);assert.deepEqual(a.tools[0].feeds,[4800]);assert.equal(a.tools[0].zMin,-79.973);
assert.equal(a.g05,true);assert.equal(a.type.primary,'Desbaste');assert.equal(a.comp,false);assert.deepEqual(a.divergences,[]);
// 2. Furação + rosca: ciclos, avanço por rotação, M01 e divergência entre nome do percurso e broca (sem corrigir o programa).
const f=D.readTap(furacao('O0098'),'O0098.TAP');
assert.equal(f.type.primary,'Furação');assert.deepEqual(f.type.all,['Furação','Rosca']);assert.equal(f.cycles.G83,1);assert.equal(f.cycles.G84,1);
assert.deepEqual(f.tools.find(t=>t.t===9).feedsPerRev,[1.5]);assert.equal(f.m01,1);assert.equal(f.m01Line,28);
assert.equal(f.divergences.length,1);assert.equal(f.divergences[0].tool,7);assert.equal(f.divergences[0].pathDiameter,20);assert.match(f.divergences[0].message,/não foi alterado/);
assert.equal(f.paths[1].tool,9,'percurso ligado à ferramenta ativa');
// 3. Biblioteca: setups do processo de referência, sem alterar o cadastro.
const before=JSON.stringify(cfg);const lib=D.referenceLibrary(cfg,data);assert.equal(JSON.stringify(cfg),before);
assert.ok(lib.length>=20);const ref3=lib.find(r=>r.program==='O003.TAP');assert.equal(ref3.type,'Desbaste');assert.equal(ref3.machineId,'mini-portal');
// 4. Correspondência por tipo, ferramenta, Ø, percurso e máquina; nunca pelo número do programa.
const m=D.matchSetup(a,lib,'portal-2');assert.equal(m.level,'compativel');assert.equal(m.ref.program,'O003.TAP');assert.ok(m.reasons.some(r=>/Máquina diferente/.test(r)));
const fake=D.readTap(furacao('O003'),'O003.TAP');const mf=D.matchSetup(fake,lib,'portal-2');assert.notEqual(mf.ref&&mf.ref.program,'O003.TAP','mesmo número não basta');
assert.equal(D.matchSetup(a,lib,'mini-portal').score,m.score+10,'mesma máquina soma');
// 5. Cópia do setup: tudo que depende da geometria fica a conferir; instruções de outro programa não vêm junto.
const s=D.setupFor(a,m);assert.ok(Object.values(s.checks).every(v=>v===null));assert.equal(s.refId,ref3.id);
assert.ok(s.instructions.every(t=>!/O003\.TAP/.test(t)||/executar O0099/.test(t)));assert.ok(s.instructions.some(t=>/executar O0099\.TAP/.test(t)));
assert.match(s.zero,/centro/);assert.match(s.facts.profundidade,/-79,973/);
const sf=D.setupFor(f,D.matchSetup(f,lib,'portal-2'));assert.ok(sf.instructions.some(t=>/M01 \(linha 28\)/.test(t)));
// 6. Programa que falta: só aviso.
assert.deepEqual(D.missingPrograms([{number:1},{number:2},{number:4},{number:5}]),[3]);assert.equal(D.progLabel(11),'O0011');assert.equal(D.progLabel(3),'O003');
assert.equal(D.duration(10*3600+21*60+52),'10h21min52s');
// 7. Pendências e liberação.
const prog=(name,info)=>({name,info,setup:D.setupFor(info,D.matchSetup(info,lib,'portal-2')),resolved:{}});
const proc={drawing:{name:'x'},machineId:'portal-2',programs:[prog('O001.TAP',Object.assign({},a,{number:1})),prog('O0098.TAP',Object.assign({},f,{number:3}))],inspections:[{program:'O0098.TAP',label:'Ponto',confirmed:null}]};
let pend=D.pending(proc);assert.ok(pend.some(x=>/O002 não recebido/.test(x.text)));assert.ok(pend.some(x=>x.area==='Engenharia'));assert.ok(pend.some(x=>x.area==='Inspeção'));assert.equal(D.canRelease(proc),false);
proc.programs=[proc.programs[0]];proc.programs[0].info=Object.assign({},a,{number:1});for(const k in proc.programs[0].setup.checks)proc.programs[0].setup.checks[k]={by:'teste',at:'2026-01-01'};proc.inspections[0].confirmed={by:'teste'};proc.inspections[0].program='O001.TAP';
assert.deepEqual(D.pending(proc),[]);assert.equal(D.canRelease(proc,{stopsNeedValidation:'validar'}),false,'parada sem validação física bloqueia a liberação');
// 8. Pacote: bytes idênticos na volta.
const bytes=new Uint8Array([0,1,2,250,255,13,10]);const pk=S.toPackage({id:'x',programs:[{name:'a',bytes}],drawing:{name:'d',bytes}});
assert.match(pk.aviso,/não publicar/);const back=S.fromPackage(JSON.parse(JSON.stringify(pk)));assert.deepEqual([...back.programs[0].bytes],[...bytes]);assert.throws(()=>S.fromPackage({}));
console.log('Processos (domínio): leitura, biblioteca, correspondência, pendências e pacote conferidos.');
