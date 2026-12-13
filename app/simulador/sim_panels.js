/* Simulador CNC · painéis da apresentação: progresso, parada M0, paradas programadas (insertos),
 * calibração da cavidade piloto (acabamento) e seleção de cavidades direto no 3D.
 * Fragmento do mesmo escopo de simulador_ui.js, simulador_scene.js e resume_ui.js (build).
 * Regras: progresso da simulação não é progresso da fabricação; nada altera TAP original, corretor ou máquina;
 * programas com M0 de demonstração nunca são exportados como TAP; relatório JSON não executável é permitido.
 */

// ---------- programa da OS pelo SHA-256 (setup do Processo) ----------
let osShas=null;
async function osProgramBySha(sha){
 if(!sha||typeof SIM_SOURCES==='undefined')return null;
 if(!osShas){osShas=new Map();for(const n of SIM_SOURCES.names){try{const s=await SIM_SOURCES.load(n);if(s&&s.sha256)osShas.set(s.sha256,n)}catch{}}}
 const name=osShas.get(sha);return name?{name}:null;
}

// ---------- cavidades: contorno, tempo de corte e conclusão na simulação ----------
// Cavidade física = trechos de corte no mesmo lugar (ex.: O005 faz os passes 0,3 / 0,1 / 0,0 em todas as cavidades,
// em três voltas). Numeração = ordem da primeira passagem no programa. Retomada e piloto escolhem cavidades físicas.
function prepareCavities(){
 const p=P.res.points;const regions=P.res.resume?P.res.resume.cavities:[];
 // O007 corta cantos isolados; ciclos de furação não são cavidades piloto de acabamento.
 const source=cur.parent||cur,os=source.os;
 const plan=os&&typeof PROCESS_CONFIG!=='undefined'&&PROCESS_CONFIG.calibration_plans&&PROCESS_CONFIG.calibration_plans[os.name];
 const canonical=!!(plan&&typeof DATA!=='undefined'&&DATA.contours);
 const grouped=canonical?CNCPhysical.group(P.res,regions,DATA.contours,plan.tool_id):null;
 P.processCavities=canonical;P.physicalStats=grouped?grouped.stats:null;
 const reg=grouped?[]:regions.map(c=>{
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity,cut=0;
  for(let i=Math.max(1,c.points[0]);i<=c.points[1];i++){const k=p.kind[i];if(!(k===1||k===2||k===4))continue;const x=p.x[i],y=p.y[i];
   if(Number.isFinite(x)&&Number.isFinite(y)){x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y)}
   const a=i-1;if(Number.isFinite(p.x[a])&&Number.isFinite(x)&&p.feed[i]>0){const len=Math.hypot(x-p.x[a],y-p.y[a],p.z[i]-p.z[a]);if(Number.isFinite(len))cut+=len/p.feed[i]}}
  const g=CNCGeometry.toolGeom(settings.tools,c.tool);const r=g.known?g.R:0;
  return {region:c,bbox:[x0-r,y0-r,x1+r,y1+r],center:[(x0+x1)/2,(y0+y1)/2],cutMin:cut}});
 const inside=(pt,b)=>pt[0]>=b[0]&&pt[0]<=b[2]&&pt[1]>=b[1]&&pt[1]<=b[3];
 const phys=grouped?grouped.cavities:[];
 for(const r of reg){
  let g=phys.find(f=>inside(r.center,f.bbox)&&inside(f.center,r.bbox));
  if(!g){g={id:phys.length+1,regions:[],bbox:r.bbox.slice(),center:r.center.slice(),zMax:-Infinity,zMin:Infinity,cutMin:0,endPt:0,tool:r.region.tool,n:{},lines:{}};phys.push(g)}
  const c=r.region;g.regions.push(c.id);g.cutMin+=r.cutMin;g.endPt=Math.max(g.endPt,c.points[1]);g.zMax=Math.max(g.zMax,c.zMax);g.zMin=Math.min(g.zMin,c.zMin);
  g.bbox=[Math.min(g.bbox[0],r.bbox[0]),Math.min(g.bbox[1],r.bbox[1]),Math.max(g.bbox[2],r.bbox[2]),Math.max(g.bbox[3],r.bbox[3])];
  if(g.regions.length===1){g.n=Object.assign({},c.n);g.lines=Object.assign({},c.lines);g.points=c.points.slice()}else{g.n.end=c.n.end;g.lines.end=c.lines.end;g.points=[g.points[0],c.points[1]]}
 }
 P.phys=phys;P.ownCav=phys;P.multiPass=phys.length!==regions.length;
 // Programa derivado: a geometria (contornos e números) é a do original; executadas = as escolhidas.
 const parent=cur.parent;
 if(parent&&parent.cavGeo&&cur.ids){P.cavGeo=parent.cavGeo;P.execIds=new Set(cur.ids);P.idMap=canonical?phys.map(c=>parent.cavGeo.find(g=>g.contourId===c.contourId)?.id):cur.ids.slice().sort((a,b)=>a-b)}
 else{P.cavGeo=phys;P.execIds=null;P.idMap=phys.map(c=>c.id)}
 P.cavDoneCount=-1;
}
// Cavidades físicas → trechos do interpretador (o gerador da retomada trabalha por trecho).
function regionIdsFor(ids){const ph=P.phys||[];return ids.flatMap(id=>ph[id-1]?ph[id-1].regions:[]).sort((a,b)=>a-b)}
// Cavidades concluídas na simulação (numeração do original): fim da cavidade já alcançado pelo relógio.
function simDoneCount(){const own=P.ownCav||[];let n=0;for(const c of own)if(P.t[c.endPt]<=P.time+1e-12)n++;return n}
function simDoneIds(){return new Set((P.ownCav||[]).filter(c=>P.t[c.endPt]<=P.time+1e-12).map(c=>(P.idMap||[])[c.id-1]??c.id))}
function selectionCutMin(ids){const geo=P.phys||[];return ids.reduce((a,id)=>a+(geo[id-1]?geo[id-1].cutMin:0),0)}

