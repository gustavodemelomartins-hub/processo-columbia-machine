/* Simulador CNC · interface: abrir TAP → gerar geometria → play.
 * Toda interpretação roda num Web Worker criado a partir do próprio código da página (funciona offline).
 * Nada é enviado à máquina, à rede ou gravado sobre arquivos originais.
 * Fragmento: o build (scripts/build.py) junta este arquivo e simulador_scene.js num único escopo,
 * dentro do index.html (vista #simulador). Programas da OS vêm de SIM_SOURCES, definido pela página.
 */
const $=id=>document.getElementById('sim-'+id); // ids do simulador têm prefixo sim- (mesma página da jornada)
const SIM=document.getElementById('cncSim');
const fmt=(v,d=3)=>Number.isFinite(v)?v.toLocaleString('pt-BR',{minimumFractionDigits:d,maximumFractionDigits:d}):'—';
const fmtN=(v,d=2)=>Number.isFinite(v)?v.toLocaleString('pt-BR',{maximumFractionDigits:d}):'—';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ANIM_RAPID_MM_MIN=10000; // só para a animação; não é a velocidade de rápido da máquina (não cadastrada)
const ANIM_NOFEED_MM_MIN=1000;
const W=(x,y,z,v)=>v.set(x,z,-y); // trabalho (X,Y,Z) → three (x, y=Z, z=-Y)

// ---------- Worker ----------
const coreSource=$('coreSource').textContent;
const workerSource=coreSource+`
// Máquina de destino no cabeçalho do programa gerado: entra no próprio gerador (números de linha já contam com ela).
function targetLine(t){if(!t)return null;const asc=v=>String(v).normalize('NFD').replace(/[^ -~]/g,'').replace(/[()]/g,' ').toUpperCase().trim();
 return '(MAQUINA DE DESTINO '+(t.name?asc(t.name):'NAO INFORMADA')+' - COMANDO '+(t.control?asc(t.control):'NAO LEVANTADO')+')'}
self.onmessage=async e=>{
 const m=e.data;
 try{
  if(m.type==='run'){
   const text=CNCInterpreter.decodeBytes(new Uint8Array(m.bytes));
   self.postMessage({type:'progress',sourceEpoch:m.sourceEpoch,requestEpoch:m.requestEpoch,text:'Interpretando '+m.name+'…'});
   const res=CNCInterpreter.interpret(text,m.options||{});
   self._cav=CNCResume.detect(res); // cavidades e referências para "Retomar usinagem"
   self._text=text;
   // Programa gerado pelo simulador e reaberto: camadas (parada programada, retomada) e numeração original.
   self._lin=/PARADA PROGRAMADA GERADA NO SIMULADOR|RETOMADA GERADA NO SIMULADOR/.test(text)?CNCLineage.analyze(text,self._cav.cavities.length):null;
   // In-Process para TAP de acabamento aberto fora da OS: uma ferramenta com G41/G42, percursos e lugares provados.
   try{self._cav.inprocess=CNCCalibration.compat(res,self._cav)}catch(err){self._cav.inprocess={ok:false,why:String(err&&err.message||err)}}
   self._cav.lineage=self._lin?{stop:!!self._lin.stop,stops:self._lin.stop?self._lin.stop.head.stops:[],machine:self._lin.stop?self._lin.stop.head.machine:null,source:self._lin.stop?self._lin.stop.head.name:(self._lin.resume&&self._lin.resume.origin?self._lin.resume.origin.name:null),labels:self._lin.labels,labelTotal:self._lin.labelTotal,notes:self._lin.notes}:null;
   const K=res.modalKeys.length;const modal=new Float64Array(res.lines.length*K).fill(NaN);
   res.modalAt.forEach((s,i)=>{if(s)for(let k=0;k<K;k++)modal[i*K+k]=s[k]===null?NaN:s[k]});
   const p={};for(const k in res.points)p[k]=res.points[k].slice(); // cópia: o original fica no Worker para a geometria
   self.postMessage({type:'interp',sourceEpoch:m.sourceEpoch,res:{lines:res.lines,points:p,modal,modalKeys:res.modalKeys,flagged:res.flagged,executed:res.executed,diagnostics:res.diagnostics,camTools:res.camTools,operations:res.operations,firstUncertainLine:res.firstUncertainLine,summary:res.summary,resume:self._cav}},
     [p.x.buffer,p.y.buffer,p.z.buffer,p.block.buffer,p.kind.buffer,p.tool.buffer,p.feed.buffer,p.rpm.buffer,p.comp.buffer,modal.buffer]);
   self._last=res;
  }
  if(m.type==='infer'){
   self.postMessage({type:'progress',sourceEpoch:m.sourceEpoch,requestEpoch:m.requestEpoch,text:'Reconhecendo a geometria…'});
   const g=CNCGeometry.infer(self._last,{tools:m.tools});
   const out=Object.assign({},g);delete out.depth;delete out.touch;
   self.postMessage({type:'geom',sourceEpoch:m.sourceEpoch,geom:out},out.islandOwner?[out.islandOwner.buffer]:[]);
  }
  if(m.type==='resume'){
   self.postMessage({type:'progress',sourceEpoch:m.sourceEpoch,requestEpoch:m.requestEpoch,text:'Gerando e conferindo o programa…'});
   const CR=String.fromCharCode(13),LF=String.fromCharCode(10);const sep=self._text.includes(CR+LF)?CR+LF:self._text.includes(LF)?LF:CR; // mantém a quebra de linha do original
   const g=m.inprocess?CNCInprocess.generate(self._text,m.contours,m.physIds,{stopAfterLast:m.stopAfterLast,sha:m.sha}):CNCLineage.resume(self._text,m.ids,{res:self._last,det:self._cav,analysis:self._lin||{stop:null,resume:null,labels:null,labelTotal:null,notes:[]},name:m.name,sha:m.sha,sep,targetLine:targetLine(m.target),keepStops:m.keepStops,machine:m.machine});g.sourceEpoch=m.sourceEpoch;g.requestEpoch=m.requestEpoch;delete g.map;delete g.role;
   // Cavidade piloto (demonstração): o candidato é interpretado de novo e recebe M0 depois da última cavidade.
   if(m.stopAfterLast&&g.candidate&&!m.inprocess){const r2=CNCInterpreter.interpret(g.text,{});const d2=CNCResume.detect(r2);const k=d2.cavities.length;
    if(k)g.text=CNCPlan.insertStops(r2.lines,d2.cavities,[{after:k,action:'piloto'}],{sep,allowLast:true,header:m.header,label:()=>m.stopLabel||'CAVIDADE PILOTO - MEDIR'}).text;
    g.demo=true;g.exportable=false;g.ok=false}
   if(m.tag)g.tag=m.tag;else delete g.tag;if(m.physIds)g.physIds=m.physIds;
   self.postMessage({type:'resume',result:g});
  }
  // Calibração in-process: todos os passes de acabamento da cavidade, conferidos contra o original.
  if(m.type==='calib'){
   self.postMessage({type:'progress',sourceEpoch:m.sourceEpoch,requestEpoch:m.requestEpoch,text:'Gerando e conferindo o programa de calibração…'});
   const CR=String.fromCharCode(13),LF=String.fromCharCode(10);const sep=self._text.includes(CR+LF)?CR+LF:self._text.includes(LF)?LF:CR;
   const g=CNCCalibration.generate(self._text,Object.assign({},m.opt,{sep,targetLine:targetLine(m.target)}));g.sourceEpoch=m.sourceEpoch;g.requestEpoch=m.requestEpoch;
   self.postMessage({type:'calib',result:g});
  }
  // Faceamento multipasse: o corpo do original repetido nas profundidades pedidas, conferido passe a passe.
  if(m.type==='facing'){
   const CR=String.fromCharCode(13),LF=String.fromCharCode(10);const sep=self._text.includes(CR+LF)?CR+LF:self._text.includes(LF)?LF:CR;
   const g=CNCFacing.generate(self._text,m.cfg,Object.assign({},m.opt,{sep,targetLine:targetLine(m.target)}));g.sourceEpoch=m.sourceEpoch;g.requestEpoch=m.requestEpoch;
   self.postMessage({type:'facing',result:g});
  }
  if(m.type==='facing-analyze'){const a=CNCFacing.analyze(self._text);self.postMessage({type:'facing-analyze',result:a,sourceEpoch:m.sourceEpoch})}
  // Paradas planejadas (demonstração): comentário + M0 depois das cavidades escolhidas; nenhum movimento criado.
  if(m.type==='plan'){
   const CR=String.fromCharCode(13),LF=String.fromCharCode(10);const sep=self._text.includes(CR+LF)?CR+LF:self._text.includes(LF)?LF:CR;
   const out=CNCPlan.insertStops(self._last.lines,self._cav.cavities,m.stops,{sep,tool:m.tool,header:m.header});
   self.postMessage({type:'plan',result:{text:out.text,inserted:out.inserted,stops:out.stops,tag:m.tag,sourceEpoch:m.sourceEpoch,requestEpoch:m.requestEpoch}});
  }
  // Parada programada (troca/giro de insertos na posição cadastrada da máquina): cópia do original + blocos depois das cavidades.
  if(m.type==='toolstop'){
   self.postMessage({type:'progress',sourceEpoch:m.sourceEpoch,requestEpoch:m.requestEpoch,text:'Gerando e conferindo a parada programada…'});
   const CR=String.fromCharCode(13),LF=String.fromCharCode(10);const sep=self._text.includes(CR+LF)?CR+LF:self._text.includes(LF)?LF:CR;
   const lb=self._lin&&self._lin.labels;const g=CNCToolStop.generate(self._last,self._cav,m.after,m.machine,{name:m.name,sha:m.sha,sep,targetLine:targetLine(m.target),labels:lb||undefined,labelTotal:lb?self._lin.labelTotal:undefined});delete g.map;
   g.sourceEpoch=m.sourceEpoch;g.requestEpoch=m.requestEpoch;self.postMessage({type:'toolstop',result:g});
  }
  // Material: o Worker guarda o dexel e os pontos; a página recebe só a região alterada.
  if(m.type==='mat-init'){
   // Peça anterior (opcional): programas que a peça já recebeu antes deste (ex.: desbaste) usinam o bruto primeiro,
   // com as ferramentas do cabeçalho de cada um e o mesmo zero peça. Sem eles, o material é o bruto estimado.
   let top=m.top,touch=null;const info=[];
   if(m.prior&&m.prior.length){self._priorCache=self._priorCache||new Map();touch=new Uint8Array(m.top.length);
    for(const pr of m.prior){let r=self._priorCache.get(pr.key);
     if(!r){const res=CNCInterpreter.interpret(CNCInterpreter.decodeBytes(new Uint8Array(pr.bytes)));const tools={};for(const t of res.camTools)tools[t.t]={diameter:t.diameter,tipRadius:t.tipRadius};
      const used=new Set();for(let i=1;i<res.points.x.length;i++)if(res.points.kind[i]!==0)used.add(res.points.tool[i]);
      r={points:res.points,tools,uncertain:res.firstUncertainLine,unknown:[...used].filter(t=>t>=0&&!(tools[t]&&tools[t].diameter>0))};self._priorCache.set(pr.key,r)}
     const e=CNCMaterial.create(Object.assign({},m.grid,{top,bottom:m.bottom,touch,points:r.points,tools:r.tools}));e.advanceTo(r.points.x.length-1,0);
     top=e.dexel.top.slice();touch=e.dexel.touch.slice();info.push({name:pr.name,uncertain:r.uncertain,unknown:r.unknown,removed:e.removed})}
    self.postMessage({type:'mat-prior',gen:m.gen,top:top.slice(),touch:touch.slice(),info});
   }
   self._matGen=m.gen;self._mat=CNCMaterial.create(Object.assign({},m.grid,{top,bottom:m.bottom,touch,points:self._last.points,tools:m.tools}));
   self.postMessage({type:'mat-ready',gen:m.gen});
  }
  if(m.type==='mat-to'&&m.gen===self._matGen){
   const e=self._mat;e.advanceTo(m.target,m.budget);const r=e.takeDirty();
   self.postMessage({type:'mat',gen:m.gen,done:e.done,removed:e.removed,hits:e.hits.slice(),swept:e.swept,region:r},r?[r.top.buffer,r.touch.buffer]:[]);
  }
  if(m.type==='mat-hash'&&m.gen===self._matGen)self.postMessage({type:'mat-hash',gen:m.gen,hash:self._mat.hash(),done:self._mat.done,swept:self._mat.swept,removed:self._mat.removed});
 }catch(err){self.postMessage({type:'error',sourceEpoch:m.sourceEpoch,message:String(err&&err.message||err)})}
};`;
// Worker criado só no primeiro uso, para não pesar a abertura da jornada.
let worker=undefined;
function ensureWorker(){if(worker!==undefined)return;try{worker=new Worker(URL.createObjectURL(new Blob([workerSource],{type:'text/javascript'})));worker.onmessage=e=>onWorker(e)}catch(e){worker=null}}
// Sem Worker (navegador restrito): executa na própria página.
let pageWorker=null;
let programEpoch=0,generationEpoch=0;
function post(msg){
 if(['run','infer','resume','plan','toolstop','calib','facing','facing-analyze'].includes(msg.type))msg.sourceEpoch=programEpoch;
 if(['resume','plan','toolstop','calib','facing'].includes(msg.type))msg.requestEpoch=generationEpoch;
 if(msg.type==='resume'&&cur&&!cur.parent&&cur.os?.name==='O007.TAP'){msg.inprocess=true;msg.contours=DATA.contours}
 if(['resume','toolstop','calib','facing'].includes(msg.type))msg.target=targetPayload(); // identificação no arquivo gerado
 ensureWorker();
 if(worker){worker.postMessage(msg,msg.bytes?[msg.bytes]:[]);return}
 if(!pageWorker){pageWorker={self:{postMessage:d=>onWorker({data:d})}};new Function('self',workerSource.slice(coreSource.length))(pageWorker.self)}
 setTimeout(()=>pageWorker.self.onmessage({data:msg}),0);
}

