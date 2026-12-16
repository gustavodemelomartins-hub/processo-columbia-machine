/* Simulador CNC · Calibração in-process da cavidade piloto (acabamento).
 * Puro: sem DOM. Roda no Worker, na página e no Node (testes).
 * Aplica-se só aos programas cadastrados em data/process.json → calibration_plans (O005/T8 Ø25 e O007/T6 raios).
 * Regras:
 *  - Os passes de acabamento são os percursos do próprio programa (comentário "PERCURSO") com corte da ferramenta
 *    do plano fora de ciclo fixo. Ciclos de furação e outras ferramentas nunca entram.
 *  - Uma cavidade só é reconhecida quando TODOS os trechos de corte dessas estratégias caem, sem ambiguidade, dentro de
 *    um dos contornos do Processo, cada trecho pertence a uma única estratégia e cada estratégia passa por todas as
 *    cavidades. Proximidade ou numeração não bastam: faltou um trecho, bloqueia.
 *  - O programa gerado copia as linhas do original (cabeçalho, troca da ferramenta, trechos da cavidade em todas as
 *    estratégias, na ordem original, e encerramento) e usa o gerador da retomada (cavity_resume.js) para as transições.
 *  - Antes de liberar a exportação: reinterpretação do gerado e comparação ponto a ponto com o original
 *    (coordenadas, profundidades, G41/G42/G40, D, G43/H, S, F, refrigeração, estado modal, encerramento).
 *  - Exportado é sempre PROGRAMA DE TESTE: validação física na máquina; a simulação não certifica colisão.
 */