// ---------- M0 / M1 ----------
function prepareStops(){
 const r=P.res;const found=CNCPlan.findStops(r.lines,{blockSkip:settings.blockSkip});
 const stops=[];
 for(const f of found){
  if(f.code==='M1'&&!settings.optionalStop)continue;
  // A parada acontece depois de todo movimento das linhas anteriores ao bloco do M0.
  let l=f.line;while(l>=0&&P.last[l]<0)l--;const idx=l>=0?P.last[l]:0;
  stops.push(Object.assign({},f,{idx,t:l>=0?P.t[idx]:0}));
 }
 stops.sort((a,b)=>a.t-b.t||a.line-b.line);P.stops=stops;P.stopCursor=0;P.allStops=found;P.stopShown=null;
}
function hideStop(){if(P.stopShown){P.stopShown=null;$('stopCard').hidden=true}}
function showStop(st){
 P.stopShown=st;const done=simDoneCount();const total=(P.ownCav||[]).length;
 $('stopCode').textContent=st.code==='M1'?'M1':'M0';
 $('stopTitle').textContent=st.code==='M1'?'Parada opcional':'Parada do programa';
 $('stopReason').textContent=st.reason?st.reason:'Motivo não informado no programa';
 $('stopLine').textContent=(st.code==='M1'?'M1 · parada opcional':'M0 · parada do programa')+' na linha '+(st.line+1)+(st.reason?'':' (sem comentário junto da parada)')+'.';
 const ids=P.idMap||[];
 $('stopDone').textContent=total?done+' de '+total+(P.execIds&&done?' · '+rangeText(ids.slice(0,done)):''):'—';
 const next=ids[done];
 $('stopNext').textContent=st.t>=P.total-1e-12?'Fim do programa':next!==undefined?String(next):'—';
 $('stopNote').textContent=cur&&cur.stopprog?'Na máquina: ferramenta na posição de troca da '+cur.stopprog.machine.name+', spindle e refrigeração desligados. Trocar ou girar os insertos; Cycle Start continua.':cur&&cur.kind==='pilot'?'Na máquina: medir as cotas da cavidade antes de liberar as demais. Aqui: registre na aba In-Process.':'Posição, ferramenta e material preservados. A simulação só continua com a sua ação.';
 {const seg=nextPlanSegmentText(next);if(seg)$('stopNote').textContent+=' Próximo trecho'+seg+'.'}
 $('stopReplan').hidden=!(cur&&cur.kind==='plan');
 $('stopCard').hidden=false;$('stopCard').querySelector('.sim-stop-more').open=false;$('continue').focus({preventScroll:true});
}
$('continue').onclick=()=>{const st=P.stopShown;hideStop();if(st&&st.t<P.total-1e-12)play()};
$('stopReplan').onclick=()=>{const done=simDoneCount();const src=cur.parent;if(!src)return;const pl=planOf(planKey(src));pl.stops=CNCPlan.replanFrom(pl.stops,src.cavGeo.length,done,pl.every,pl.action);savePlan(src.name,pl);hideStop();
 programs.includes(src)&&(refreshProgramSelect(src),openProgram(src));setTimeout(()=>selectTab('stops'),0)};

// ---------- KPIs (máx. ~10×/s durante o play; só texto que muda) ----------
const setText=(id,v)=>{const el=$(id);if(el&&el.textContent!==v)el.textContent=v};
function updateKpis(i){
 const p=P.res.points;let t=p.tool[i];const line=p.block[i];const m=line>=0?modalAt(line):null;let nextTool=false;
 if(!(t>=0)){const f=(P.res.summary.tools||[]).find(x=>x.t>=0);if(f){t=f.t;nextTool=true}}const g=settings.tools[t];
 setText('kTool',t>=0?'T'+t+(g&&g.diameter?' · Ø'+fmtN(g.diameter)+(g.tipRadius?' R'+fmtN(g.tipRadius):''):'')+(nextTool?' (a seguir)':''):'Sem ferramenta');
 setText('kFeed',m&&Number.isFinite(m.F)?fmtN(m.F,0)+(m.feedMode===95?' mm/rot':' mm/min'):'—');
 setText('kRpm',m&&Number.isFinite(m.S)?fmtN(m.S,0)+' rpm':'—');
 setText('kElapsed',clock(P.time));setText('kLeft',clock(Math.max(0,P.total-P.time)));
 const total=(P.ownCav||[]).length;$('kCavBox').hidden=total<2;
 if(total>=2){const n=simDoneCount();setText('kCav',n+' de '+total+(P.execIds?' selecionadas':''));const w=Math.round(n/total*100)+'%';const bar=$('kCavBar');if(bar.style.width!==w)bar.style.width=w;
  if(n!==P.cavDoneCount){P.cavDoneCount=n;buildCavityMarks();renderSimPanel()}}
}