// ---------- estado ----------
const programs=[]; // {name, sha, bytes, size}
let cur=null; // programa ativo
const P={}; // dados de reprodução
const hashWaiters=[];
const settings={stock:null,zero:{dx:0,dy:0,topZ:0},tools:{},blockSkip:false,userStock:false,laserOpen:true,optionalStop:false};

// ---------- carregar programa ----------
async function addFiles(files){
 for(const f of files){const bytes=new Uint8Array(await f.arrayBuffer());await addProgram(f.name,bytes)}
}
async function addProgram(name,bytes,origin,extra){
 let sha=null;try{sha=await CNCInterpreter.sha256Hex(bytes)}catch{}
 let entry=programs.find(p=>p.sha&&p.sha===sha);
 if(!entry){entry=Object.assign({name,sha,bytes,size:bytes.length,origin:origin||'arquivo local'},extra||{});entry.os=entry.local?null:await osProgramBySha(sha);programs.push(entry)}
 else if(extra&&extra.local){entry.local=extra.local;entry.os=null;entry.origin=origin||entry.origin}
 // Gerado com o mesmo texto de antes (ex.: outro processo de origem): vale a avaliação nova (nome, origem, máquina, exportação).
 else if(extra&&extra.parent){Object.assign(entry,{name,origin:origin||entry.origin},extra)}
 refreshProgramSelect(entry);openProgram(entry);
}
function refreshProgramSelect(active){
 const s=$('programSelect');s.hidden=programs.length<2;
 s.innerHTML=programs.map((p,i)=>`<option value="${i}" ${p===active?'selected':''}>${esc(p.name)} · ${p.sha?p.sha.slice(0,8):'?'}</option>`).join('');
}
$('programSelect').onchange=e=>openProgram(programs[+e.target.value]);
function busy(text){$('busy').hidden=!text;if(text)$('busyText').textContent=text}
function openProgram(entry){
 cancelMaintenanceDemo();programEpoch++;generationEpoch++;pause();$('actions').hidden=true;$('side').hidden=true;$('main').classList.add('no-panel');cur=entry;P.geom=null;busy('Interpretando '+entry.name+'…');$('emptyState').hidden=true;
 settings.userStock=false;settings.tools={};selectedFeature=null;resetResume();resetPanels();
 const copy=entry.bytes.slice().buffer;
 post({type:'run',bytes:copy,name:entry.name,options:{blockSkip:settings.blockSkip}});
}
function onWorker(e){
 const m=e.data;
 if(m.sourceEpoch!==undefined&&m.sourceEpoch!==programEpoch||m.requestEpoch!==undefined&&m.requestEpoch!==generationEpoch)return;
 if(m.type==='progress')busy(m.text);
 else if(m.type==='error'){busy(null);alertBox('Falha ao interpretar: '+m.message)}
 else if(m.type==='interp'){
  P.res=m.res;P.geom=null;if(cur)cur.lineage=m.res.resume&&m.res.resume.lineage||null;
 if(cur&&!cur.parent){const ip=m.res.resume&&m.res.resume.inprocess;const t=ip&&ip.ok?(m.res.camTools||[]).find(x=>x.t===ip.toolId):null;cur.inprocess=ip?Object.assign({},ip,{diameter:t?t.diameter:null}):null}
  P.trip=cur&&cur.stopprog?schematicTrip(m.res,cur.stopprog):null; // ida à troca: posição esquemática só na vista
  for(const t of m.res.camTools)if(!settings.tools[t.t])settings.tools[t.t]={diameter:t.diameter,tipRadius:t.tipRadius,source:'cabeçalho do CAM (linha '+t.line+')',name:t.name};
  post({type:'infer',tools:settings.tools});
 }
 else if(m.type==='geom'){busy(null);P.geom=cur.parent&&cur.parent.geom?cur.parent.geom:m.geom;ready()}
 else if(m.type==='mat'||m.type==='mat-ready'||m.type==='mat-prior')onMaterial(m);
 else if(m.type==='resume'){if(m.result.sourceEpoch!==programEpoch||m.result.requestEpoch!==generationEpoch)return;busy(null);applyTarget(m.result);if(m.result.tag)onTaggedResult(m.result);else onResume(m.result)}
 else if(m.type==='plan'){if(m.result.sourceEpoch!==programEpoch||m.result.requestEpoch!==generationEpoch)return;busy(null);onTaggedResult(m.result)}
 else if(m.type==='calib'){if(m.result.sourceEpoch!==programEpoch||m.result.requestEpoch!==generationEpoch)return;busy(null);applyTarget(m.result);onCalibResult(m.result)}
 else if(m.type==='facing'){if(m.result.sourceEpoch!==programEpoch||m.result.requestEpoch!==generationEpoch)return;busy(null);applyTarget(m.result);onFacingResult(m.result)}
 else if(m.type==='facing-analyze'){if(m.sourceEpoch!==programEpoch)return;onFacingAnalyze(m.result)}
 else if(m.type==='toolstop'){if(m.result.sourceEpoch!==programEpoch||m.result.requestEpoch!==generationEpoch)return;busy(null);applyTarget(m.result);onToolStopResult(m.result)}
 else if(m.type==='mat-hash'&&m.gen===M.gen)hashWaiters.splice(0).forEach(f=>f(m));
}
// Máquina de destino aplicada antes de o resultado virar programa (bloqueios e nome do arquivo): target_machine.js.
function alertBox(msg){$('emptyState').hidden=false;$('emptyState').querySelector('p').textContent=msg}

