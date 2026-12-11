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
 const plan=typeof PROCESS_CONFIG!=='undefined'&&PROCESS_CONFIG.calibration_plans&&PROCESS_CONFIG.calibration_plans['O007.TAP'];
 const canonical=!!(os&&os.name==='O007.TAP'&&plan&&typeof DATA!=='undefined'&&DATA.contours);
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
 $('stopCode').textContent=st.code==='M1'?'M1 · parada opcional':'M0 · parada do programa';
 $('stopTitle').textContent=st.code==='M1'?'Parada opcional (M1) na linha '+(st.line+1):'Programa parado em M0 · linha '+(st.line+1);
 $('stopReason').textContent=st.reason?'Motivo no programa: '+st.reason:'Motivo não identificado no programa (sem comentário junto do M0).';
 const ids=P.idMap||[];
 $('stopDone').textContent=total?done+' de '+total+(P.execIds&&done?' (cavidades '+rangeText(ids.slice(0,done))+' da peça)':''):'—';
 const next=ids[done];
 $('stopNext').textContent=cur&&cur.kind==='pilot'?'Medir a cavidade piloto (aba Calibração)':st.t>=P.total-1e-12?'Encerramento do programa':next!==undefined?'Cavidade '+next+(nextPlanSegmentText(next)||''):'Continuação do programa';
 $('stopNote').textContent=cur&&cur.kind==='pilot'?'Na máquina: medir as cotas da cavidade piloto antes de liberar as demais. Aqui: registre na aba Calibração.':'Posição, ferramenta e material preservados. A simulação só continua com a sua ação.';
 $('stopReplan').hidden=!(cur&&cur.kind==='plan');
 $('stopCard').hidden=false;$('continue').focus({preventScroll:true});
 if(cur&&cur.kind==='pilot')calibMark({stopReached:true});
}
$('continue').onclick=()=>{const st=P.stopShown;hideStop();if(st&&st.t<P.total-1e-12)play()};
$('stopReplan').onclick=()=>{const done=simDoneCount();const src=cur.parent;if(!src)return;const pl=planOf(src.name);pl.stops=CNCPlan.replanFrom(pl.stops,src.cavGeo.length,done,pl.every,pl.action);savePlan(src.name,pl);hideStop();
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
 if(activeTab==='stops'&&!cur.parent){const pl=planOf(cur.name);pl.stops=CNCPlan.toggle(pl.stops,P.ownCav.length,id,pl.action);savePlan(cur.name,pl);renderStops();buildCavityMarks();return}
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
function planDefaults(name){
 const own=P.ownCav||[];const tool=own.length?own[0].tool:null;const u=PROCESS_CONFIG.insert_usage;
 const every=u&&u.tool_id===tool&&Number.isFinite(u.review_after_cavities)?u.review_after_cavities:null;
 return {every,everySource:every?u.source:null,action:'virar',stops:every?CNCPlan.everyN(own.length,every,'virar'):[],cost:null,tool};
}
function planOf(name){if(!PL[name]){const saved=QualityStore.get('plans',name);PL[name]=saved&&Array.isArray(saved.stops)?saved:planDefaults(name)}return PL[name]}
function savePlan(name,pl){generationEpoch++;busy(null);PL[name]=pl;QualityStore.put('plans',name,pl)}
function planStopAfter(id){if(!cur||activeTab!=='stops')return false;const name=cur.parent?cur.parent.name:cur.name;const pl=PL[name];return !!(pl&&pl.stops.some(s=>s.after===id))}
function nextPlanSegmentText(next){if(!cur||cur.kind!=='plan'||!cur.parent)return '';const pl=PL[cur.parent.name];if(!pl)return '';const seg=CNCPlan.segments(cur.parent.cavGeo.length,pl.stops).find(s=>s.from===next);return seg?' (cavidades '+seg.from+(seg.to>seg.from?'–'+seg.to:'')+' até '+(seg.stop?'a próxima parada':'o fim')+')':''}
function renderStops(){
 const el=$('stopsPanel');if(!el||!P.res)return;
 if(cur.kind==='plan'&&cur.parent){
  const pl=PL[cur.parent.name]||planOf(cur.parent.name);
  setHtml(el,`<div class="resume-card warn"><b>Programa de demonstração</b> · ${pl.stops.length} parada(s) M0 inseridas depois das cavidades ${esc(pl.stops.map(s=>s.after).join(', '))}. Nenhum movimento foi criado; não é programa de produção e não pode ser exportado.</div>
   <p class="lead">Dê play: a simulação para em cada M0 e mostra a próxima etapa. Use <b>Continuar simulação</b> para seguir.</p>
   <p class="resume-actions"><button class="btn" id="sim-planReport">Exportar relatório de planejamento</button><button class="btn" id="sim-planBack">Voltar ao original e editar o plano</button></p>${maintenanceNote()}`);
  $('planReport').onclick=exportPlanReport;
  $('planBack').onclick=()=>{const src=cur.parent;refreshProgramSelect(src);openProgram(src);setTimeout(()=>selectTab('stops'),0)};return}
 const own=P.ownCav||[];
 if(own.length<2){setHtml(el,'<p class="note">Este programa não tem cavidades separadas por reposicionamento: não há onde planejar paradas entre cavidades.</p>');return}
 if(cur.parent){setHtml(el,'<p class="note">Planeje as paradas no programa original (este é derivado).</p>');return}
 if(P.multiPass){setHtml(el,'<p class="note">Este programa faz os passes em voltas por todas as cavidades ('+P.res.resume.cavities.length+' trechos em '+own.length+' cavidades): parada entre cavidades não separa um conjunto de arestas. Planejamento de paradas por passe fica para depois.</p>');return}
 const pl=planOf(cur.name);const total=own.length;const tool=pl.tool;const ins=toolInserts(tool);const times=own.map(c=>c.cutMin);
 const segs=CNCPlan.segments(total,pl.stops,times);const ip=CNCPlan.insertPlan(pl.stops,total,ins&&ins.inserts);
 const real=insertRealUsage(tool);const totalCut=times.reduce((a,b)=>a+b,0);
 let h=`<p class="lead">Planeje <b>antes de iniciar</b> onde o programa para para virar ou trocar os insertos. Clique numa cavidade do modelo para pôr ou tirar uma parada depois dela.</p>`;
 h+=`<section class="card"><h3>T${tool} ${ins&&ins.head?'· '+esc(ins.head):''}</h3><p class="v">${ins&&ins.inserts?ins.inserts+' insertos'+(ins.turned_together?' · normalmente virados juntos':''):'Insertos não cadastrados'} · ${total} cavidades · corte estimado ${clock(totalCut)}</p>${ins?`<p class="src">${esc(ins.source)}</p>`:''}</section>`;
 h+=`<div class="seg" role="group" aria-label="Ação nas paradas novas"><button class="btn${pl.action==='virar'?' on':''}" data-act="virar" aria-pressed="${pl.action==='virar'}">Virar insertos</button><button class="btn${pl.action==='trocar'?' on':''}" data-act="trocar" aria-pressed="${pl.action==='trocar'}">Trocar insertos</button></div>`;
 h+=`<div class="row-field"><label for="sim-every">Cavidades por parada</label><input type="number" id="sim-every" min="1" max="${total}" step="1" value="${pl.every??''}" placeholder="—"><button class="btn" id="sim-everyApply">Aplicar</button></div>`;
 if(pl.everySource)h+=`<p class="src">Valor inicial: referência de revisão a cada ${planDefaults().every} cavidades (${esc(pl.everySource)}).</p>`;
 h+=`<h3 class="sec">Etapas do programa</h3><ol class="plan-steps">`;
 segs.forEach((s,k)=>{h+=`<li class="seg-cav"><span>Cavidades ${s.from}${s.to>s.from?'–'+s.to:''}</span><small>corte ~${clock(s.cutMin)} · até aqui ~${clock(s.untilMin)}</small></li>`;
  if(s.stop)h+=`<li class="seg-stop"><span><b>Parada ${k+1}</b> · após a cavidade ${s.stop.after}</span><select data-stop="${s.stop.after}" aria-label="Ação da parada ${k+1}"><option value="virar"${s.stop.action==='virar'?' selected':''}>Virar insertos</option><option value="trocar"${s.stop.action==='trocar'?' selected':''}>Trocar insertos</option><option value="inspecao"${s.stop.action==='inspecao'?' selected':''}>Inspeção</option></select>${s.stop.action==='trocar'?`<select data-reason="${s.stop.after}" aria-label="Motivo da troca"><option value="">Motivo…</option>${['Fim das arestas','Quebra','Acabamento ruim','Outro'].map(r=>`<option${s.stop.reason===r?' selected':''}>${r}</option>`).join('')}</select>`:''}<button class="btn btn-icon" data-del="${s.stop.after}" aria-label="Remover parada ${k+1}" title="Remover">×</button></li>`;
  else h+=`<li class="seg-end"><span>Fim do programa</span></li>`});
 h+=`</ol><div class="row-field"><label for="sim-addAfter">Parada após a cavidade</label><select id="sim-addAfter">${own.slice(0,-1).map(c=>`<option value="${c.id}">${c.id}</option>`).join('')}</select><button class="btn" id="sim-addStop">Adicionar</button></div>`;
 h+=`<div class="row-field"><label for="sim-replanAt">Desgaste antes? Replanejar a partir da cavidade</label><select id="sim-replanAt">${own.slice(0,-1).map(c=>`<option value="${c.id}"${c.id===Math.max(1,simDoneCount())?' selected':''}>${c.id}</option>`).join('')}</select><button class="btn" id="sim-replan">Replanejar</button></div>`;
 h+=`<p class="src">Tempos: comprimento de corte ÷ F programado; rápidos, trocas e a própria parada não entram.</p>`;
 h+=`<p><button class="btn btn-primary btn-wide" id="sim-planSim" ${pl.stops.length?'':'disabled'}>Simular com as paradas (M0)</button></p>`;
 // Consumo de insertos: planejado × confirmado pelo operador.
 h+=`<details class="resume-table"><summary>Consumo de insertos e custos</summary><section class="card"><h3>Consumo de insertos · T${tool}</h3><table class="mini kv"><tbody>
  <tr><th>Insertos no cabeçote</th><td>${ins&&ins.inserts?ins.inserts+' (cadastro)':'não cadastrado'}</td></tr>
  <tr><th>Arestas utilizáveis por inserto</th><td>não cadastrado</td></tr>
  <tr><th>Cavidades por conjunto de arestas</th><td>${ip.minCavitiesPerSet===ip.maxCavitiesPerSet?ip.maxCavitiesPerSet:ip.minCavitiesPerSet+' a '+ip.maxCavitiesPerSet} (plano)</td></tr>
  <tr><th>Viradas planejadas</th><td>${ip.flips}</td></tr>
  <tr><th>Trocas planejadas</th><td>${ip.swaps}${ip.insertsReplaced!==null?' · '+ip.insertsReplaced+' insertos substituídos':''}</td></tr>
  <tr><th>Tempo de corte estimado</th><td>${clock(totalCut)}</td></tr>
  <tr><th><label for="sim-cost">Custo unitário do inserto (opcional)</label></th><td><input type="number" id="sim-cost" min="0" step="0.01" value="${pl.cost??''}" placeholder="R$"></td></tr>
  ${Number.isFinite(pl.cost)&&ip.insertsReplaced?`<tr><th>Custo estimado das trocas</th><td>R$ ${fmtN(pl.cost*ip.insertsReplaced,2)} <small>(plano)</small></td></tr>`:''}
 </tbody></table>
 <h3 class="sec">Confirmado pelo operador</h3>${real?`<p class="v">${real.turns} virada(s), ${real.replacements} troca(s), ${real.cavities} cavidade(s) registradas no Processo › Vida do insert.</p>`:'<p class="src">Nenhum registro de vida do insert neste navegador. O consumo real é o que o operador registra no Processo, nunca o simulado.</p>'}
 <p class="src">Planejado = estimativa deste plano. Base para custo de ferramenta por molde, operação e OS (fase futura).</p></section></details>`;
 h+=maintenanceNote();
 h+='<p class="resume-actions"><button class="btn" id="sim-planReport">Exportar relatório de planejamento</button></p>';
 setHtml(el,h);$('planReport').onclick=exportPlanReport;
 el.querySelectorAll('[data-act]').forEach(b=>b.onclick=()=>{pl.action=b.dataset.act;savePlan(cur.name,pl);renderStops()});
 $('everyApply').onclick=()=>{const v=parseInt($('every').value,10);if(!(v>=1))return;pl.every=v;pl.everySource=null;pl.stops=CNCPlan.everyN(total,v,pl.action);savePlan(cur.name,pl);renderStops();buildCavityMarks()};
 el.querySelectorAll('select[data-stop]').forEach(s=>s.onchange=()=>{const st=pl.stops.find(x=>x.after===+s.dataset.stop);if(st)st.action=s.value;savePlan(cur.name,pl);renderStops()});
 el.querySelectorAll('select[data-reason]').forEach(s=>s.onchange=()=>{const st=pl.stops.find(x=>x.after===+s.dataset.reason);if(st)st.reason=s.value;savePlan(cur.name,pl)});
 el.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{pl.stops=pl.stops.filter(x=>x.after!==+b.dataset.del);savePlan(cur.name,pl);renderStops();buildCavityMarks()});
 $('addStop').onclick=()=>{pl.stops=CNCPlan.normalize([...pl.stops,{after:+$('addAfter').value,action:pl.action}],total);savePlan(cur.name,pl);renderStops();buildCavityMarks()};
 $('replan').onclick=()=>{pl.stops=CNCPlan.replanFrom(pl.stops,total,+$('replanAt').value,pl.every,pl.action);savePlan(cur.name,pl);renderStops();buildCavityMarks()};
 $('cost').onchange=e=>{const v=parseFloat(e.target.value);pl.cost=Number.isFinite(v)&&v>=0?v:null;savePlan(cur.name,pl);renderStops()};
 $('planSim').onclick=()=>{busy('Montando a demonstração com paradas…');post({type:'plan',stops:pl.stops,tool,tag:'plan',header:'DEMONSTRACAO - PARADAS PLANEJADAS - NAO USAR NA MAQUINA'})};
}
function maintenanceNote(){return `<div class="resume-card"><b>Posição de manutenção: não cadastrada.</b> No futuro, o programa conclui a cavidade, executa a sequência validada de posicionamento para manutenção, para em M0 e segue no Cycle Start. Essa posição precisa ser cadastrada e validada por máquina, sem usar fim de curso como destino. Enquanto isso, as paradas existem só no planejamento e no simulador: nenhum TAP de produção é liberado.</div>`}
function insertRealUsage(tool){
 try{if(typeof InsertUsageDomain==='undefined'||typeof tooling==='undefined')return null;const s=InsertUsageDomain.statistics(tooling.store,tooling.jobMachineId,tool);const u=InsertUsageDomain.get(tooling.store,tooling.jobMachineId,tool);
  const cav=s.total+(u&&Number.isFinite(u.count)?u.count:0);if(!s.cycles&&!cav)return null;return {turns:s.turns,replacements:s.replacements,cavities:cav}}catch{return null}
}