(function(root){
'use strict';
const node=typeof module!=='undefined'&&module.exports;
const C=node?require('./fanuc_interpreter.js'):root.CNCInterpreter;
const R=node?require('./cavity_resume.js'):root.CNCResume;
const F=node?require('./physical_cavities.js'):root.CNCPhysical;
const CUT=k=>k===1||k===2||k===4;
const same=(a,b)=>a===b||(Number.isNaN(a)&&Number.isNaN(b))||(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-9);
const PURPOSE={selecao:'CAVIDADES SELECIONADAS - TODOS OS PASSES DE ACABAMENTO',restantes:'CAVIDADES RESTANTES - TODOS OS PASSES DE ACABAMENTO',completo:'PILOTO COM PARADA M00 PARA INSPECAO E DEMAIS CAVIDADES',piloto:'CAVIDADE PILOTO',repasse:'REPASSE DA CAVIDADE PILOTO',demais:'DEMAIS CAVIDADES'};
const ascii=s=>String(s??'').normalize('NFD').replace(/[̀-ͯ]/g,'').toUpperCase().replace(/[^A-Z0-9 .,_/+-]/g,' ').replace(/\s+/g,' ').trim();
const hasM6=code=>/M0*6(?![\d.])/.test(code);

function strategiesOf(res){
 const out=[];res.lines.forEach((l,i)=>{const m=/\(\s*PERCURSO\s*-\s*([^)]*)\)/i.exec(l);if(m)out.push({name:m[1].replace(/^_+/,'').trim(),line:i})});
 out.forEach((s,k)=>s.end=k+1<out.length?out[k+1].line-1:res.lines.length-1);
 return out;
}
const strategyAt=(list,line)=>{let k=-1;for(let i=0;i<list.length;i++)if(list[i].line<=line)k=i;return k};
const modal=(res,line)=>{const s=res.modalAt[line];if(!s)return null;const o={};res.modalKeys.forEach((k,j)=>o[k]=s[j]);return o};

// Base = cabeçalho do programa + bloco da ferramenta do plano até o fim (sem as ferramentas anteriores).
// Os cortes da ferramenta na base são comparados com os do original, com o estado modal de cada bloco.
function buildBase(orig,lines,toolId){
 const codes=lines.map(R.codeOf),m6=[];
 codes.forEach((c,l)=>{if(hasM6(c))m6.push(l)});
 const own=m6.filter(l=>{const s=modal(orig,l);return s&&s.tool===toolId});
 if(own.length!==1)return {error:own.length?'A ferramenta T'+toolId+' é trocada mais de uma vez no programa: o recorte não é montado.':'Troca da ferramenta T'+toolId+' (M6) não encontrada no programa.'};
 if(m6.some(l=>l>own[0]))return {error:'Há outra troca de ferramenta depois da T'+toolId+': o recorte não é montado.'};
 const blockStart=m=>{for(let l=m-1;l>=0&&l>=m-8;l--){if(hasM6(codes[l]))break;if(/G0*53(?![\d.])/.test(codes[l])&&/Z/.test(codes[l]))return l}return -1};
 const first=blockStart(m6[0]),start=blockStart(own[0]);
 if(first<0||start<0)return {error:'Sem retorno em Z de máquina (G53) antes da troca de ferramenta: o cabeçalho não pode ser separado com segurança.'};
 const map=[];for(let l=0;l<first;l++)map.push(l);for(let l=start;l<lines.length;l++)map.push(l);
 return {text:map.map(l=>lines[l]).join('\n'),map,same:first===start,start};
}

// TAP aberto fora da OS: o programa é de acabamento quando uma única ferramenta corta com compensação de raio
// (G41/G42) fora de ciclo, nos percursos identificados (PERCURSO), e cada cavidade recebe todos os passes.
// Sem contornos cadastrados, cada lugar (cavidade ou canto) vem do 1º percurso e recebe os passes dos outros (CNCPhysical.groupByPasses).
function toolRadius(res,toolId){const t=(res.camTools||[]).find(x=>x.t===toolId);return t&&Number.isFinite(t.diameter)?t.diameter/2:0}
function compat(res,det){
 const no=why=>({ok:false,why});
 if(res.firstUncertainLine!==null)return no('código não interpretado na linha '+res.firstUncertainLine);
 if(!det.linear||det.flow.length)return no('desvio de fluxo ou subprograma');
 if(det.shifts.length)return no('G52, G92, G68, G91 ou G20 no programa');
 const strat=strategiesOf(res);if(!strat.length)return no('o programa não identifica os percursos (comentário PERCURSO)');
 const p=res.points,byTool=new Map();
 for(const c of det.cavities){if(c.cycle)continue;let comp=false;for(let i=Math.max(1,c.points[0]);i<=c.points[1]&&!comp;i++)if(CUT(p.kind[i])&&(p.comp[i]===41||p.comp[i]===42))comp=true;
  const t=byTool.get(c.tool)||{tool:c.tool,comp:false,regions:[]};t.comp=t.comp||comp;t.regions.push(c);byTool.set(c.tool,t)}
 const fin=[...byTool.values()].filter(t=>t.comp);
 if(!fin.length)return no('nenhum corte com compensação de raio (G41/G42): não é programa de acabamento');
 if(fin.length>1)return no('mais de uma ferramenta de acabamento (T'+fin.map(t=>t.tool).join(', T')+')');
 const toolId=fin[0].tool,radius=toolRadius(res,toolId);
 const g=F.groupByPasses(res,det.cavities,toolId,radius,c=>strategyAt(strat,c.lines.firstCut));
 if(g.stats.ambiguous)return no(g.stats.ambiguous+' trecho(s) da T'+toolId+' sem cavidade única');
 const finishing=strat.map((s,k)=>({name:s.name,k,regs:fin[0].regions.filter(c=>strategyAt(strat,c.lines.firstCut)===k)})).filter(s=>s.regs.length);
 if(fin[0].regions.some(c=>strategyAt(strat,c.lines.firstCut)!==strategyAt(strat,c.lines.lastCut)))return no('trecho de corte atravessa duas estratégias');
 const missing=g.cavities.filter(cv=>finishing.some(s=>!s.regs.some(r=>cv.regions.includes(r.id))));
 if(missing.length)return no('cavidade '+missing.slice(0,4).map(c=>c.id).join(', ')+' sem passe em alguma estratégia');
 return {ok:true,toolId,radius,strategies:finishing.map(s=>s.name),cavities:g.cavities};
}

function cutList(res,from,to,tool){const out=[];for(let i=Math.max(1,from);i<=to;i++)if(CUT(res.points.kind[i])&&(tool===undefined||res.points.tool[i]===tool))out.push(i);return out}

function analyze(text,opt={}){
 const issues=[];const fail=msg=>({ok:false,issues:[msg],cavities:[],strategies:[]});
 // opt.auto: TAP aberto (sem plano da OS): ferramenta e cavidades vêm do próprio programa (compat).
 const auto=!!opt.auto;
 if(!opt.sha||!/^[0-9a-f]{64}$/i.test(opt.sha))return fail(auto?'Programa sem SHA-256 conferido.':'Programa sem SHA-256 conferido: a calibração só vale para o original da OS.');
 if(opt.expectedSha&&opt.expectedSha!==opt.sha)return fail('O SHA-256 do programa não é o do original cadastrado.');
 const contours=auto?null:opt.contours;
 if(!auto&&(!Array.isArray(contours)||contours.length<1||contours.some(poly=>!Array.isArray(poly)||poly.length<3)))return fail('Contornos das cavidades do Processo indisponíveis.');
 const source=String(text).replace(/\r\n?/g,'\n').replace(/\n+$/,''),lines=source.split('\n');
 const orig=C.interpret(source);
 let toolId=Number(opt.toolId);
 if(auto){const k=compat(orig,R.detect(orig));if(!k.ok)return fail('In-Process indisponível: '+k.why+'.');if(Number.isInteger(toolId)&&toolId!==k.toolId)return fail('Ferramenta de acabamento do programa (T'+k.toolId+') diferente da pedida.');toolId=k.toolId}
 if(!Number.isInteger(toolId))return fail('Plano de calibração sem ferramenta cadastrada.');
 const radius=toolRadius(orig,toolId);
 const groupOf=(res,regs)=>{if(!auto)return F.group(res,regs,contours,toolId);const st=strategiesOf(res);return F.groupByPasses(res,regs,toolId,radius,c=>strategyAt(st,c.lines.firstCut))};
 if(orig.firstUncertainLine!==null)return fail('O programa tem código não interpretado (linha '+orig.firstUncertainLine+'): estado CNC não confirmado.');
 const det=R.detect(orig);
 if(!det.linear||det.flow.length)return fail('O programa tem desvio de fluxo ou subprograma: a ordem de execução não é linear.');
 if(det.shifts.length)return fail('G52, G92, G68, G91 ou G20 no programa (linha '+det.shifts.slice(0,4).join(', ')+'): deslocamento ou modo não reconstruído com segurança.');
 const strat=strategiesOf(orig);
 if(!strat.length)return fail('O programa não identifica as estratégias (comentários PERCURSO): os passes não podem ser provados.');
 // Trechos da ferramenta do plano
 const own=det.cavities.filter(c=>c.tool===toolId);
 const finishingRegions=own.filter(c=>!c.cycle),cycleRegions=own.filter(c=>c.cycle);
 if(!finishingRegions.length)return fail('Nenhum corte de contorno da T'+toolId+' no programa.');
 const crossing=finishingRegions.filter(c=>strategyAt(strat,c.lines.firstCut)!==strategyAt(strat,c.lines.lastCut));
 if(crossing.length)return fail('Trecho de corte atravessa duas estratégias (linha '+(crossing[0].lines.firstCut+1)+'): os passes não podem ser separados com segurança.');
 const strategies=strat.map((s,k)=>{
  const regs=own.filter(c=>strategyAt(strat,c.lines.firstCut)===k);
  return {index:k,name:s.name,line:s.line+1,end:s.end+1,tool:regs.length?toolId:null,regions:regs.length,cycle:regs.length>0&&regs.every(c=>c.cycle),finishing:regs.some(c=>!c.cycle)};
 });
 const finishing=strategies.filter(s=>s.finishing);
 // Cavidades físicas no original (mesma numeração do simulador: ordem da primeira passagem)
 const physical=groupOf(orig,finishingRegions);
 if(physical.stats.ambiguous)return fail(physical.stats.ambiguous+' trecho(s) de acabamento da T'+toolId+' não caem claramente dentro de um contorno de cavidade: a cavidade não pode ser reconstruída com segurança.');
 if(physical.stats.regionsMapped!==finishingRegions.length)return fail('Nem todos os trechos de acabamento foram atribuídos a uma cavidade.');
 if(!auto&&physical.cavities.length!==contours.length)return fail('O programa passa por '+physical.cavities.length+' das '+contours.length+' cavidades do Processo.');
 // Base (só a ferramenta do plano) e equivalência com o original
 const B=buildBase(orig,lines,toolId);if(B.error)return fail(B.error);
 const base=C.interpret(B.text);
 if(base.firstUncertainLine!==null)return fail('O recorte da ferramenta tem código não interpretado.');
 const baseDet=R.detect(base);
 const expPts=cutList(orig,1,orig.points.x.length-1,toolId),basePts=cutList(base,1,base.points.x.length-1,toolId);
 if(expPts.length!==basePts.length)return fail('O recorte da T'+toolId+' não preserva todos os cortes do original.');
 const fields=['x','y','z','kind','tool','feed','rpm','comp'];
 for(let n=0;n<expPts.length;n++){
  const a=expPts[n],b=basePts[n];
  if(fields.some(k=>!same(orig.points[k][a],base.points[k][b]))||['x','y','z'].some(k=>!same(orig.points[k][a-1],base.points[k][b-1])))return fail('Um corte do recorte da T'+toolId+' diverge do original (linha '+(orig.points.block[a]+1)+').');
  const sa=orig.modalAt[orig.points.block[a]],sb=base.modalAt[base.points.block[b]];
  if(sa.some((v,k)=>!same(v??NaN,sb[k]??NaN)))return fail('O estado modal do recorte da T'+toolId+' diverge do original (linha '+(orig.points.block[a]+1)+').');
 }
 const baseStrat=strategiesOf(base);
 const baseFinishing=baseDet.cavities.filter(c=>c.tool===toolId&&!c.cycle);
 const grouped=groupOf(base,baseFinishing);
 if(grouped.stats.ambiguous||grouped.stats.regionsMapped!==baseFinishing.length||grouped.cavities.length!==physical.cavities.length)return fail('O recorte da T'+toolId+' não corresponde às cavidades do original.');
 const byContour=new Map(grouped.cavities.map(c=>[c.contourId,c]));
 const cavities=physical.cavities.map(pc=>{
  const g=byContour.get(pc.contourId);
  const per=finishing.map(fs=>{
   const idx=baseStrat.findIndex(s=>B.map[s.line]===strat[fs.index].line);
   const regs=g.regions.map(id=>baseDet.cavities[id-1]).filter(r=>strategyAt(baseStrat,r.lines.firstCut)===idx);
   let pts=0,zMin=Infinity;for(const r of regs)for(const i of cutList(base,r.points[0],r.points[1])){pts++;if(Number.isFinite(base.points.z[i]))zMin=Math.min(zMin,base.points.z[i])}
   return {strategy:fs.name,regions:regs.length,cutPoints:pts,zMin:Number.isFinite(zMin)?zMin:null};
  });
  return {id:pc.id,contourId:pc.contourId,center:pc.center,bbox:pc.bbox,regions:g.regions.slice(),perStrategy:per,complete:per.every(p=>p.regions>0&&p.cutPoints>0)};
 });
 const incomplete=cavities.filter(c=>!c.complete);
 if(incomplete.length)return fail('Cavidade '+incomplete.map(c=>c.id).join(', ')+' sem trecho em alguma estratégia de acabamento: os passes não podem ser provados.');
 const excluded=strategies.filter(s=>s.cycle).map(s=>({name:s.name,why:'ciclo fixo de furação com a T'+toolId+' (não é passe de acabamento)'}));
 return {ok:true,issues,program:opt.program||null,toolId,strategies,finishing:finishing.map(s=>({name:s.name,line:s.line})),excluded,cavities,
  base:{sameAsOriginal:B.same,toolBlockLine:B.start+1,cutPoints:basePts.length},_:{orig,det,base,baseDet,baseLines:B.text.split('\n'),baseMap:B.map,baseStrat,lines}};
}

function fileName(program,purpose,ids,attempt){
 const base=String(program||'PROGRAMA').replace(/\.[^.]+$/,'');
 if(purpose==='selecao')return base+'_INPROCESS_C'+R.rangeLabel(ids).join('_')+(attempt>1?'_T'+attempt:'')+'.TAP';
 if(purpose==='restantes')return base+'_INPROCESS_RESTANTES_C'+R.rangeLabel(ids).join('_')+'.TAP';
 if(purpose==='completo')return base+'_INPROCESS_PILOTO_C'+ids[0]+'_M00.TAP';
 return base+'_CALIB_'+(purpose==='demais'?'DEMAIS':purpose==='repasse'?'REPASSE':'PILOTO')+'_C'+R.rangeLabel(ids).join('_')+(purpose==='repasse'&&attempt>1?'_T'+attempt:'')+'.TAP';
}

// Resultado: {candidate, exportable, text, fileName, checks:[{id,label,ok,detail}], blocked:[...], ...}
function generate(text,opt={}){
 const purpose=opt.purpose;const fail=msg=>({ok:false,candidate:false,exportable:false,test:true,purpose,hard:[msg],issues:[],blocked:[msg],checks:[],warnings:[],notes:[],transitions:[],ids:[],physIds:[],text:null});
 if(!PURPOSE[purpose])return fail('Finalidade do programa não reconhecida.');
 const a=analyze(text,opt);if(!a.ok)return fail(a.issues[0]);
 const ids=[...new Set((opt.ids||[]).map(Number))].filter(id=>a.cavities.some(c=>c.id===id)).sort((x,y)=>x-y);
 if(!ids.length)return fail('Selecione ao menos uma cavidade.');
 if(!['demais','selecao','restantes'].includes(purpose)&&ids.length!==1)return fail('O programa da cavidade piloto usa uma única cavidade.');
 const {base,baseDet,baseStrat}=a._;
 const complete=purpose==='completo';
 // Completo: todos os trechos da piloto (ordem original) → parada M00 → trechos das demais cavidades (ordem original).
 const pilot=a.cavities.find(c=>c.id===ids[0]);
 const sel=complete?[pilot,...a.cavities.filter(c=>c.id!==pilot.id)]:a.cavities.filter(c=>ids.includes(c.id));
 const pilotRegions=pilot.regions.slice().sort((x,y)=>x-y);
 const regionIds=complete?[...pilotRegions,...a.cavities.filter(c=>c.id!==pilot.id).flatMap(c=>c.regions).sort((x,y)=>x-y)]:sel.flatMap(c=>c.regions).sort((x,y)=>x-y);
 const total=a.cavities.length,attempt=Number.isInteger(opt.attempt)&&opt.attempt>0?opt.attempt:1;
 const ctx=opt.context||{};
 const banner=['(CALIBRACAO IN-PROCESS - PROGRAMA DE TESTE - NAO E O PROGRAMA ORIGINAL)','(FINALIDADE '+PURPOSE[purpose]+(purpose==='repasse'||purpose==='selecao'&&attempt>1?' - TENTATIVA '+attempt:'')+')',
  '(ORIGEM '+ascii(opt.program)+(opt.sha?' SHA256 '+opt.sha.slice(0,16).toUpperCase():'')+')'];
 if(ctx.os||ctx.part)banner.push('(OS '+ascii(ctx.os)+' PECA '+ascii(ctx.part)+')');
 if(ctx.machine)banner.push('(PROCESSO NA '+ascii(ctx.machine)+')');
 if(complete){const rest=a.cavities.filter(c=>c.id!==pilot.id).map(c=>c.id);
  banner.push('(FERRAMENTA T'+a.toolId+' - PILOTO CAVIDADE '+pilot.id+' DE '+total+')','(PARADA M00 PARA INSPECAO DEPOIS DA PILOTO - CYCLE START CONTINUA)','(DEPOIS DA PARADA - CAVIDADES '+R.rangeLabel(rest).join(' ')+')');}
 else banner.push('(FERRAMENTA T'+a.toolId+' - CAVIDADES '+R.rangeLabel(ids).join(' ')+' DE '+total+')');
 a.finishing.forEach((s,i)=>banner.push('(PASSE '+(i+1)+' DE '+a.finishing.length+' '+ascii(s.name)+')'));
 if(opt.targetLine)banner.push(opt.targetLine);
 banner.push('(SIMULACAO NAO CERTIFICA AUSENCIA DE COLISAO)','(EXECUTAR BLOCO A BLOCO COM RAPIDO REDUZIDO - VALIDAR NA MAQUINA)');
 const name=fileName(opt.program,purpose,ids,attempt);
 const stopBlocks=['(PARADA PARA INSPECAO DA CAVIDADE PILOTO '+pilot.id+' - T'+a.toolId+')','M9','M5','M00('+ascii('Inspecionar a cavidade piloto '+pilot.id+' - Cycle Start continua')+')'];
 const g=R.generate(base,baseDet,regionIds,Object.assign({name:opt.program,sha:opt.sha,sep:opt.sep||'\r\n',banner,fileName:name},complete?{keepOrder:true,stopAfter:pilotRegions[pilotRegions.length-1],stopBlocks}:{}));
 const out=Object.assign({},g,{purpose,test:true,attempt,physIds:complete?sel.map(c=>c.id):ids,pilot:pilot.id,remaining:complete?total-1:null,regionIds,ids,fileName:name,total,finishing:a.finishing,excluded:a.excluded,checks:[]});
 if(!g.candidate)return out;
 // Segunda conferência, independente da retomada: pontos de corte do gerado × pontos esperados do original.
 const gen=C.interpret(g.text);
 const exp=[];for(const id of regionIds){const r=baseDet.cavities[id-1];exp.push(...cutList(base,r.points[0],r.points[1]))}
 const act=cutList(gen,1,gen.points.x.length-1);
 const check=(id,label,ok,detail)=>out.checks.push({id,label,ok:!!ok,detail});
 const mk=(res,i)=>modal(res,res.points.block[i])||{};
 const genMap=g.map||[];
 const diff=(keys,fromModal)=>{if(exp.length!==act.length)return 'quantidade de pontos diferente';for(let n=0;n<exp.length;n++){const a1=exp[n],b1=act[n];for(const k of keys){const u=fromModal?mk(base,a1)[k]:base.points[k][a1],w=fromModal?mk(gen,b1)[k]:gen.points[k][b1];if(!same(u??NaN,w??NaN))return k+' diferente na linha '+(gen.points.block[b1]+1)+' do gerado'}}return null};
 // Passes por estratégia: cada ponto do gerado volta à linha do original pela cópia e à sua estratégia.
 const perStrategy=a.finishing.map(fs=>{const k=baseStrat.findIndex(s=>a._.baseMap[s.line]+1===fs.line);
  let e=0,x=0;for(const i of exp)if(strategyAt(baseStrat,base.points.block[i])===k)e++;
  for(const j of act){const o=genMap[gen.points.block[j]];if(o>=0&&strategyAt(baseStrat,o)===k)x++}
  return {name:fs.name,expected:e,actual:x}});
 const passesOk=perStrategy.every(s=>s.expected>0&&s.expected===s.actual)&&sel.every(c=>c.complete);
 check('passes','Todos os passes e estratégias da cavidade',passesOk,perStrategy.map(s=>s.name+': '+s.actual+' de '+s.expected+' pontos').join(' · '));
 const c1=exp.length===act.length?diff(['x','y','z','kind']):'quantidade de pontos diferente ('+act.length+' de '+exp.length+')';
 check('coords','Coordenadas e profundidades iguais ao original',!c1,c1||exp.length+' pontos de corte conferidos');
 const c2=diff(['comp'])||diff(['D'],true);
 const entriesOk=(g.transitions||[]).every(t=>{const s=modal(gen,t.lines[1]-1);return s&&s.comp===40});
 check('comp','G41/G42/G40 e corretor D',!c2&&entriesOk,c2||(!entriesOk?'compensação ativa numa transição':'G41/G42 e D iguais ao original em todos os cortes; G40 em toda transição montada'));
 const c3=diff(['lenComp','H','tool'],true);
 check('length','G43 e corretor H',!c3,c3||'G43 com o mesmo H do original em todos os cortes');
 const c4=diff(['feed','rpm'])||diff(['F','S','spindle','coolant','feedMode'],true);
 check('cutting','Rotação, avanço e refrigeração',!c4,c4||'S, F e refrigeração iguais ao original em todos os cortes');
 // G05 P / G05.1 Q: estado efetivo em cada corte igual ao do original (ligado, parâmetro e desligado).
 const c5=diff(['g05','g051'],true);const hsUsed=exp.some(i=>{const s=mk(base,i);return (s.g05||0)!==0||(s.g051||0)!==0});
 const hsTr=(g.transitions||[]).flatMap(t=>t.hs?[...t.hs.off,...t.hs.on]:[]);
 check('hs','G05 (alta velocidade/alta precisão)',!c5,c5||(hsUsed?'mesmo G05 do original em todos os cortes'+(hsTr.length?'; restabelecido nas transições com o bloco do próprio programa':''):'sem G05 ativo nos cortes do original'));
 const v=g.verify||{ok:false,problems:[]};
 const trans=v.problems.filter(p=>/Transição|Encerramento/.test(p.msg));
 check('moves','Aproximações e retrações',!trans.length&&!(g.issues||[]).some(i=>/Entrada da cavidade/.test(i.msg)),trans.length?trans[0].msg:(g.transitions||[]).length+' transição(ões) só com blocos e alturas do próprio programa');
 const modalBad=v.problems.filter(p=>/modal|não produz/.test(p.msg));
 check('modal','Estados modais',v.ok&&!modalBad.length,modalBad.length?modalBad[0].msg:'reinterpretado: estado modal de cada linha copiada igual ao original');
 if(complete){
  // Parada: uma só M00, depois do último corte da piloto e antes do primeiro corte das demais; spindle e refrigeração
  // desligados na parada e religados (S, M3/M4, refrigeração) antes do 1º corte seguinte, iguais ao original.
  const L=gen.lines.map(R.codeOf);const m0=[];L.forEach((c,i)=>{if(/M0*0(?![\d.])/.test(c))m0.push(i)});
  const origM0=a._.baseLines.map(R.codeOf).filter(c=>/M0*0(?![\d.])/.test(c)).length;
  const added=m0.filter(i=>genMap[i]===undefined||genMap[i]<0);
  const nP=pilot.perStrategy.reduce((t,p)=>t+p.cutPoints,0);
  const at=added[0],st=at!==undefined?modal(gen,at):null;
  const lastPilot=act[nP-1],firstRest=act[nP];
  const before=at!==undefined&&lastPilot!==undefined&&gen.points.block[lastPilot]<at;
  const after=at!==undefined&&firstRest!==undefined&&gen.points.block[firstRest]>at;
  let home=false;for(let i=at-1;i>=0&&i>(at-6);i--)if(/G0*53/.test(L[i])&&/Z/.test(L[i])&&!/[XY]/.test(L[i])){home=true;break}
  const fr=firstRest!==undefined?mk(gen,firstRest):{},or=exp[nP]!==undefined?mk(base,exp[nP]):{};
  const restOk=fr.spindle===or.spindle&&same(fr.S,or.S)&&fr.coolant===or.coolant;
  const ok=added.length===1&&m0.length===origM0+1&&before&&after&&home&&st&&st.spindle===5&&st.coolant===9&&restOk;
  check('stop','Parada M00 para inspeção da piloto',ok,ok?'uma M00 depois dos '+nP+' pontos da cavidade '+pilot.id+', com Z de máquina do próprio programa, M9 e M5; S'+Math.round(or.S)+' M'+or.spindle+(or.coolant===8?' e M8':'')+' religados antes das demais':
   added.length!==1?'M00 inserida '+added.length+' vez(es)':!home?'sem retorno em Z de máquina antes da M00':!(st&&st.spindle===5&&st.coolant===9)?'spindle ou refrigeração ligados na M00':!(before&&after)?'M00 fora da passagem entre a piloto e as demais':'spindle, rotação ou refrigeração não restabelecidos depois da M00');
 }
 const tail=g.text.split(/\r?\n/).slice(-6).map(R.codeOf).join(' ');
 check('end','Encerramento do programa',/M0*30(?![\d.])|M0*2(?![\d.])/.test(tail)&&g.exit!==null,(g.exit==='original'?'encerramento original copiado':'saída pelo G53 do próprio programa + encerramento original'));
 const allOk=out.checks.every(c=>c.ok);
 if(!allOk)out.checks.filter(c=>!c.ok).forEach(c=>out.issues=out.issues.concat([{msg:c.label+': '+c.detail,line:null}]));
 out.blocked=[...(g.hard||[]),...out.issues.map(i=>i.msg)];
 out.exportable=out.ok=!!(g.exportable&&allOk);
 out.notes=[...(g.notes||[]),'Programa de teste: executar bloco a bloco com rápido reduzido e validar na máquina antes do uso produtivo. A simulação não certifica ausência de colisão.'];
 delete out.map;delete out.role;
 return out;
}

// Sugestão do corretor de desgaste para cota INTERNA usinada com G41 (D em raio, regra da máquina (real−nominal)/2).
// Medida menor que o nominal → corretor diminui (a ferramenta afasta-se do centro da cavidade). Nunca aplicada sozinha.
function wearSuggestion(items,values,opt={}){
 if(opt.comp!==41&&opt.comp!==42)return {value:null,why:'Sem G41/G42 no acabamento: corretor de raio não se aplica.'};
 if(opt.mode!=='radius_difference')return {value:null,why:'Convenção do corretor da máquina não confirmada.'};
 const per=[];for(const it of items||[]){
  if(it.feature!=='interna'||!Number.isFinite(it.nominal_mm))continue;
  const v=values?Number(values[it.id]):NaN;if(!Number.isFinite(v))continue;
  per.push({id:it.id,label:it.label,delta:Math.round((v-it.nominal_mm)/2*1e4)/1e4});
 }
 if(!per.length)return {value:null,per,why:'Sem cota interna com nominal e medida.'};
 const spread=Math.max(...per.map(p=>p.delta))-Math.min(...per.map(p=>p.delta));
 const value=Math.round(per.reduce((s,p)=>s+p.delta,0)/per.length*1e4)/1e4;
 return {value:Object.is(value,-0)?0:value,per,spread,why:spread>0.02?'As cotas pedem correções diferentes ('+spread.toFixed(3)+' mm): avaliar antes de corrigir (forma, deflexão ou medição).':'Média das cotas internas · (medida − nominal)/2 · somar ao desgaste do D atual, se o responsável decidir.'};
}

const api={analyze,generate,fileName,wearSuggestion,strategiesOf,compat};
if(node)module.exports=api;else root.CNCCalibration=api;
})(typeof self!=='undefined'?self:globalThis);