function defaultStock(){
 const g=P.geom;const s=P.res.summary;
 if(!g||g.empty){const b=s.bounds;if(!b)return {w:200,h:200,t:20,cx:0,cy:0,source:'sem corte com posição conhecida: bruto ilustrativo'};return {w:Math.max(50,b.max[0]-b.min[0]),h:Math.max(50,b.max[1]-b.min[1]),t:20,cx:(b.max[0]+b.min[0])/2,cy:(b.max[1]+b.min[1])/2,source:'ilustrativo'}}
 const e=g.extent;const depth=Math.abs(Math.min(0,e.minZ));
 return {w:Math.ceil(e.w),h:Math.ceil(e.h),t:depth>=1?Math.round(depth*1000)/1000:20,cx:g.centered?0:Math.round(e.cx*10)/10,cy:g.centered?0:Math.round(e.cy*10)/10,
  source:'estimado: menor caixa que contém os cortes'+(g.centered?', centrada no zero':'')+'. Espessura = '+(depth>=1?'descida máxima do programa':'ilustrativa (programa sem descida)')+'. Informe o bruto real.'};
}

// Programa da OS: setup, peça e etapa já cadastrados no Processo (data/process.json). Nunca pela numeração do arquivo:
// o vínculo é o SHA-256 do original e a etapa que o cadastro liga a esse programa.
function processSetupFor(entry){
 const os=entry&&(entry.os||(entry.parent&&entry.parent.os));if(!os||typeof PROCESS_CONFIG==='undefined')return null;
 const R=PROCESS_CONFIG.runtime;
 for(const op of R.operations){if(op.status==='pending')continue;
  for(const id of op.phases){const ph=R.phases[id];const prog=ph&&ph.program!==null?DATA.programs[ph.program]:null;
   if(prog&&prog.file===os.name){const inside=PROCESS_CONFIG.fixture.inner_clamps.stages.includes(id);const kind=ph.setup==='calcos'?'calcos':'mesa';
    const n=PROCESS_CONFIG.fixture.support_count;
    const fix=kind==='calcos'?(inside?'Peça sobre '+n+' calços · garras por dentro':'Peça sobre '+n+' calços · '+n+' garras de cima'):(inside?'Peça na mesa · garras por dentro':'Peça na mesa · '+n+' garras por fora');
    return {phase:id,operation:op.id,opTitle:(op.id+1)+'ª operação',title:ph.title,kind,inside,fix,program:os.name}}}}
 return null;
}
// Peça do Processo: dimensões e espessura cadastradas, X/Y no centro e Z no topo (como na vista 3D do Processo).
function processStock(){const s=PROCESS_CONFIG.simulation.part_mm;return {w:s.width,h:s.depth,t:s.thickness,cx:0,cy:0,source:'peça do Processo: '+fmtN(s.width,1)+' × '+fmtN(s.depth,1)+' × '+fmtN(s.thickness)+' mm (contorno retangular aproximado do cadastro, X/Y no centro, Z no topo). Material removido é estimativa; programas anteriores da sequência não são somados.'}}
function ready(){
 // Programa de um processo local (#processos): bruto e setup do próprio processo; nada da OS 10-713 é aplicado à geometria.
 const loc=cur.local||(cur.parent&&cur.parent.local)||null;
 cur.setup=loc?null:processSetupFor(cur);document.body.classList.toggle('sim-local',!!loc);
 if(!settings.userStock)settings.stock=cur.parent&&cur.parent.stock?Object.assign({},cur.parent.stock):loc&&loc.stock?Object.assign({},loc.stock):cur.setup?processStock():defaultStock();
 const r=P.res;const n=r.points.x.length;
 // tempo de animação acumulado (min)
 const t=new Float64Array(n);const p=r.points;
 for(let i=1;i<n;i++){
  const ok=Number.isFinite(p.x[i-1])&&Number.isFinite(p.y[i-1])&&Number.isFinite(p.z[i-1])&&Number.isFinite(p.x[i])&&Number.isFinite(p.y[i])&&Number.isFinite(p.z[i]);
  let dt=0.002;if(ok){const len=Math.hypot(p.x[i]-p.x[i-1],p.y[i]-p.y[i-1],p.z[i]-p.z[i-1]);const k=p.kind[i];const rate=k===0||k===3?ANIM_RAPID_MM_MIN:(Number.isFinite(p.feed[i])&&p.feed[i]>0?p.feed[i]:ANIM_NOFEED_MM_MIN);dt=len/rate}
  t[i]=t[i-1]+dt;
 }
 P.t=t;P.total=t[n-1];P.time=0;P.idx=0;
 // primeiro/último ponto de cada linha
 const L=r.lines.length;P.first=new Int32Array(L).fill(-1);P.last=new Int32Array(L).fill(-1);
 for(let i=1;i<n;i++){const b=p.block[i];if(b<0)continue;if(P.first[b]<0)P.first[b]=i;P.last[b]=i}
 if(!scene)init3d();
 $('player').hidden=$('side').hidden=$('layers').hidden=$('zoomBar').hidden=$('kpis').hidden=false;$('hud').hidden=!$('layerHud').checked;
 $('main').classList.remove('no-side');$('actions').hidden=false;
 prepareCavities();prepareStops();
 buildMachine();buildMaterial();buildPath();buildStopTrip();buildTool();buildFeatures();buildAxes();buildCavityMarks(true);
 frame();setTime(0);renderTabs();renderSettings();resize();
 $('programName').textContent=cur.name;
 $('osLabel').textContent=loc?loc.label+(cur.parent?' · derivado de '+cur.parent.name:''):cur.setup?PROCESS_CONFIG.part.order_display+' · '+cur.setup.opTitle+' · '+cur.setup.title:cur.parent&&cur.parent.setup?PROCESS_CONFIG.part.order_display+' · derivado de '+cur.parent.name:'Programa avulso · fora do cadastro da OS';
 simCtxApply();
 $('programTitle').textContent=(cur.sha?'SHA-256 '+cur.sha.slice(0,12)+' · ':'')+r.lines.length.toLocaleString('pt-BR')+' linhas · '+cur.origin;
 delete $('setupTag').dataset.target;$('setupTag').hidden=!cur.setup&&!loc;if(cur.setup)$('setupTag').innerHTML='<b>'+esc(cur.setup.opTitle+' · '+cur.setup.title)+'</b><span>'+esc(cur.setup.fix)+' · setup do Processo</span>';
 else if(loc)$('setupTag').innerHTML='<b>'+esc(loc.setupTitle)+'</b><span>'+esc(loc.fix)+(loc.pending?' · '+loc.pending+' item(ns) a conferir pela engenharia':' · conferido')+(loc.back?' · <a href="'+esc(loc.back)+'">voltar ao processo</a>':'')+'</span>';
 $('programDetails').textContent=$('programTitle').textContent;
 cur.stock=settings.stock;cur.geom=P.geom;cur.cavGeo=P.cavGeo;
 selectTab(cur.resume?(cur.resume.exportable?'sim':'resume'):cur.kind==='calib'?'calib':cur.kind==='facing'?'facing':cur.kind==='plan'?'sim':['stops','calib','resume','facing'].includes(activeTab)?activeTab:'sim');updateExportAction();if(requestedProcessTab){selectTab(requestedProcessTab,true);requestedProcessTab=null}
}