// ---------- seleção de cavidades direto no 3D ----------
let pickDown=null;
function installPicking(){
 const el=renderer.domElement;if(el._pick)return;el._pick=true;
 el.addEventListener('pointerdown',e=>{pickDown={x:e.clientX,y:e.clientY,t:performance.now()}});
 el.addEventListener('pointerup',e=>{const d=pickDown;pickDown=null;if(!d||Math.hypot(e.clientX-d.x,e.clientY-d.y)>6||performance.now()-d.t>600)return;
  const id=pickCavity(e.clientX,e.clientY);if(id===null)return;onCavityPick(id,e.shiftKey,e.ctrlKey||e.metaKey)});
 el.addEventListener('pointermove',e=>{if(e.buttons||!(activeTab==='resume'||activeTab==='stops'||activeTab==='calib'))return;const id=pickCavity(e.clientX,e.clientY);el.style.cursor=id===null?'':'pointer'});
}
const ray=new THREE.Raycaster(),ndc=new THREE.Vector2(),plane=new THREE.Plane(new THREE.Vector3(0,1,0),0),hit=new THREE.Vector3();
function pickCavity(cx,cy){
 const geo=P.cavGeo||[];if(geo.length<2||!camera)return null;const r=renderer.domElement.getBoundingClientRect();
 ndc.set((cx-r.left)/r.width*2-1,-(cy-r.top)/r.height*2+1);ray.setFromCamera(ndc,camera);
 // Primeiro os números (sprites), depois o plano do topo da peça.
 if(cavityGroup){const hits=ray.intersectObjects(cavityGroup.children.filter(o=>o.isSprite),false);if(hits.length)return hits[0].object.userData.cavity}
 plane.constant=-settings.zero.topZ;if(!ray.ray.intersectPlane(plane,hit))return null;const X=hit.x,Y=-hit.z;
 let best=null,bd=Infinity;for(const c of geo){const [x0,y0,x1,y1]=c.bbox;if(X>=x0&&X<=x1&&Y>=y0&&Y<=y1){const d=Math.hypot(X-c.center[0],Y-c.center[1]);if(d<bd){bd=d;best=c.id}}}
 return best;
}
// Posição na tela do centro de uma cavidade (no topo da peça): usada pelos testes de clique no 3D.
function cavityScreen(id){const c=(P.cavGeo||[]).find(g=>g.id===id);if(!c||!camera)return null;const v=new THREE.Vector3(c.center[0],settings.zero.topZ,-c.center[1]).project(camera);const r=renderer.domElement.getBoundingClientRect();return {x:r.left+(v.x+1)/2*r.width,y:r.top+(1-v.y)/2*r.height}}
function onCavityPick(id,shift,ctrl){
 if(activeTab==='resume'&&!(cur&&cur.resume)&&!P.execIds){toggleCavity(id,shift);return}
 if(activeTab==='stops'&&!cur.parent){const pl=planOf(planKey(cur));pl.stops=CNCPlan.toggle(pl.stops,P.ownCav.length,id,pl.action);savePlan(planKey(cur),pl);renderStops();buildCavityMarks();return}
 if(activeTab==='calib'&&calibActive()&&!cur.parent){calibSetPilot(id);return}
}