function exportPlanReport(){
 const source=cur.parent||cur;const plan=PL[source.name]||planOf(source.name);
 const data={tipo:'Planejamento demonstrativo de paradas',executavel:false,aviso:'NAO EXECUTAVEL. NAO USAR NA MAQUINA. Posicao de manutencao e retomada nao validadas.',origem:{arquivo:source.name,sha256:source.sha},gerado:new Date().toISOString(),perfilMaquina:null,paradas:plan.stops.map(s=>Object.assign({},s))};
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.download=source.name.replace(/\.[^.]+$/,'')+'_PLANEJAMENTO_NAO_EXECUTAVEL.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}

// ---------- resultado de geração com etiqueta (paradas, piloto, demais) ----------
async function onTaggedResult(r){
 const source=cur;const root=source.parent||source;
 if(r.tag==='plan'){
  const name=root.name.replace(/\.[^.]+$/,'')+'_PARADAS_DEMO.TAP';
  await addProgram(name,textBytes(r.text),'demonstração: '+r.inserted.length+' parada(s) M0 planejada(s) em '+root.name+' — não é programa de produção',{parent:root,kind:'plan',demo:'paradas M0 planejadas; sem posição de manutenção; não exportável',ids:null});return}
 if(!['pilot','rest'].includes(r.tag))return;
 if(!r.candidate){calibMessage('Não foi possível montar o programa: '+(r.hard||[]).concat((r.issues||[]).map(i=>i.msg)).join(' '));return}
 if(root.os&&root.os.name==='O007.TAP'&&(!r.demo||(r.issues||[]).length)){calibMessage('O007: o recorte mistura ciclos e troca T5/T6 e ainda não tem equivalência conferida. A seleção das 12 cavidades e a animação de manutenção estão disponíveis; nenhum TAP foi liberado.');return}
 const pilot=r.tag==='pilot';const ids=r.physIds||r.ids;const name=root.name.replace(/\.[^.]+$/,'')+(pilot?'_PILOTO_C'+ids.join('_'):'_DEMAIS')+'.TAP';
 await addProgram(name,textBytes('(DEMONSTRACAO - NAO USAR NA MAQUINA)\r\n'+r.text),(pilot?'demonstração: só a cavidade piloto '+ids[0]+' + M0 para medir':'demonstração: demais cavidades depois da piloto validada')+' · gerado de '+root.name,
  {parent:root,kind:pilot?'pilot':'rest',demo:pilot?'cavidade piloto com M0 para medição; não exportável':'demais cavidades liberadas pela piloto; não exportável',ids});
 calibMark(pilot?{pilotSimulated:true}:{restSimulated:true});
}

// ---------- calibração da cavidade piloto (só acabamento: O005/T8 Ø25 e O007/T6 raios) ----------
function calibProgram(){return cur?(cur.parent?cur.parent:cur):null}
function calibPlan(){const c=calibProgram();const os=c&&c.os;const plans=typeof PROCESS_CONFIG!=='undefined'&&PROCESS_CONFIG.calibration_plans;return os&&plans&&plans[os.name]?Object.assign({program:os.name},plans[os.name]):null}
function calibKey(){const p=calibPlan();return p?p.program+'|T'+p.tool_id:null}
function calibActive(){return !!calibPlan()}
function calibRec(){const k=calibKey();return k?(QualityStore.get('calibrations',k)||{}):{}}
function calibPilot(){const r=calibRec();return Number.isInteger(r.pilot)?r.pilot:null}
function calibReleased(){return !!calibRec().released}
function calibMark(patch){const k=calibKey();if(!k)return;QualityStore.update('calibrations',k,r=>Object.assign(r,patch,{updatedAt:new Date().toISOString()}));renderCalib();buildCavityMarks()}
function calibSetPilot(id){const r=calibRec();if(r.validated)return;generationEpoch++;busy(null);calibMark({pilot:id,pilotSimulated:false,stopReached:false})}
let calibMsg='';function calibMessage(t){calibMsg=t;renderCalib()}
const CAL_INSTR=['Paquímetro','Micrômetro interno','Súbito / relógio comparador','Calibrador / padrão','Braço de medição','Outro'];
function renderCalib(){
 const el=$('calibPanel');if(!el)return;const plan=calibPlan();if(!plan||!P.res){setHtml(el,'');return}
 const rec=calibRec();const step=QualityDomain.calibStep(plan,rec);const geo=(cur.parent?cur.parent.cavGeo:P.cavGeo)||[];const total=geo.length;
 const last=QualityDomain.lastRound(rec);const ev=last?QualityDomain.evaluate(plan,last.values):null;
 let h=`<div class="badge-line"><span class="badge">Proposta</span><span>Controle dimensional durante a usinagem · implantação ISO 9001</span></div>`;
 if(rec.archivedCalibrations?.length)h+=`<details class="resume-table"><summary>Histórico do reconhecimento anterior (${rec.archivedCalibrations.length})</summary><p class="src">Preservado para consulta; não aprova a seleção das 12 cavidades. Escolha e confira a piloto novamente.</p>${rec.archivedCalibrations.map(r=>`<p class="src">Referência antiga ${esc(r.pilot??'—')} · ${(r.rounds||[]).length} conferência(s) · ${esc(r.validated?.by||'sem validação')}</p>`).join('')}</details>`;
 h+=`<h3 class="title">${esc(plan.title)}</h3><details class="resume-table"><summary>Ferramenta e etapas da calibração</summary><p class="v">${esc(plan.tool_text)}<br><small>Compensação no programa: ${esc(plan.compensation)} · passes ${esc(plan.passes)}</small></p>`;
 (plan.not_applicable||[]).forEach(n=>h+=`<p class="src">T${n.tool_id}: ${esc(n.why)}.</p>`);
 if(plan.allowance_mm)h+=`<p class="src">Sobremetal para calibração ${fmtN(plan.allowance_mm,2)} mm (${esc(plan.allowance_source)}). Registro independente por ferramenta: ${esc(calibKey())}.</p>`;
 h+=`<ol class="stepper">${QualityDomain.CALIB_STEPS.map((s,i)=>`<li class="${i<step?'done':i===step?'now':''}"><span>${i+1}</span>${esc(s)}</li>`).join('')}</ol></details>`;
 if(calibMsg)h+=`<div class="resume-card bad" role="alert">${esc(calibMsg)}</div>`;
 // 1–2: piloto
 h+=`<section class="card"><h3>1–2 · Cavidade piloto</h3><p class="src">Clique no modelo ou escolha abaixo. As outras ficam visíveis aguardando liberação.${plan.program==='O007.TAP'?' Repasse somente da última estratégia: raio 0,0 com T6.':''}</p><div class="cav-grid small">${geo.map(c=>`<button class="cav-chip${rec.pilot===c.id?' pilot':''}" data-pilot="${c.id}" aria-pressed="${rec.pilot===c.id}" ${rec.validated||cur.parent?'disabled':''}><b>${c.id}</b></button>`).join('')}</div>
  ${Number.isInteger(rec.pilot)?`<p class="v">Piloto: <b>cavidade ${rec.pilot}</b> · corte estimado ${clock((P.ownCav?P.ownCav.find((c,i)=>(P.idMap?.[i]??c.id)===rec.pilot)?.cutMin:0)||0)}</p>`:''}
  <p class="resume-actions">${cur.parent?`<button class="btn" id="sim-calibBack">Voltar ao programa original</button>`:`<button class="btn btn-primary" id="sim-calibPilotSim" ${Number.isInteger(rec.pilot)?'':'disabled'}>Simular só a piloto (com M0)</button>`}${!rec.stopReached&&rec.pilotSimulated?`<button class="btn btn-ghost" id="sim-calibStopDone">Parada realizada na máquina</button>`:''}</p></section>`;
 // 4: medição
 if(step>=3||rec.rounds?.length){
  h+=`<section class="card"><h3>4 · Medir as cotas da operação${rec.rounds?.length?' · conferência '+(rec.rounds.length+1):''}</h3><table class="mini meas"><thead><tr><th>Cota</th><th>Nominal</th><th>Limites</th><th>Medida</th></tr></thead><tbody>${plan.items.map(it=>{const L=QualityDomain.limits(it);const r=ev?ev.items.find(x=>x.id===it.id):null;
    return `<tr><td>${esc(it.label)}${it.required===false?' <small>(opcional)</small>':''}<br><small>${esc(it.source)}</small></td><td>${L.nominal!==null?fmtN(L.nominal,3):'—'}</td><td>${L.lower!==null?fmtN(L.lower,3)+' a '+fmtN(L.upper,3):it.type==='atributo'?'OK / não OK':'a definir'}</td><td>${it.type==='atributo'?`<select data-m="${it.id}"><option value="">—</option><option value="ok">OK</option><option value="nok">Não OK</option></select>`:`<input type="number" step="0.001" data-m="${it.id}" placeholder="mm">`}${r?`<span class="res res-${r.result}">${QualityDomain.RESULT_LABEL[r.result]}</span>`:''}</td></tr>`}).join('')}</tbody></table>
   <div class="field-grid"><label>Instrumento<select id="sim-cInstr">${CAL_INSTR.map(x=>`<option>${x}</option>`).join('')}</select></label><label>Identificação<input id="sim-cInstrId" placeholder="opcional"></label><label>Responsável<input id="sim-cBy" placeholder="nome"></label></div>
   <p class="resume-actions"><button class="btn btn-primary" id="sim-cMeasure">Registrar medição</button></p></section>`;
 }
 // 5–6: compensação e desgaste
 if(rec.rounds?.length){
  h+=`<section class="card"><h3>5–6 · Compensação e desgaste</h3><div class="field-grid two"><label>Corretor atual (${esc((plan.compensation.match(/D\d+/)||['D'])[0])}) em mm<input type="number" step="0.001" id="sim-cComp" value="${rec.compensation??''}"></label><label>Correção de desgaste registrada (mm)<input type="number" step="0.001" id="sim-cWear" value="${rec.wear??''}" ${rec.wearDecided&&rec.wear===null?'disabled':''}></label><label>Autorizado por<input id="sim-cWearBy" value="${esc(rec.wearBy||'')}"></label></div>
   <p class="resume-actions"><button class="btn" id="sim-cSaveComp">Registrar compensação e correção</button><button class="btn btn-ghost" id="sim-cNoWear">Sem correção</button></p>
   <p class="src">Somente registro: o simulador não altera o corretor nem o TAP. Qualquer ajuste é feito no comando por quem estiver autorizado.</p>${PROCESS_CONFIG.cutter_compensation&&plan.tool_id===8?`<p class="src">Referência já registrada no Processo: ${esc(PROCESS_CONFIG.cutter_compensation.source)}.</p>`:''}</section>`;
 }
 if(ev)h+=`<div class="resume-card ${ev.overall==='nao_conforme'?'bad':ev.overall==='conforme'?'ok':'warn'}"><b>Última conferência: ${ev.overall==='conforme'?'conforme':ev.overall==='nao_conforme'?'não conforme · conferir de novo depois da correção (passo 7)':ev.overall==='avaliacao'?'cota sem limite cadastrado · avaliação do responsável':'incompleta'}</b></div>`;
 // 8–9
 if(step>=7&&!rec.validated)h+=`<section class="card"><h3>8 · Validar a cavidade piloto</h3><div class="field-grid two"><label>Responsável pela validação<input id="sim-cValBy"></label></div><p class="resume-actions"><button class="btn btn-primary" id="sim-cValidate">Validar dimensionalmente</button></p></section>`;
 if(rec.validated)h+=`<div class="resume-card ok"><b>Piloto validada</b> por ${esc(rec.validated.by)} em ${new Date(rec.validated.at).toLocaleString('pt-BR')}.</div>`;
 if(step>=8)h+=`<section class="card"><h3>9 · Liberar as demais cavidades</h3><p class="v">${total-1} cavidade(s) aguardando liberação.</p><p class="resume-actions"><button class="btn btn-primary" id="sim-cRelease" ${cur.parent?'disabled':''}>${rec.released?'Simular as demais de novo':'Liberar e simular as demais'}</button></p>${rec.released?`<p class="src">Depois de todas as cavidades: inspeção dimensional prevista para a etapa no Processo, antes de liberar a próxima.</p><a class="btn btn-link" id="sim-cGoInspect" href="#processo">Ir para a inspeção da etapa</a>`:''}</section>`;
 // comparação
 h+=`<section class="card compare"><h3>Por que validar uma cavidade primeiro</h3>
  <div class="cmp"><b>Sem piloto</b><div class="dots">${Array.from({length:total},()=>'<i class="d-bad"></i>').join('')}</div><p class="src">Usina as ${total} e descobre o desvio na inspeção final: o mesmo desvio pode estar em todas.</p></div>
  <div class="cmp"><b>Com piloto</b><div class="dots">${Array.from({length:total},(_,i)=>`<i class="${i===0?'d-pilot':'d-ok'}"></i>`).join('')}</div><p class="src">Mede 1, corrige se preciso e só então libera as outras ${total-1}: o desvio é corrigido antes de se repetir.</p></div>
  <p class="src">Ilustração qualitativa; nenhum ganho percentual é afirmado.</p></section>`;
 if(rec.rounds?.length)h+=`<details class="resume-table"><summary>Histórico desta calibração (${rec.rounds.length})</summary>${rec.rounds.map((r,i)=>`<p class="src"><b>Conferência ${i+1}</b> · ${new Date(r.at).toLocaleString('pt-BR')} · ${esc(r.instrument||'')}${r.instrumentId?' '+esc(r.instrumentId):''} · ${esc(r.by||'responsável não informado')} · ${plan.items.map(it=>esc(it.label.split('·').pop().trim())+': '+(r.values[it.id]??'—')).join(' · ')}</p>`).join('')}</details>`;
 h+=`<p class="src">Registros de demonstração, só neste navegador; não são evidência de auditoria. Nenhuma compensação é aplicada automaticamente.</p>`;
 setHtml(el,h);calibMsg='';
 el.querySelectorAll('[data-pilot]').forEach(b=>b.onclick=()=>calibSetPilot(+b.dataset.pilot));
 const on=(id,f)=>{const n=$(id);if(n)n.onclick=f};
 on('calibPilotSim',()=>{busy('Montando o programa só com a cavidade piloto…');post({type:'resume',ids:regionIdsFor([rec.pilot]),physIds:[rec.pilot],name:cur.name,sha:cur.sha,tag:'pilot',stopAfterLast:true,header:'DEMONSTRACAO - CAVIDADE PILOTO - NAO USAR NA MAQUINA',stopLabel:'CAVIDADE PILOTO '+rec.pilot+' - MEDIR AS COTAS'})});
 on('calibBack',()=>{const src=cur.parent;refreshProgramSelect(src);openProgram(src);setTimeout(()=>selectTab('calib'),0)});
 on('calibStopDone',()=>calibMark({stopReached:true}));
 on('cMeasure',()=>{const values={};el.querySelectorAll('[data-m]').forEach(i=>{if(i.value!=='')values[i.dataset.m]=i.tagName==='SELECT'?i.value:QualityDomain.num(i.value)});
  if(!Object.keys(values).length){calibMessage('Informe ao menos uma medida.');return}
  const round={at:new Date().toISOString(),values,instrument:$('cInstr').value,instrumentId:$('cInstrId').value.trim(),by:$('cBy').value.trim()};
  QualityStore.update('calibrations',calibKey(),r=>{r.rounds=(r.rounds||[]).concat([round]);return r});renderCalib()});
 on('cSaveComp',()=>{const c=QualityDomain.num($('cComp').value),w=QualityDomain.num($('cWear').value);calibMark({compensation:c,wear:w,wearBy:$('cWearBy').value.trim(),wearDecided:true,compensationUnknown:c===null})});
 on('cNoWear',()=>{const c=QualityDomain.num($('cComp').value);calibMark({compensation:c,wear:null,wearDecided:true,compensationUnknown:c===null})});
 on('cValidate',()=>{const by=$('cValBy').value.trim();const ok=QualityDomain.canRelease(plan,calibRec(),by);if(!ok.ok){calibMessage(ok.why);return}calibMark({validated:{by,at:new Date().toISOString(),note:ok.why}})});
 on('cRelease',()=>{const others=geo.map(c=>c.id).filter(id=>id!==rec.pilot);calibMark({released:{at:new Date().toISOString()}});busy('Montando o programa com as demais cavidades…');post({type:'resume',ids:regionIdsFor(others),physIds:others,name:cur.name,sha:cur.sha,tag:'rest'})});
 on('cGoInspect',e=>{e.preventDefault();const ph=plan.phase;location.hash='#processo';setTimeout(()=>{if(window.columbiaDemo){columbiaDemo.selectPhase(ph);window.columbiaJourney?.render?.()}},50)});
}
function panelState(){
 if(!P.res)return {};
 return {setup:cur&&(cur.setup||cur.parent?.setup)?Object.assign({},cur.setup||cur.parent.setup):null,kind:cur&&cur.kind||null,parent:cur&&cur.parent?cur.parent.name:null,
  stops:(P.stops||[]).map(s=>({line:s.line+1,code:s.code,reason:s.reason})),stopTimes:(P.stops||[]).map(s=>s.t),stopped:P.stopShown?{line:P.stopShown.line+1,code:P.stopShown.code,reason:P.stopShown.reason}:null,
  cavDone:P.ownCav?simDoneCount():0,cavTotal:P.cavGeo?P.cavGeo.length:0,execIds:P.execIds?[...P.execIds]:null,tab:activeTab,calibTab:!$('calibTab').hidden,done:[...RS.done]};
}