// ---------- reprodução ----------
// Relógio da simulação separado do desenho: cada quadro avança o tempo, posiciona a ferramenta
// (interpolada no segmento) e pede o material ao Worker. HUD e lista de código atualizam no
// máximo ~10 vezes por segundo durante o play. Se o material atrasa, o relógio espera:
// nenhum segmento é pulado e a velocidade efetiva aparece ao lado da escolhida.
let playing=false,lastTs=0,uiAt=0,effWin={t:0,sim:0};
// Fatia de trabalho do material por pedido: acompanha o tempo do quadro (o Worker trabalha enquanto a página desenha).
const UI_MS=100,matBudget=()=>Math.max(8,Math.min(60,frameEma*.9));
function play(){if(!P.res||P.stopShown||maintenanceDemo)return;if(P.time>=P.total)setTime(0);hideStop();playing=true;$('play').textContent='❚❚ Pausa';$('play').setAttribute('aria-pressed','true');$('play').setAttribute('aria-label','Pausa');lastTs=0;effWin={t:performance.now(),sim:P.time};$('effSpeed').textContent='';requestRender()}
function pause(){if(playing){playing=false;updateUi(true)}$('play').textContent='▶ Simular';$('play').setAttribute('aria-pressed','false');$('play').setAttribute('aria-label','Simular');$('effSpeed').textContent=''}
function matTarget(time,i){return P.t[i]<=time?i:i-1} // material até o segmento anterior completo
function advanceClock(ts){
 if(!lastTs){lastTs=ts;return}
 const dt=Math.min(.25,(ts-lastTs)/1000);lastTs=ts;const speed=+$('speed').value;
 // Espera o material alcançar o ponto já mostrado antes de seguir (precisão acima de velocidade).
 const hold=materialMesh&&materialMesh.visible&&M.ready&&M.done<matTarget(P.time,P.idx);
 if(!hold){
  let target=P.time+dt/60*speed;
  // M0 (e M1 com a parada opcional ligada): o relógio nunca passa do bloco da parada, em qualquer velocidade.
  const st=P.stops&&P.stops[P.stopCursor];
  if(st&&st.t<=target){setClock(st.t,matBudget());P.stopCursor++;pause();showStop(st);updateUi(true);return}
  setClock(target,matBudget());
 }
 if(P.time>=P.total){pause();updateUi(true);return}
 if(ts-uiAt>=UI_MS){uiAt=ts;updateUi(false);
  const w=(ts-effWin.t)/60000;if(w>.75/60){const eff=(P.time-effWin.sim)/w;effWin={t:ts,sim:P.time};$('effSpeed').textContent=eff<speed*.9?'efetiva '+Math.round(eff).toLocaleString('pt-BR')+'×':''}}
}
function indexAt(time){const t=P.t;let lo=0,hi=t.length-1;while(lo<hi){const mid=(lo+hi)>>1;if(t[mid]<time)lo=mid+1;else hi=mid}return lo}
const toolPos={x:NaN,y:NaN,z:NaN};
function setClock(time,budget){
 time=Math.max(0,Math.min(P.total,time));P.time=time;const i=indexAt(time);P.idx=i;
 const p=P.res.points;let x=p.x[i],y=p.y[i],z=p.z[i];
 if(i>0&&P.t[i]>P.t[i-1]){const f=(time-P.t[i-1])/(P.t[i]-P.t[i-1]);const ax=p.x[i-1],ay=p.y[i-1],az=p.z[i-1];if(Number.isFinite(ax)&&Number.isFinite(x)){x=ax+(x-ax)*f;y=ay+(y-ay)*f;z=az+(z-az)*f}}
 toolPos.x=x;toolPos.y=y;toolPos.z=z;
 requestMaterial(matTarget(time,i),budget);
 const sv=2*(P.segOfPoint[i]||0);pathDone.geometry.setDrawRange(0,sv);pathAll.geometry.setDrawRange(sv,P.pathVerts-sv);
 setToolShape(p.tool[i]);if(toolSpin)toolSpin.rotation.y=-(time*60*8)%(Math.PI*2); // giro ilustrativo pelo tempo da simulação
 if(Number.isFinite(x)&&Number.isFinite(y)&&Number.isFinite(z)){W(x,y,z,toolObj.position);toolObj.visible=true}else toolObj.visible=false;
}
// Busca manual (linha do tempo, bloco a bloco, código): a próxima parada a respeitar é a primeira em ou depois do tempo.
function setTime(time){cancelMaintenanceDemo();setClock(time,0);if(P.stops){let k=0;while(k<P.stops.length&&P.stops[k].t<P.time-1e-12)k++;P.stopCursor=k}hideStop();updateUi(true);requestRender()}
function updateUi(force){
 if(!P.res)return;const i=P.idx;const p=P.res.points;
 $('hudX').textContent=fmt(toolPos.x);$('hudY').textContent=fmt(toolPos.y);$('hudZ').textContent=fmt(toolPos.z);
 const line=p.block[i];updateHud(line,i);
 $('timeline').value=P.total?Math.round(P.time/P.total*1000):0;
 $('timeText').textContent=clock(P.time)+' / '+clock(P.total);
 setCurrentLine(line,force);updateModes();updateKpis(i);
}
function clock(min){const s=Math.round(min*60);const h=Math.floor(s/3600),m=Math.floor(s%3600/60),ss=s%60;return (h?h+':'+String(m).padStart(2,'0'):m)+':'+String(ss).padStart(2,'0')}
function modalAt(line){const K=P.res.modalKeys.length;for(let l=line;l>=0;l--){const v=P.res.modal[l*K];if(Number.isFinite(v)){const o={};P.res.modalKeys.forEach((k,j)=>o[k]=P.res.modal[l*K+j]);return o}}return null}
const setHtml=(el,h)=>{if(el._h!==h){el._h=h;el.innerHTML=h}}; // só toca no DOM quando o conteúdo muda
function updateHud(line,i){
 const m=line>=0?modalAt(line):null;const p=P.res.points;const t=p.tool[i];const g=settings.tools[t];
 $('hudTool').textContent=t>=0?'T'+t+(g&&g.diameter?' · Ø'+fmtN(g.diameter)+(g.tipRadius?' R'+fmtN(g.tipRadius):''):' · Ø não informado'):'Sem ferramenta';
 $('hudFeed').textContent='F '+(m&&Number.isFinite(m.F)?fmtN(m.F,3):'—')+(m&&m.feedMode===95?' mm/rot':'');
 $('hudRpm').textContent='S '+(m&&Number.isFinite(m.S)?fmtN(m.S,0):'—');
 $('hudLine').textContent='Linha '+(line>=0?(line+1).toLocaleString('pt-BR'):'—');
 if(!m){setHtml($('hudModal'),'');return}
 const chips=[['G'+(m.cycle!==80?m.cycle:m.motion),true],['G'+m.plane],['G'+m.dist],['G'+m.units],['G'+m.wcs],[m.comp===40?'G40':'G'+m.comp+' D'+m.D,m.comp!==40,m.comp!==40],[m.lenComp===49?'G49':'G'+m.lenComp+' H'+m.H],['G'+m.feedMode],[m.cycle===80?'G80':'G'+m.retract],['M'+m.spindle],['M'+m.coolant]];
 setHtml($('hudModal'),chips.map(([t,on,warn])=>`<span class="chip${on?' on':''}${warn?' warn':''}">${t}</span>`).join(''));
}
function updateModes(){
 const r=P.res;const s=r.summary;const line=P.res.points.block[P.idx]+1;
 const unc=r.firstUncertainLine;const comp=r.diagnostics.some(d=>d.code==='RAIO_NAO_VERIFICADO');
 const modes=[];
 modes.push(`<div class="mode ok"><b>Trajetória nominal</b> · ${(s.points-1).toLocaleString('pt-BR')} movimentos</div>`);
 if(unc===null)modes.push(`<div class="mode ok"><b>Interpretação CNC</b>: todos os códigos reconhecidos</div>`);
 else modes.push(`<div class="mode warn"><b>Interpretação CNC</b>: código não interpretado na linha ${unc}${line>=unc?'; daqui em diante só visualização nominal':''}</div>`);
 if(comp)modes.push(`<div class="mode limit"><b>Compensação de raio</b>: corretor D não cadastrado; percurso programado</div>`);
 const pri=priorOf();
 modes.push(`<div class="mode limit"><b>Remoção de material</b>: estimada${settings.userStock?'':cur&&cur.setup?' sobre a peça do Processo':' sobre bruto estimado'}${pri.length?' depois de '+esc(pri.map(x=>x.name).join(' + ')):''}${M.hits.length?' · <span style="color:var(--status-confirm)">rápido em material na linha '+M.hits[0]+'</span>':''}</div>`);
 modes.push(`<div class="mode limit"><b>Colisão</b>: não verificada (fixação ilustrativa do Processo; cursos e dimensões da máquina não cadastrados)</div>`);
 setHtml($('modes'),modes.join(''));
 // Avisos críticos ficam sobre o 3D, sempre visíveis.
 const alerts=[];
 if(unc!==null)alerts.push(`<b>Código não interpretado na linha ${unc}</b> · ${line>=unc?'daqui em diante só visualização nominal':'a partir dela só visualização nominal'}`);
 const inSeq=cur&&(cur.setup||cur.parent&&cur.parent.setup);
 if(M.hits.length)alerts.push(inSeq&&!pri.length?`<span class="info"><b>Rápido no material estimado</b> na linha ${M.hits[0]}: o material simulado não inclui os programas anteriores da sequência; conferir antes de concluir algo</span>`:rapidAlert());
 if(cur&&cur.demo)alerts.push(`<b>Demonstração</b> · ${esc(cur.demo)}`);
 if(cur&&cur.stopprog)alerts.push(`<span class="info"><b>Programa de teste</b> · ${esc(cur.stopprog.machine.name)}: validar em bloco a bloco e com rápido reduzido. Ida à troca fora de escala no 3D.</span>`);
 const al=$('alerts');al.hidden=!alerts.length;setHtml(al,alerts.map(x=>x.startsWith('<span class="info">')?`<div class="alert info">${x}</div>`:`<div class="alert">${x}</div>`).join(''));
}
$('play').onclick=()=>playing?pause():play();
$('toStart').onclick=()=>{pause();setTime(0)};
$('timeline').oninput=e=>{if(P.stopShown||maintenanceDemo){updateUi(true);return}pause();setTime(P.total*e.target.value/1000)};
function stepBlock(dir){
 if(P.stopShown||maintenanceDemo)return;pause();const p=P.res.points;let line=p.block[P.idx];const L=P.res.lines.length;
 if(dir>0){
  // se o bloco atual ainda não terminou, termina-o; senão vai ao próximo bloco com movimento
  if(line>=0&&P.last[line]>=0&&P.time<P.t[P.last[line]]-1e-12){setTime(P.t[P.last[line]]);return}
  for(let l=line+1;l<L;l++)if(P.last[l]>=0){setTime(P.t[P.last[l]]);return}
  setTime(P.total);
 }else{
  for(let l=line-1;l>=0;l--)if(P.last[l]>=0){setTime(P.t[P.last[l]]);return}
  setTime(0);
 }
}
$('stepFwd').onclick=()=>stepBlock(1);$('stepBack').onclick=()=>stepBlock(-1);
document.addEventListener('keydown',e=>{
 if(SIM.hidden||!P.res||/INPUT|SELECT|TEXTAREA|BUTTON|SUMMARY|A/.test(e.target.tagName)||e.target.isContentEditable)return;
 if(e.key===' '){e.preventDefault();playing?pause():play()}
 else if(e.key==='.'||e.key==='PageDown'){e.preventDefault();stepBlock(1)}
 else if(e.key===','||e.key==='PageUp'){e.preventDefault();stepBlock(-1)}
});
function gotoLine(line){
 if(P.stopShown||maintenanceDemo)return;
 // linha sem movimento: vai ao fim do bloco com movimento anterior
 let l=line;while(l>=0&&P.last[l]<0)l--;pause();setTime(l>=0?P.t[P.last[l]]:0);
}