// ---------- painéis ----------
function resetPanels(){if(P.stopShown)hideStop();P.stops=[];P.stopCursor=0;P.cavGeo=null;P.ownCav=null;P.phys=null;P.execIds=null}
function renderPanels(){
 installPicking();
 const cal=calibPlan();$('calibTab').hidden=!cal;if(!cal&&activeTab==='calib')selectTab('sim');
 renderSimPanel();renderStops();renderCalib();
}
function renderSimPanel(){
 const el=$('simPanel');if(!el||!P.res)return;const total=(P.ownCav||[]).length;const n=simDoneCount();
 const su=cur.setup||(cur.parent&&cur.parent.setup);
 let h='';
 if(total>=2){const pct=Math.round(n/total*100);
  h+=`<section class="card"><h3>Progresso da simulação</h3><div class="big-progress"><b>${n} de ${total}</b><span>${P.execIds?'cavidades selecionadas':'cavidades'}</span><em>${pct}%</em></div><div class="bar"><i style="width:${pct}%"></i></div>
   <p class="src">Progresso da <b>simulação</b>, não da fabricação: a peça real só é registrada no Processo pelo operador.</p></section>`}
 if(su)h+=`<section class="card"><h3>Setup do Processo</h3><p class="v"><b>${esc(su.opTitle)} · ${esc(su.title)}</b><br>${esc(su.fix)}</p><p class="src">Mesma montagem da vista 3D do Processo, ligada a este programa pelo cadastro da OS (SHA-256 do original). Fixação ilustrativa; colisão não verificada.</p><button class="btn btn-link" id="sim-goStep">Ver esta etapa no Processo</button></section>`;
 else h+=`<section class="card"><h3>Setup</h3><p class="src">Programa fora do cadastro da OS: bruto estimado pelos percursos e mesa ilustrativa. Ajuste em Configurações avançadas.</p></section>`;
 const stops=P.allStops||[];
 if(stops.length)h+=`<section class="card"><h3>Paradas no programa</h3>${stops.map(s=>`<p class="v"><b>${s.code}</b> · linha ${s.line+1}${s.reason?' · '+esc(s.reason):''}${s.code==='M1'&&!settings.optionalStop?' <small>(parada opcional desligada)</small>':''}</p>`).join('')}<p class="src">A simulação para em todo M0, em qualquer velocidade, e só continua pelo botão. M1 só para com a parada opcional ligada (Configurações avançadas).</p></section>`;
 const tool=(P.res.summary.tools||[]).filter(t=>t.t>=0);
 if(tool.length)h+=`<section class="card"><h3>Ferramentas do programa</h3>${tool.map(t=>{const g=settings.tools[t.t];const ins=toolInserts(t.t);return `<p class="v"><b>T${t.t}</b>${g&&g.diameter?' · Ø'+fmtN(g.diameter)+(g.tipRadius?' R'+fmtN(g.tipRadius):' R0'):''}${g&&g.name?' · '+esc(g.name):''}${ins&&ins.inserts?'<br><small>'+esc(ins.head||'')+' · '+ins.inserts+' insertos'+(ins.turned_together?', normalmente virados juntos':'')+' (cadastro)</small>':''}</p>`}).join('')}</section>`;
 h+=`<section class="card tip"><h3>Proposta de melhoria</h3><p class="v">Ferramentas com comprimento referenciado (preset) podem reduzir zeramentos repetidos depois de virar a peça.</p><a class="btn btn-link" href="#melhorias">Ver proposta de preset padronizado</a></section>`;
 setHtml(el,h);
 const go=$('goStep');if(go)go.onclick=()=>{const ph=su.phase;location.hash='#processo';setTimeout(()=>{if(window.columbiaDemo){columbiaDemo.selectPhase(ph);if(window.columbiaJourney&&columbiaJourney.render)columbiaJourney.render()}},50)};
}

// ---------- paradas programadas (insertos) ----------
const PL={};
// Chave do plano: o nome do programa da OS; processo local usa a própria chave (mesmo nome de arquivo em outra peça não se mistura).
const planKey=e=>e?(e.local&&e.local.planKey)||e.name:'';
function planDefaults(name){
 const own=P.ownCav||[];const tool=own.length?own[0].tool:null;const u=String(name).startsWith('proc:')?null:PROCESS_CONFIG.insert_usage;
 const every=u&&u.tool_id===tool&&Number.isFinite(u.review_after_cavities)?u.review_after_cavities:null;
 return {every,everySource:every?u.source:null,action:'virar',stops:every?CNCPlan.everyN(own.length,every,'virar'):[],cost:null,tool};
}
function planOf(name){if(!PL[name]){const saved=QualityStore.get('plans',name);PL[name]=saved&&Array.isArray(saved.stops)?saved:planDefaults(name)}return PL[name]}
function savePlan(name,pl){generationEpoch++;busy(null);PL[name]=pl;QualityStore.put('plans',name,pl)}
function planStopAfter(id){if(!cur||activeTab!=='stops')return false;const name=planKey(cur.parent||cur);const pl=PL[name];return !!(pl&&pl.stops.some(s=>s.after===id))}
function nextPlanSegmentText(next){if(!cur||cur.kind!=='plan'||!cur.parent)return '';const pl=PL[planKey(cur.parent)];if(!pl)return '';const seg=CNCPlan.segments(cur.parent.cavGeo.length,pl.stops).find(s=>s.from===next);return seg?' (cavidades '+seg.from+(seg.to>seg.from?'–'+seg.to:'')+' até '+(seg.stop?'a próxima parada':'o fim')+')':''}
// renderStops e a parada programada por máquina: tool_stop_ui.js
function insertRealUsage(tool){
 try{if(typeof InsertUsageDomain==='undefined'||typeof tooling==='undefined')return null;const s=InsertUsageDomain.statistics(tooling.store,tooling.jobMachineId,tool);const u=InsertUsageDomain.get(tooling.store,tooling.jobMachineId,tool);
  const cav=s.total+(u&&Number.isFinite(u.count)?u.count:0);if(!s.cycles&&!cav)return null;return {turns:s.turns,replacements:s.replacements,cavities:cav}}catch{return null}
}