// ---------- painel de código (virtual) ----------
// Lista virtual: só as linhas visíveis existem, e os mesmos nós são reaproveitados.
const ROW=22;let curLine=-1,selRange=null,codeRange='';const codeRows=[];
function setCurrentLine(line,force){if(line===curLine&&!force)return;const changed=line!==curLine;curLine=line;const c=$('code');if(!c.offsetParent)return;$('codeSpacer').style.height=P.res.lines.length*ROW+'px';if(changed){const top=line*ROW;if(top<c.scrollTop||top>c.scrollTop+c.clientHeight-ROW*2)c.scrollTop=Math.max(0,top-c.clientHeight/3)}renderCode()}
function renderCode(){
 const c=$('code');if(!P.res||!c.offsetParent)return;const lines=P.res.lines;const sp=lines.length*ROW+'px';if($('codeSpacer').style.height!==sp)$('codeSpacer').style.height=sp;
 const a=Math.max(0,Math.floor(c.scrollTop/ROW)-5),b=Math.min(lines.length,a+Math.ceil(c.clientHeight/ROW)+10);
 const key=programEpoch+'|'+a+'|'+b+'|'+curLine+'|'+(selRange||'')+'|'+P.res.lines.length;if(key===codeRange)return;codeRange=key;
 for(let i=a,r=0;i<b;i++,r++){
  let n=codeRows[r];if(!n){n=document.createElement('div');n.append(document.createElement('span'),document.createElement('span'));n.firstChild.className='ln';c.append(n);codeRows.push(n)}
  const txt=lines[i];let cls='code-row';if(i===curLine)cls+=' cur';if(P.res.flagged[i]||(cur&&cur.resume&&cur.resume.issueLines.has(i+1)))cls+=' bad';if(/^\s*\(/.test(txt))cls+=' cmt';if(selRange&&i+1>=selRange[0]&&i+1<=selRange[1])cls+=' sel';
  if(n.dataset.line!==String(i)||n.dataset.source!==String(programEpoch)){n.dataset.source=programEpoch;n.dataset.line=i;n.style.top=i*ROW+'px';n.firstChild.textContent=i+1;n.lastChild.textContent=txt}
  n.className=cls;n.hidden=false;
 }
 for(let r=b-a;r<codeRows.length;r++)codeRows[r].hidden=true;
}
let codeScrollQueued=false;$('code').addEventListener('scroll',()=>{if(codeScrollQueued)return;codeScrollQueued=true;requestAnimationFrame(()=>{codeScrollQueued=false;renderCode()})});
$('code').addEventListener('click',e=>{const r=e.target.closest('.code-row');if(r)gotoLine(+r.dataset.line)});
$('code').addEventListener('keydown',e=>{if(e.key==='ArrowDown'){e.preventDefault();e.stopPropagation();stepBlock(1)}else if(e.key==='ArrowUp'){e.preventDefault();e.stopPropagation();stepBlock(-1)}});
// Cartões clicáveis também respondem a Enter/Espaço.
const keyActivate=root=>root.querySelectorAll('[data-id],[data-line].diag').forEach(n=>{n.tabIndex=0;n.setAttribute('role','button');n.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();n.click()}}});

// ---------- abas ----------
let activeTab='sim';
function selectTab(name,open=name!=='sim'){
 const b=SIM.querySelector('.sim-tabs button[data-sim-tab='+name+']');if(!b||b.hidden)name='sim';activeTab=name;
 $('side').hidden=!open;$('main').classList.toggle('no-panel',!open);
 $('panelTitle').textContent=({sim:'Detalhes da simulação',resume:'Retomar usinagem',stops:'Parada programada',calib:calibPlan()&&calibPlan().auto?'In-Process · acabamento':'In-Process · cavidade piloto',facing:'Faceamento multipasse',code:'Código do programa',geom:'Geometria estimada',tools:'Ferramentas',diag:'Avisos'})[name]||'Detalhes';
 SIM.querySelectorAll('.sim-tabs button[data-sim-tab]').forEach(x=>{x.setAttribute('aria-pressed',x.dataset.simTab===name&&open)});SIM.querySelectorAll('.sim-tab-panel').forEach(p=>p.hidden=p.dataset.simPanel!==name);
 if(name==='code'){curLine=-2;setCurrentLine(P.res?P.res.points.block[P.idx]:-1)}
 if(P.res&&cavityGroup)buildCavityMarks(); // contornos das cavidades só nas abas de seleção
}
SIM.querySelectorAll('.sim-tabs button[data-sim-tab]').forEach(b=>b.onclick=()=>{selectTab(b.dataset.simTab,true);$('detailsNav').open=false});
 $('closePanel').onclick=()=>{selectTab('sim',false);$('resumeTab').focus({preventScroll:true})};
 $('exportTap').onclick=exportResume;
function renderTabs(){renderTarget();renderCode();renderGeom();renderToolsTab();renderDiag();renderResume();renderPanels()}
function renderGeom(){
 const g=P.geom;const el=$('geomPanel');if(!g||g.empty){el.innerHTML='<p class="note">'+esc(g?.notes?.join(' ')||'Sem geometria reconhecida.')+'</p>';return}
 const e=g.extent;let h=`<p class="note"><b>Estimativa a partir dos percursos.</b> Não é desenho técnico: o TAP não define o bruto, o sobremetal nem a peça final.</p>`;
 if(cur&&cur.parent)h+=`<p class="note"><b>Geometria do programa original preservada</b> (${esc(cur.parent.name)}): todas as cavidades continuam representadas; só os percursos deste programa são executados. Linhas citadas abaixo são do original.</p>`;
 h+=`<h3 class="sec">Envelope usinado</h3><p class="v">${fmtN(e.w)} × ${fmtN(e.h)} mm · Z de ${fmtN(e.minZ,3)} a ${fmtN(e.maxZ,3)}${g.centered?' · centrado no zero (compatível com X/Y no centro)':' · não centrado no zero'}</p>`;
 for(const n of g.notes)h+=`<p class="note">${esc(n)}</p>`;
 if(g.patterns.length){h+='<h3 class="sec">Padrões</h3>';for(const p of g.patterns)h+=`<div class="feat" data-ids="${p.ids.join(',')}"><div class="k">${esc(p.type)} × ${p.count}${p.grid?' · grade '+p.grid[0]+' × '+p.grid[1]:''}</div><div class="v">Envelope ${fmtN(p.envelope[0])} × ${fmtN(p.envelope[1])} mm · Z mín ${fmtN(p.zMin,3)}<br>Centros X: ${p.centersX.map(v=>fmtN(v)).join('; ')}<br>Centros Y: ${p.centersY.map(v=>fmtN(v)).join('; ')}${p.pitchX?'<br>Passo X '+fmtN(p.pitchX):''}${p.pitchY?' · Passo Y '+fmtN(p.pitchY):''}</div></div>`}
 h+='<h3 class="sec">Elementos</h3>';
 for(const f of g.features)h+=`<div class="feat${selectedFeature===f.id?' sel':''}" data-id="${f.id}"><div class="k">${f.id}. ${esc(f.type)}</div><div class="v">Centro (${fmtN(f.center[0])}; ${fmtN(f.center[1])}) · envelope ${fmtN(f.envelope[0])} × ${fmtN(f.envelope[1])} mm · Z mín ${fmtN(f.zMin,3)} · T${f.tools.join(', T')} · linhas ${f.lines[0]}–${f.lines[1]}${f.innerOpening?'<br>Interno não usinado ~'+fmtN(f.innerOpening[0],1)+' × '+fmtN(f.innerOpening[1],1)+' mm':''}</div></div>`;
 for(const o of g.holes)h+=`<div class="feat${selectedFeature===o.id?' sel':''}" data-id="${o.id}"><div class="k">${o.id}. Furo</div><div class="v">(${fmtN(o.x,3)}; ${fmtN(o.y,3)}) · Ø${o.diameter?fmtN(o.diameter):' não informado'} · Z ${fmtN(o.zMin,3)} · T${o.tool} · linha ${o.line}</div></div>`;
 if(g.features.some(f=>f.innerNote))h=h.replace('<h3 class="sec">Elementos</h3>',`<h3 class="sec">Vazio interno</h3><p class="note">${esc(g.features.find(f=>f.innerNote).innerNote)}</p><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="sim-laserOpen" ${settings.laserOpen?'checked':''}> Tratar o interno das cavidades como já aberto no laser (processo usual)</label><h3 class="sec">Elementos</h3>`);
 el.innerHTML=h;
 const lo=$('laserOpen');if(lo)lo.onchange=e=>{settings.laserOpen=e.target.checked;const t=P.time;buildMaterial();setTime(t)};
 el.querySelectorAll('.feat[data-id]').forEach(n=>n.onclick=()=>selectFeature(+n.dataset.id));keyActivate(el);
}
function selectFeature(id){
 selectedFeature=selectedFeature===id?null:id;const g=P.geom;const f=g.features.find(x=>x.id===id)||g.holes.find(x=>x.id===id);
 selRange=selectedFeature&&f?(f.lines||[f.line,f.line]):null;
 if(selectedFeature)$('layerFeatures').checked=true;buildFeatures();renderGeom();
 if(selectedFeature&&f){const c=f.center||[f.x,f.y];W(c[0],c[1],f.zMin/2,view.target);view.radius=Math.max(250,(f.envelope?Math.max(...f.envelope):60)*2.6);gotoLine(selRange[0]-1)}
 draw();
}
function renderToolsTab(){
 const r=P.res;let h='<table class="mini"><thead><tr><th>T</th><th>Ø / raio</th><th>Z mín</th><th>F</th><th>S</th><th>Corte</th></tr></thead><tbody>';
 for(const t of r.summary.tools){const g=settings.tools[t.t];h+=`<tr><td><b>${t.t>=0?'T'+t.t:'—'}</b>${g&&g.name?'<br><small>'+esc(g.name)+'</small>':''}</td><td>${g&&g.diameter?'Ø'+fmtN(g.diameter)+' R'+fmtN(g.tipRadius||0):'não informado'}</td><td>${fmtN(t.zMin,3)}</td><td>${t.feeds.map(v=>fmtN(v,0)).join(', ')||'—'}</td><td>${t.rpm.map(v=>fmtN(v,0)).join(', ')||'—'}</td><td>${fmtN(t.cutLength/1000,1)} m · ${clock(t.feedTimeMin)}</td></tr>`}
 h+='</tbody></table>';
 h+=`<p class="src">Ø e raio: comentário do CAM no programa, quando existe (editável em Ajustes). F efetivo em mm/min. Tempo de corte = comprimento ÷ F programado; rápidos sem tempo porque a velocidade de rápido da máquina não está cadastrada. Montagem sugerida = descida + 10 mm (regra usual, não validação).</p>`;
 h+=`<p class="src">Tempo de corte total estimado: <b>${clock(r.summary.feedTimeMin)}</b> · rápidos: ${fmtN(r.summary.rapidLength/1000,1)} m sem tempo.</p>`;
 $('toolsPanel').innerHTML=h;
}
function renderDiag(){
 const d=P.res.diagnostics;const errors=d.filter(x=>x.severity==='erro').length;$('diagCount').textContent=errors||'';
 const groups=new Map();for(const x of d){const k=x.code+'|'+x.message;if(!groups.has(k))groups.set(k,{...x,lines:[]});groups.get(k).lines.push(x.line)}
 let h=d.length?'':'<p class="note">Nenhum aviso.</p>';
 for(const g of groups.values())h+=`<div class="diag ${g.severity}" data-line="${g.lines[0]}"><b>${esc(g.severity==='erro'?'Não interpretado':g.severity==='aviso'?'Atenção':'Info')}</b> · ${esc(g.message)}<code>Linha ${g.lines.slice(0,8).join(', ')}${g.lines.length>8?' … ('+g.lines.length+')':''}: ${esc(g.text)}</code></div>`;
 h+=`<p class="src">Código não interpretado não gera movimento. Nada aqui é enviado à máquina.</p>`;
 $('diagPanel').innerHTML=h;$('diagPanel').querySelectorAll('.diag').forEach(n=>n.onclick=()=>{gotoLine(+n.dataset.line-1);SIM.querySelector('.sim-tabs button[data-sim-tab=code]').click()});keyActivate($('diagPanel'));
}