function exportPlanReport(){
 const source=cur.parent||cur;const plan=PL[planKey(source)]||planOf(planKey(source));
 const data={tipo:'Planejamento demonstrativo de paradas',executavel:false,aviso:'NAO EXECUTAVEL. NAO USAR NA MAQUINA. Posicao de manutencao e retomada nao validadas.',origem:{arquivo:source.name,sha256:source.sha},gerado:new Date().toISOString(),perfilMaquina:null,paradas:plan.stops.map(s=>Object.assign({},s))};
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.download=source.name.replace(/\.[^.]+$/,'')+'_PLANEJAMENTO_NAO_EXECUTAVEL.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}

// ---------- resultado de geração com etiqueta (paradas planejadas) ----------
async function onTaggedResult(r){
 const source=cur;const root=source.parent||source;
 if(r.tag==='plan'){
  const name=root.name.replace(/\.[^.]+$/,'')+'_PARADAS_DEMO.TAP';
  await addProgram(name,textBytes(r.text),'demonstração: '+r.inserted.length+' parada(s) M0 planejada(s) em '+root.name+' — não é programa de produção',{parent:root,kind:'plan',demo:'paradas M0 planejadas; sem posição de manutenção; não exportável',ids:null});
 }
}

// ---------- In-Process: calibração da cavidade piloto (só acabamento: O005/T8 Ø25 e O007/T6 raios) ----------
// Gera programas de TESTE a partir do original (CNCCalibration: todos os passes da cavidade, reinterpretado e conferido).
// Registro dimensional: tentativas acumuladas (nunca sobrescritas). Corretor: só registro e sugestão; nada é aplicado na máquina.
function calibProgram(){return cur?(cur.parent?cur.parent:cur):null}
function calibPlan(){const c=calibProgram();const os=c&&c.os;const plans=typeof PROCESS_CONFIG!=='undefined'&&PROCESS_CONFIG.calibration_plans;return os&&plans&&plans[os.name]?Object.assign({program:os.name},plans[os.name]):null}
function calibKey(){const p=calibPlan();return p?p.program+'|T'+p.tool_id:null}
function calibActive(){return !!calibPlan()}
function calibRec(){const k=calibKey();return k?(QualityStore.get('calibrations',k)||{}):{}}
function calibPilot(){const r=calibRec();return Number.isInteger(r.pilot)?r.pilot:null}
function calibReleased(){return !!calibRec().released}
function calibMark(patch){const k=calibKey();if(!k)return;QualityStore.update('calibrations',k,r=>Object.assign(r,patch,{updatedAt:new Date().toISOString()}));renderCalib();buildCavityMarks()}
function calibSetPilot(id){const r=calibRec();if(r.validated||cur.parent)return;generationEpoch++;busy(null);calibMark({pilot:id})}
let calibMsg='';function calibMessage(t){calibMsg=t;renderCalib()}
let calibLast=null; // último resultado de geração (para mostrar a conferência mesmo quando bloqueado)
const CAL_INSTR=['Paquímetro','Micrômetro interno','Súbito / relógio comparador','Calibrador / padrão','Braço de medição','Visual','Outro'];
const CAL_PURPOSE={piloto:'Cavidade piloto',repasse:'Repasse da piloto',demais:'Demais cavidades'};
function calibMachineName(){try{if(typeof tooling!=='undefined')return tooling.profile(tooling.jobMachineId).name}catch{}return PROCESS_CONFIG.machine_id||''}
function calibContext(){return {os:PROCESS_CONFIG.part.order_display,part:PROCESS_CONFIG.part.name,machine:calibMachineName()}}
function calibAttempts(rec,id){return (rec.programs||[]).filter(p=>p.purpose!=='demais'&&p.ids.length===1&&p.ids[0]===id).length}
function calibRequest(purpose,ids){
 const plan=calibPlan(),src=calibProgram();if(!plan||!src||!ids.length)return;
 if(cur.parent){refreshProgramSelect(src);openProgram(src);setTimeout(()=>calibRequest(purpose,ids),0);return} // gera sempre a partir do original
 const rec=calibRec();const attempt=purpose==='demais'?1:calibAttempts(rec,ids[0])+1;
 busy('Gerando e conferindo o programa de calibração…');calibLast=null;
 post({type:'calib',opt:{purpose,ids,attempt,program:src.name,sha:src.sha,toolId:plan.tool_id,contours:DATA.contours,context:calibContext()}});
}
async function onCalibResult(r){
 calibLast=r;const root=calibProgram();
 if(!r.candidate){calibMessage('Programa não montado: '+(r.blocked[0]||'motivo não informado'));return}
 QualityStore.update('calibrations',calibKey(),rec=>{rec.programs=(rec.programs||[]).concat([{at:new Date().toISOString(),purpose:r.purpose,ids:r.physIds,attempt:r.attempt,fileName:r.fileName,exportable:r.exportable,fingerprint:r.verify&&r.verify.fingerprint,checks:r.checks.map(c=>({id:c.id,ok:c.ok}))}]);if(r.purpose==='demais'&&r.exportable)rec.released={at:new Date().toISOString(),ids:r.physIds};return rec});
 const info={purpose:r.purpose,ids:r.physIds,attempt:r.attempt,exportable:r.exportable,checks:r.checks,blocked:r.blocked,finishing:r.finishing,excluded:r.excluded,notes:r.notes,warnings:r.warnings,transitions:r.transitions,source:root.name,sourceSha:root.sha,total:r.total};
 await addProgram(r.fileName,textBytes(r.text),'In-Process · '+CAL_PURPOSE[r.purpose].toLowerCase()+' · cavidade(s) '+rangeText(r.physIds)+' de '+root.name+' · '+(r.exportable?'programa de teste conferido':'exportação bloqueada'),
  {parent:root,kind:'calib',calib:info,ids:r.physIds});
}
function calibChecksHtml(c){
 if(!c)return '';
 const ok=c.exportable;
 let h=`<section class="card calib-check ${ok?'ok':'bad'}"><h3>${ok?'Programa de teste conferido':'Exportação bloqueada'}</h3><p class="v"><b>${esc(CAL_PURPOSE[c.purpose])}</b> · cavidade(s) ${esc(rangeText(c.ids))} de ${c.total}${c.purpose==='repasse'?' · tentativa '+c.attempt:''}</p>`;
 h+=`<ul class="calib-checks">${(c.checks||[]).map(x=>`<li data-ok="${x.ok}"><b>${x.ok?'✓':'✕'} ${esc(x.label)}</b><small>${esc(x.detail||'')}</small></li>`).join('')}</ul>`;
 if(!ok&&c.blocked&&c.blocked.length)h+=`<p class="src" role="alert">${esc(c.blocked[0])}</p>`;
 h+=`<p class="src">Passes copiados do original: ${esc((c.finishing||[]).map(f=>f.name).join(' · '))}.${(c.excluded||[]).length?' Fora da calibração: '+esc(c.excluded.map(e=>e.name+' ('+e.why+')').join('; '))+'.':''}</p>`;
 h+=`<p class="src"><b>Programa de teste.</b> Executar bloco a bloco com rápido reduzido e validar na máquina antes do uso produtivo. A simulação não certifica ausência de colisão. O TAP original não é alterado.</p></section>`;
 return h;
}
function renderCalib(){
 const el=$('calibPanel');if(!el)return;const plan=calibPlan();if(!plan||!P.res){setHtml(el,'');return}
 const rec=calibRec(),src=calibProgram();const geo=(cur.parent?cur.parent.cavGeo:P.cavGeo)||[];const total=geo.length;
 const pilot=Number.isInteger(rec.pilot)?rec.pilot:null;const rounds=rec.rounds||[];
 const pilotRounds=rounds.filter(r=>r.cavity===pilot);const last=pilotRounds[pilotRounds.length-1]||null;const ev=last?QualityDomain.evaluate(plan,last.values):null;
 const gens=(rec.programs||[]).filter(p=>p.purpose!=='demais'&&pilot!==null&&p.ids[0]===pilot);
 const state=rec.validated?'validada':!pilot?'escolher':!gens.length?'gerar':!pilotRounds.length||pilotRounds.length<gens.length?'medir':ev&&ev.overall==='conforme'||ev&&ev.overall==='avaliacao'?'validar':'repassar';
 const ctx=calibContext();
 let h=`<header class="calib-head"><p class="calib-ctx">${esc(ctx.os)} · ${esc(ctx.part)} · ${esc(ctx.machine)}</p><h3 class="title">${esc(plan.title)}</h3><p class="calib-ctx">${esc(src.name)} · ${esc(plan.tool_text)}<br>${esc(plan.passes)} · ${esc(plan.compensation)}</p></header>`;
 if(rec.archivedCalibrations?.length)h+=`<details class="resume-table"><summary>Reconhecimento anterior (${rec.archivedCalibrations.length})</summary><p class="src">Preservado para consulta; não aprova a seleção atual.</p></details>`;
 if(calibMsg)h+=`<div class="resume-card bad" role="alert">${esc(calibMsg)}</div>`;
 // Cavidade
 h+=`<section class="card"><h3>Cavidade piloto</h3><p class="src">Clique na cavidade no modelo ou escolha o número. Todos os passes e cantos dessa cavidade entram no programa.</p><div class="cav-grid small">${geo.map(c=>`<button class="cav-chip${pilot===c.id?' pilot':''}" data-pilot="${c.id}" aria-pressed="${pilot===c.id}" ${rec.validated||cur.parent?'disabled':''}><b>${c.id}</b></button>`).join('')}</div>`;
 if(pilot!==null)h+=`<p class="v">Piloto: <b>cavidade ${pilot}</b> · ${gens.length} programa(s) gerado(s) · ${pilotRounds.length} medição(ões)${rec.validated?' · <b>validada</b>':''}</p>`;
 // Ações (uma principal por estado)
 const btn=(id,label,primary,disabled,title)=>`<button class="btn ${primary?'btn-primary':''}" id="sim-${id}" ${disabled?'disabled':''} ${title?`title="${esc(title)}"`:''}>${label}</button>`;
 const restIds=geo.map(c=>c.id).filter(id=>!(rec.excludePilot!==false&&id===pilot));
 h+=`<p class="resume-actions calib-actions">${btn('calibGenPilot','Gerar programa da cavidade piloto',state==='gerar',pilot===null||gens.length>0||!!rec.validated)}${btn('calibRepass','Repassar cavidade piloto',state==='repassar',pilot===null||!gens.length||!pilotRounds.length||!!rec.validated)}${btn('calibGenRest','Gerar programa das demais cavidades',state==='validada',!rec.validated,'Disponível depois da validação da piloto')}</p>`;
 if(rec.validated)h+=`<label class="calib-exclude"><input type="checkbox" id="sim-cExcludePilot" ${rec.excludePilot!==false?'checked':''}> Excluir a cavidade piloto aprovada (${pilot}) · ${restIds.length} cavidade(s) no programa</label>`;
 h+=`</section>`;
 // Conferência do último programa gerado (ou do programa aberto)
 h+=calibChecksHtml(cur.kind==='calib'?cur.calib:calibLast&&calibLast.candidate===false?{purpose:calibLast.purpose,ids:[],total,exportable:false,checks:[],blocked:calibLast.blocked}:null);
 // Registro dimensional
 if(pilot!==null&&gens.length){
  const compBefore=last&&last.compAfter!==null&&last.compAfter!==undefined?last.compAfter:rec.compensation??'';
  h+=`<section class="card"><h3>Registro dimensional · cavidade ${pilot} · medição ${pilotRounds.length+1}</h3><p class="src">${esc(src.name)} · T${plan.tool_id} · ${esc(gens[gens.length-1].fileName)}</p>
  <table class="mini meas"><thead><tr><th>Cota do desenho</th><th>Limites</th><th>Medida</th></tr></thead><tbody>${plan.items.map(it=>{const L=QualityDomain.limits(it);const r=ev&&state!=='medir'?null:ev?ev.items.find(x=>x.id===it.id):null;
   return `<tr><td>${esc(it.label)}${it.required===false?' <small>(opcional)</small>':''}<br><small>${L.nominal!==null?'nominal '+fmtN(L.nominal,3)+' · ':''}${esc(it.source)}</small></td><td>${L.lower!==null?fmtN(L.lower,3)+' a '+fmtN(L.upper,3):it.type==='atributo'?'OK / não OK':'a definir'}</td><td>${it.type==='atributo'?`<select data-m="${it.id}"><option value="">—</option><option value="ok">OK</option><option value="nok">Não OK</option></select>`:`<input type="number" step="0.001" inputmode="decimal" data-m="${it.id}" placeholder="mm">`}${r?`<span class="res res-${r.result}">${QualityDomain.RESULT_LABEL[r.result]}</span>`:''}</td></tr>`}).join('')}</tbody></table>
  <div class="field-grid"><label>Corretor de desgaste D${plan.tool_id} anterior (mm)<input type="number" step="0.001" id="sim-cCompBefore" value="${esc(String(compBefore))}"></label><label>Corretor atualizado (mm)<input type="number" step="0.001" id="sim-cCompAfter" placeholder="se alterado na máquina"></label>
   <label>Instrumento<select id="sim-cInstr">${CAL_INSTR.map(x=>`<option>${x}</option>`).join('')}</select></label><label>Responsável<input id="sim-cBy" placeholder="nome"></label></div>
  <p class="resume-actions"><button class="btn ${state==='medir'?'btn-primary':''}" id="sim-cMeasure">Registrar medição</button><span class="src">Data e horário registrados automaticamente.</span></p></section>`;
 }
 if(ev){
  const label={conforme:'Conforme',nao_conforme:'Não conforme',avaliacao:'Cota sem limite cadastrado · avaliação do responsável',incompleto:'Medição incompleta'}[ev.overall];
  const comp=(PROCESS_CONFIG.cutter_compensation&&PROCESS_CONFIG.cutter_compensation.machine_id===PROCESS_CONFIG.machine_id)?PROCESS_CONFIG.cutter_compensation.mode:null;
  const sug=CNCCalibration.wearSuggestion(plan.items,last.values,{comp:/G41/.test(plan.compensation)?41:/G42/.test(plan.compensation)?42:40,mode:comp});
  h+=`<div class="resume-card ${ev.overall==='nao_conforme'?'bad':ev.overall==='conforme'?'ok':'warn'}"><b>Última medição da cavidade ${pilot}: ${label}</b><br><small>${new Date(last.at).toLocaleString('pt-BR')} · ${esc(last.by||'responsável não informado')}</small>`;
  h+=sug.value!==null?`<br>Sugestão de correção do desgaste D${plan.tool_id}: <b>${sug.value>0?'+':''}${fmtN(sug.value,3)} mm</b> <small>(${esc(sug.why)} Não aplicada automaticamente.)</small>`:`<br><small>Sugestão de corretor: ${esc(sug.why)}</small>`;
  h+=`</div>`;
  if(!rec.validated&&(ev.overall==='conforme'||ev.overall==='avaliacao'))h+=`<section class="card"><h3>Validar a calibração</h3><div class="field-grid two"><label>Responsável pela validação<input id="sim-cValBy"></label></div><p class="resume-actions"><button class="btn btn-primary" id="sim-cValidate">Validar calibração</button></p></section>`;
  else if(!rec.validated&&ev.overall==='nao_conforme')h+=`<p class="src">Não conforme: ajuste o corretor na máquina (decisão do responsável), registre o valor e repasse a mesma cavidade.</p>`;
 }
 if(rec.validated)h+=`<div class="resume-card ok"><b>Calibração validada</b> · cavidade ${pilot} · ${esc(rec.validated.by)} · ${new Date(rec.validated.at).toLocaleString('pt-BR')}</div>`;
 // Histórico
 if(rounds.length||(rec.programs||[]).length){
  h+=`<details class="resume-table" ${rounds.length?'open':''}><summary>Histórico das tentativas (${rounds.length} medição(ões) · ${(rec.programs||[]).length} programa(s))</summary><table class="mini calib-hist"><thead><tr><th>Tentativa</th><th>Medidas · resultado</th><th>D antes → depois</th></tr></thead><tbody>${rounds.map((r,i)=>{const e=QualityDomain.evaluate(plan,r.values);return `<tr><td><b>${i+1} · cav. ${esc(String(r.cavity??rec.pilot??'—'))}</b><br><small>${new Date(r.at).toLocaleString('pt-BR')}${r.program?'<br>'+esc(r.program):''}</small></td><td>${plan.items.map(it=>{const v=r.values[it.id];return esc(typeof v==='number'?fmtN(v,3):String(v??'—'))}).join(' · ')}<br><small>${esc(QualityDomain.RESULT_LABEL[e.overall]||({incompleto:'Incompleta',avaliacao:'Avaliação do responsável'})[e.overall]||e.overall)}</small></td><td>${Number.isFinite(r.compBefore)?fmtN(r.compBefore,3):'—'} → ${Number.isFinite(r.compAfter)?fmtN(r.compAfter,3):'—'}<br><small>${esc(r.by||'responsável não informado')}</small></td></tr>`}).join('')}</tbody></table>
  ${(rec.programs||[]).map(p=>`<p class="src">${new Date(p.at).toLocaleString('pt-BR')} · ${esc(p.fileName)} · ${p.exportable?'conferido':'bloqueado'}</p>`).join('')}</details>`;
 }
 h+=`<p class="src">Registros neste navegador (demonstração ISO 9001), vinculados a ${esc(ctx.os)}, ${esc(ctx.part)}, ${esc(ctx.machine)}, ${esc(src.name)}, T${plan.tool_id}. Não são evidência de auditoria.</p>`;
 setHtml(el,h);calibMsg='';
 el.querySelectorAll('[data-pilot]').forEach(b=>b.onclick=()=>calibSetPilot(+b.dataset.pilot));
 const on=(id,f)=>{const n=$(id);if(n)n.onclick=f};
 on('calibGenPilot',()=>calibRequest('piloto',[pilot]));
 on('calibRepass',()=>calibRequest('repasse',[pilot]));
 on('calibGenRest',()=>calibRequest('demais',restIds));
 const ex=$('cExcludePilot');if(ex)ex.onchange=()=>calibMark({excludePilot:ex.checked});
 on('cMeasure',()=>{const values={};el.querySelectorAll('[data-m]').forEach(i=>{if(i.value!=='')values[i.dataset.m]=i.tagName==='SELECT'?i.value:QualityDomain.num(i.value)});
  if(!Object.keys(values).length){calibMessage('Informe ao menos uma medida.');return}
  const g=gens[gens.length-1];const e=QualityDomain.evaluate(plan,values);
  const round={at:new Date().toISOString(),cavity:pilot,attempt:pilotRounds.length+1,program:g?g.fileName:null,values,result:e.overall,compBefore:QualityDomain.num($('cCompBefore').value),compAfter:QualityDomain.num($('cCompAfter').value),instrument:$('cInstr').value,by:$('cBy').value.trim()};
  QualityStore.update('calibrations',calibKey(),r=>{r.rounds=(r.rounds||[]).concat([round]);if(round.compAfter!==null)r.compensation=round.compAfter;else if(round.compBefore!==null)r.compensation=round.compBefore;return r});renderCalib()});
 on('cValidate',()=>{const by=$('cValBy').value.trim();const ok=QualityDomain.canRelease(plan,{rounds:pilotRounds},by);if(!ok.ok){calibMessage(ok.why);return}calibMark({validated:{by,at:new Date().toISOString(),cavity:pilot,note:ok.why}})});
}
function panelState(){
 if(!P.res)return {};
 return {setup:cur&&(cur.setup||cur.parent?.setup)?Object.assign({},cur.setup||cur.parent.setup):null,kind:cur&&cur.kind||null,parent:cur&&cur.parent?cur.parent.name:null,
  stops:(P.stops||[]).map(s=>({line:s.line+1,code:s.code,reason:s.reason})),stopTimes:(P.stops||[]).map(s=>s.t),stopped:P.stopShown?{line:P.stopShown.line+1,code:P.stopShown.code,reason:P.stopShown.reason}:null,
  cavDone:P.ownCav?simDoneCount():0,cavTotal:P.cavGeo?P.cavGeo.length:0,execIds:P.execIds?[...P.execIds]:null,tab:activeTab,calibTab:!$('calibTab').hidden,done:[...RS.done],
  toolStop:cur&&cur.stopprog?{machine:cur.stopprog.machine.id,stops:cur.stopprog.stops.slice(),exportable:cur.stopprog.exportable,pending:cur.stopprog.pending.length,trip:P.trip?P.trip.ranges.length:0,change:P.trip&&P.trip.change}:null,toolPos:{x:toolPos.x,y:toolPos.y,z:toolPos.z},stopMachine:(stopMachine()||{}).id||null};
}