// ---------- peça anterior (material antes deste programa) ----------
// Programas que a peça já recebeu (ex.: desbaste) são usinados no bruto antes deste, só para o material e o aviso de rápido.
// Guardados no programa de origem (vale para os derivados). Nada é inventado: sem eles, o material é o bruto estimado.
function priorOf(){const r=cur&&(cur.parent||cur);return r&&r.prior||[]}
function rapidAlert(){
 const line=M.hits[0],txt=P.res&&P.res.lines[line-1]?P.res.lines[line-1].trim():'';const more=M.hits.length>1?' (+'+(M.hits.length-1)+')':'';
 const n=/^\s*N(\d+)/i.exec(txt);const derived=!!(cur&&cur.parent);const pri=priorOf();
 const what=derived?(n?`bloco N${n[1]} copiado do original ${esc(cur.parent.name)}: o original faz o mesmo movimento`:'bloco montado na transição'):'movimento do próprio programa';
 const unk=(M.prior||[]).flatMap(x=>x.unknown.map(t=>'T'+t+' de '+x.name));
 let h=`<b>Rápido dentro do material</b> na linha ${line}${more} · <code>${esc(txt.slice(0,40))}</code> · ${what}.`;
 if(pri.length)h+=` Material: peça depois de ${esc(pri.map(x=>x.name).join(' + '))}${unk.length?' (sem diâmetro no cabeçalho: '+esc(unk.join(', '))+'; estimado com 1 mm)':''}. Conferir antes de executar.`;
 else h+=` O material simulado é o bruto estimado, sem laser nem desbaste anteriores: o espaço livre não está confirmado. <button class="btn btn-link" type="button" data-prior-open>Carregar a peça anterior</button>`;
 return h;
}
async function addPrior(files){
 const root=cur&&(cur.parent||cur);if(!root||!files.length)return;root.prior=root.prior||[];
 for(const f of files){const bytes=new Uint8Array(await f.arrayBuffer());let sha=null;try{sha=await CNCInterpreter.sha256Hex(bytes)}catch{}if(!root.prior.some(x=>x.sha&&x.sha===sha))root.prior.push({name:f.name,sha,bytes})}
 const t=P.time;buildMaterial();setTime(t);renderSettings();updateModes();
}
function clearPrior(){const root=cur&&(cur.parent||cur);if(!root)return;root.prior=[];const t=P.time;buildMaterial();setTime(t);renderSettings();updateModes()}
$('priorInput').onchange=e=>{const fs=[...e.target.files];e.target.value='';addPrior(fs)};
SIM.addEventListener('click',e=>{if(e.target.closest&&e.target.closest('[data-prior-open]'))$('priorInput').click()});

// ---------- ajustes ----------
function renderSettings(){
 const s=settings.stock;const z=settings.zero;
 let h=`<h3 class="sec">Bruto</h3><p class="src">${esc(settings.userStock?'Informado no simulador.':s.source)}</p><div class="field-grid">
  <label>Comprimento X (mm)<input type="number" id="sim-sW" value="${s.w}" min="1" step="0.1"></label>
  <label>Largura Y (mm)<input type="number" id="sim-sH" value="${s.h}" min="1" step="0.1"></label>
  <label>Espessura (mm)<input type="number" id="sim-sT" value="${s.t}" min="0.1" step="0.01"></label></div>
  <h3 class="sec">Peça anterior</h3><p class="src">${priorOf().length?'Antes deste programa: '+esc(priorOf().map(x=>x.name).join(' + '))+'. Mesmo zero peça; ferramentas do cabeçalho de cada programa.':'Nenhum programa anterior: material = bruto estimado.'}</p>
  <p class="resume-actions"><button class="btn" type="button" data-prior-open>Abrir TAP anterior…</button>${priorOf().length?'<button class="btn" type="button" id="sim-priorClear">Limpar</button>':''}</p>
  <h3 class="sec">Zero peça</h3><p class="src">Sugerido: X/Y no centro do bruto, Z no topo. Ajuste se o programa usar outra referência.</p><div class="field-grid">
  <label>Centro do bruto X (mm)<input type="number" id="sim-sCx" value="${s.cx}" step="0.1"></label>
  <label>Centro do bruto Y (mm)<input type="number" id="sim-sCy" value="${s.cy}" step="0.1"></label>
  <label>Topo em Z (mm)<input type="number" id="sim-sTop" value="${z.topZ}" step="0.01"></label></div>
  <h3 class="sec">Ferramentas</h3><table class="mini"><thead><tr><th>T</th><th>Ø</th><th>Raio de ponta</th><th>Origem</th></tr></thead><tbody>`;
 for(const t of P.res.summary.tools){if(t.t<0)continue;const g=settings.tools[t.t]||{};h+=`<tr><td>T${t.t}</td><td><input type="number" data-t="${t.t}" data-k="diameter" value="${g.diameter??''}" min="0" step="0.01" placeholder="?"></td><td><input type="number" data-t="${t.t}" data-k="tipRadius" value="${g.tipRadius??''}" min="0" step="0.01" placeholder="?"></td><td><small>${esc(g.source||'não informado')}</small></td></tr>`}
 h+=`</tbody></table>
  <h3 class="sec">Programa</h3><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="sim-sSkip" ${settings.blockSkip?'checked':''}> Pular blocos com “/” (salto de bloco ligado)</label>
  <label style="display:flex;gap:6px;align-items:center;margin-top:6px"><input type="checkbox" id="sim-sM1" ${settings.optionalStop?'checked':''}> Parada opcional (M1) ligada</label>
  <p style="margin-top:12px"><button class="btn btn-primary" id="sim-applySettings">Aplicar e recalcular</button></p>
  <p class="src">Máquina: FANUC Series 0i-MF Plus (3 eixos). Cursos, mesa, cone, velocidade de rápido e corretores reais não estão cadastrados; por isso limites e colisão não são verificados.</p>`;
 $('settingsBody').innerHTML=h;
 $('applySettings').onclick=applySettings;const pc=$('priorClear');if(pc)pc.onclick=clearPrior;
}
function applySettings(){
 const num=id=>parseFloat($(id).value);
 const s={w:num('sW'),h:num('sH'),t:num('sT'),cx:num('sCx'),cy:num('sCy'),source:'informado no simulador'};
 if(![s.w,s.h,s.t,s.cx,s.cy].every(Number.isFinite)||s.w<=0||s.h<=0||s.t<=0){$('settingsMsg').textContent='Confira as medidas do bruto: comprimento, largura e espessura maiores que zero.';return}
 $('settingsMsg').textContent='';
 settings.stock=s;settings.userStock=true;settings.zero.topZ=Number.isFinite(num('sTop'))?num('sTop'):0;
 $('settingsBody').querySelectorAll('input[data-t]').forEach(inp=>{const t=+inp.dataset.t,k=inp.dataset.k;const v=parseFloat(inp.value);settings.tools[t]=settings.tools[t]||{source:'informado no simulador'};if(Number.isFinite(v)){if(settings.tools[t][k]!==v)settings.tools[t].source='informado no simulador';settings.tools[t][k]=v}});
 const opt=$('sM1').checked;if(opt!==settings.optionalStop){settings.optionalStop=opt;prepareStops();renderSimPanel()}
 const skip=$('sSkip').checked;
 if(skip!==settings.blockSkip){settings.blockSkip=skip;const keepStock=settings.stock,keepTools=settings.tools;openProgram(cur);settings.stock=keepStock;settings.userStock=true;settings.tools=keepTools;return}
 toolShapeFor=undefined;busy('Recalculando…');post({type:'infer',tools:settings.tools});
}

// ---------- camadas, exportação ----------
$('layerPath').onchange=e=>{pathAll.visible=pathDone.visible=e.target.checked;draw()};
$('layerMaterial').onchange=()=>{syncMaterialVisibility();draw()};
$('layerFeatures').onchange=e=>{featureGroup.visible=e.target.checked;draw()};
$('layerMachine').onchange=e=>{machineGroup.visible=e.target.checked;draw()};
$('layerHud').onchange=e=>{$('hud').hidden=!e.target.checked||!P.res};
$('exportGeom').onclick=()=>{
 if(!P.geom)return;const g=P.geom;
 const data={tipo:'geometria reconhecida a partir do programa CNC',aviso:'ESTIMATIVA derivada dos percursos. Não é desenho técnico; o programa não define bruto, sobremetal nem peça final.',
  programa:{arquivo:cur.name,sha256:cur.sha,linhas:P.res.lines.length},gerado:new Date().toISOString(),bruto:settings.stock,zero:settings.zero,ferramentas:settings.tools,
  envelope:g.extent,centradoNoZero:g.centered,elementos:g.features,furos:g.holes,padroes:g.patterns,observacoes:g.notes};
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.download=cur.name.replace(/\.[^.]+$/,'')+'_geometria_estimada.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
};

// ---------- abrir arquivo / arrastar / exemplos ----------
$('fileInput').onchange=e=>{if(e.target.files.length)addFiles([...e.target.files]);e.target.value=''};
let dragDepth=0;
addEventListener('dragenter',e=>{if(!SIM.hidden&&[...e.dataTransfer.types].includes('Files')){dragDepth++;$('dropOverlay').hidden=false}});
addEventListener('dragleave',()=>{if(--dragDepth<=0){dragDepth=0;$('dropOverlay').hidden=true}});
addEventListener('dragover',e=>{if(!SIM.hidden)e.preventDefault()});
addEventListener('drop',e=>{if(SIM.hidden)return;e.preventDefault();dragDepth=0;$('dropOverlay').hidden=true;if(e.dataTransfer.files.length)addFiles([...e.dataTransfer.files])});
// Programas da OS: o site já carrega o texto de cada TAP; os bytes são remontados (CRLF, windows-1252)
// e conferidos pelo SHA-256 do original antes de dizer que é o original.
const CP1252={0x20AC:0x80,0x201A:0x82,0x0192:0x83,0x201E:0x84,0x2026:0x85,0x2020:0x86,0x2021:0x87,0x02C6:0x88,0x2030:0x89,0x0160:0x8A,0x2039:0x8B,0x0152:0x8C,0x017D:0x8E,0x2018:0x91,0x2019:0x92,0x201C:0x93,0x201D:0x94,0x2022:0x95,0x2013:0x96,0x2014:0x97,0x02DC:0x98,0x2122:0x99,0x0161:0x9A,0x203A:0x9B,0x0153:0x9C,0x017E:0x9E,0x0178:0x9F};
function bytesFromLines(lines,sep){
 const text=lines.join(sep);const out=new Uint8Array(text.length);
 for(let i=0;i<text.length;i++){const c=text.charCodeAt(i);out[i]=c<0x100?c:(CP1252[c]??0x3F)}
 return out;
}
async function loadExample(name){
 if(typeof SIM_SOURCES==='undefined')return;
 const src=await SIM_SOURCES.load(name);if(!src)return;
 let bytes=null,origin='texto do programa no site (não conferido com o original)';
 for(const sep of ['\r\n','\n']){const b=bytesFromLines(src.lines,sep);let sha=null;try{sha=await CNCInterpreter.sha256Hex(b)}catch{}if(sha&&sha===src.sha256){bytes=b;origin='programa original da OS 10-713 (SHA-256 conferido)';break}if(!bytes)bytes=b}
 await addProgram(name,bytes,origin);
}
function listPrograms(){return typeof SIM_SOURCES==='undefined'?[]:SIM_SOURCES.names}
$('exampleSelect').innerHTML+=listPrograms().map(n=>`<option value="${esc(n)}">${esc(n)}</option>`).join('');
$('exampleSelect').onchange=e=>{if(e.target.value)loadExample(e.target.value);e.target.value=''};
$('quickExamples').innerHTML=['O001.TAP','O002.TAP','O003.TAP','O0011.TAP','O0020.TAP'].filter(n=>listPrograms().includes(n)).map(n=>`<button class="btn" data-ex="${n}">${n.replace('.TAP','')}</button>`).join('');
$('quickExamples').querySelectorAll('button').forEach(b=>b.onclick=()=>loadExample(b.dataset.ex));

// ---------- vista no site: Processo | Simulador CNC ----------
// Troca de vista no mesmo documento: a jornada fica intacta (nada é recarregado nem apagado).
function showSimulator(on){setTimeout(()=>{try{syncOsBarTarget()}catch{}},0);
 if(embedded){if(!on)return;closeInProcess()}
 if(on===!SIM.hidden)return;
 if(!on)pause();
 if(on&&typeof stopAnimation==='function')stopAnimation(); // play da jornada não corre por trás
 SIM.hidden=!on;document.body.classList.toggle('sim-mode',on);measureTop();
 document.querySelectorAll('[data-site-view]').forEach(a=>{if(a.dataset.siteView===(on?'simulador':'processo'))a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')});
 if(on&&renderer)resize();
 window.scrollTo(0,0);
}
// Altura da barra do site (muda com a largura e a orientação do celular).
function measureTop(){const top=document.querySelector('.topbar');if(top)document.documentElement.style.setProperty('--sim-top',top.offsetHeight+'px')}
addEventListener('resize',()=>{if(!SIM.hidden)measureTop()});
function route(){if(embedded&&location.hash==='#processo')return;if(embedded)closeInProcess();showSimulator(location.hash==='#simulador')}
addEventListener('hashchange',route);
// Abre o programa da etapa atual da jornada no simulador.
async function openFromProcess(name){if(location.hash!=='#simulador')location.hash='#simulador';showSimulator(true);if(!cur||cur.name!==name)await loadExample(name)}
// Programa de um processo local (#processos): bytes originais importados pela engenharia, sem passar pela OS 10-713.
async function openLocal(name,bytes,local,tab){if(location.hash!=='#simulador')location.hash='#simulador';showSimulator(true);requestedProcessTab=tab&&tab!=='sim'?tab:null;if(tab==='facing')FC.want=true;await addProgram(name,bytes,'importado no processo '+(local.label||''),{local})}
queueMicrotask(route); // depois de todo o fragmento (a cena declara renderer abaixo)

window.CNCSim={get state(){return {loaded:!!P.res,geom:!!P.geom,idx:P.idx,time:P.time,total:P.total,line:P.res?P.res.points.block[P.idx]+1:null,playing,program:cur&&cur.name,sha:cur&&cur.sha,removed:M.removed,materialDone:M.done,materialSwept:M.swept,features:P.geom?P.geom.features.length:0,holes:P.geom?P.geom.holes.length:0,patterns:P.geom?P.geom.patterns:[],diagnostics:P.res?P.res.diagnostics.length:0,firstUncertainLine:P.res?P.res.firstUncertainLine:null,resume:resumeState(),...panelState()}},selectTab,cavityScreen,loadExample,openFromProcess,showSimulator,setTime:t=>setTime(t),stepBlock,play,pause,
 // Testes: espera o material alcançar o tempo mostrado; impressão digital do material no Worker.
 view:()=>view?{yaw:view.yaw,pitch:view.pitch,radius:view.radius,tx:view.target.x,ty:view.target.y,tz:view.target.z}:null,
 materialIdle:whenMaterialIdle,materialHash:()=>whenMaterialIdle().then(()=>new Promise(r=>{hashWaiters.push(r);post({type:'mat-hash',gen:M.gen})}))};

