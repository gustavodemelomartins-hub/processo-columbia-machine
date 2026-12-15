/* Simulador CNC · aba "Parada programada": máquina, paradas depois das cavidades, simulação da ida à troca e exportação.
 * Fragmento do mesmo escopo de sim_panels.js (build). Geração e conferência: tool_change_stop.js (no Worker).
 * A posição de troca é de cada máquina (data/machines.json → toolChangeStop) ou cadastrada neste navegador;
 * nunca é copiada de outra máquina. Sem posição conferida, a simulação usa só M0 (demonstração, sem TAP).
 */
const STOP_KEY='columbia-sim-parada-maquinas-v1';
function stopStore(){try{const s=JSON.parse(localStorage.getItem(STOP_KEY));if(s&&typeof s==='object')return {selected:s.selected||'',local:s.local||{}}}catch{}return {selected:'',local:{}}}
function saveStopStore(s){try{localStorage.setItem(STOP_KEY,JSON.stringify(s))}catch{}}
function stopMachines(){return typeof MACHINE_PROFILES!=='undefined'?MACHINE_PROFILES.machines:[]}
// Programa de processo local: a máquina é a do processo (cadastro da própria máquina, nunca de outra).
// Máquina de destino (seletor do topo, target_machine.js): padrão é a do processo; troca livre, dados sempre da própria máquina.
function stopMachine(){const s=stopStore();const id=targetId();return id?CNCToolStop.resolve(stopMachines(),id,s.local):null}
const stopHasValues=m=>!!(m&&m.cfg&&CNCToolStop.FIELDS.every(([k])=>Number.isFinite(m.cfg[k])));
const g53=v=>fmtN(v,3).replace('-','−');
let toolStopMsg='';

function machineHtml(mc){
 let h=`<p class="stop-machine">Máquina de destino: <b>${mc?esc(mc.name):'não escolhida'}</b> <small>· troque no seletor do topo</small></p>`;
 if(!mc)return h+'<p class="src">A posição de troca é carregada do cadastro de cada máquina.</p>';
 const c=mc.cfg||{};const ready=mc.status.ready;
 h+=ready?`<p class="stop-pos ok">Troca em G53 Y${g53(c.changeY)} · Z${g53(c.changeZ)}${Number.isFinite(c.changeX)?' · X'+g53(c.changeX):' · X mantém'}<br><small>Sobe antes a Z${fmtN(c.retractZ,3)} (zero peça) · ${mc.source==='local'?'cadastrado neste navegador':'cadastro da máquina'}${CNCToolStop.validation(c,'paradaProgramada')?' · parada programada validada na fábrica ('+esc(CNCToolStop.validation(c,'paradaProgramada'))+')':' · parada programada sem validação física nesta máquina'}</small></p>`
  :`<p class="stop-pos warn"><b>${esc(mc.name)}: posição de troca ${stopHasValues(mc)?'sem conferência':mc.status.configured?'incompleta (falta '+esc(mc.status.missing.join(', '))+')':'não cadastrada'}.</b> Exportação bloqueada até preencher e conferir.${mc.status.stopReady?' A posição de parada já vale para o Faceamento multipasse.':''}</p>`;
 const v=k=>Number.isFinite(c[k])?c[k]:'';
 h+=`<details class="stop-cfg"${ready?'':' open'}><summary>Posição de troca da ${esc(mc.name)}</summary><div class="field-grid">
  <label>Retração Z (zero peça)<input type="number" step="0.001" id="sim-cfgRetract" value="${v('retractZ')}" placeholder="—"></label>
  <label>Troca Y (G53)<input type="number" step="0.001" id="sim-cfgY" value="${v('changeY')}" placeholder="—"></label>
  <label>Troca Z (G53)<input type="number" step="0.001" id="sim-cfgZ" value="${v('changeZ')}" placeholder="—"></label>
  <label>Troca X (G53)<input type="number" step="0.001" id="sim-cfgX" value="${v('changeX')}" placeholder="mantém"></label>
  <label class="wide">Conferido por<input type="text" id="sim-cfgBy" value="${esc(c.confirmedBy||'')}" placeholder="quem levantou os valores no painel"></label></div>
  <p class="resume-actions"><button class="btn" id="sim-cfgSave">Salvar nesta máquina</button>${mc.source==='local'&&mc.registered?'<button class="btn btn-ghost" id="sim-cfgReset">Voltar ao cadastro</button>':''}</p>
  <p class="src">Valores só desta máquina, nunca de outra do mesmo modelo. Ordem: sobe Z, desliga M9/M5, vai em Y (e X, se houver), desce Z, M00. Não usar fim de curso como destino.</p></details>`;
 return h;
}
function bindMachine(mc){
 const save=$('cfgSave');if(save)save.onclick=()=>{const s=stopStore();const n=id=>$(id).value.trim();
  s.local[mc.id]=CNCToolStop.edit(mc.cfg,{retractZ:n('cfgRetract'),changeY:n('cfgY'),changeZ:n('cfgZ'),changeX:n('cfgX')});
  s.local[mc.id]=CNCToolStop.edit(s.local[mc.id],{confirmedBy:n('cfgBy')});saveStopStore(s);renderStops()};
 const reset=$('cfgReset');if(reset)reset.onclick=()=>{const s=stopStore();delete s.local[mc.id];saveStopStore(s);renderStops()};
}

function renderStops(){
 const el=$('stopsPanel');if(!el||!P.res)return;
 if(cur.kind==='stopprog'&&cur.stopprog){renderStopProgram(el);return}
 if(cur.kind==='plan'&&cur.parent){
  const pl=PL[planKey(cur.parent)]||planOf(planKey(cur.parent));
  setHtml(el,`<div class="resume-card warn"><b>Demonstração</b> · ${pl.stops.length} parada(s) M0 depois das cavidades ${esc(pl.stops.map(s=>s.after).join(', '))}. Sem posição de troca: nenhum movimento criado, não exportável.</div>
   <p class="lead">Dê play: a simulação para em cada M0. Use <b>Continuar simulação</b> para seguir.</p>
   <p class="resume-actions"><button class="btn" id="sim-planReport">Exportar relatório de planejamento</button><button class="btn" id="sim-planBack">Voltar ao original</button></p>`);
  $('planReport').onclick=exportPlanReport;
  $('planBack').onclick=()=>{const src=cur.parent;refreshProgramSelect(src);openProgram(src);setTimeout(()=>selectTab('stops'),0)};return}
 const own=P.ownCav||[];
 if(own.length<2){setHtml(el,'<p class="note">Este programa não tem cavidades separadas por reposicionamento: não há onde parar entre cavidades.</p>');return}
 if(cur.parent){setHtml(el,'<p class="note">Programe as paradas no programa original (este é derivado).</p>');return}
 if(P.multiPass){setHtml(el,'<p class="note">Este programa faz os passes em voltas por todas as cavidades ('+P.res.resume.cavities.length+' trechos em '+own.length+' cavidades): parada entre cavidades não separa um conjunto de arestas.</p>');return}
 const pl=planOf(planKey(cur));const total=own.length;const tool=pl.tool;const ins=toolInserts(tool);const times=own.map(c=>c.cutMin);
 const segs=CNCPlan.segments(total,pl.stops,times);const ip=CNCPlan.insertPlan(pl.stops,total,ins&&ins.inserts);
 const real=insertRealUsage(tool);const totalCut=times.reduce((a,b)=>a+b,0);const mc=stopMachine();const withPos=stopHasValues(mc);
 const on=new Set(pl.stops.map(s=>s.after));
 let h=machineHtml(mc);
 h+=`<div class="row-field"><label for="sim-every">Parar a cada</label><input type="number" id="sim-every" min="1" max="${total}" step="1" value="${pl.every??''}" placeholder="—"><span>cavidades</span><button class="btn" id="sim-everyApply">Aplicar</button></div>`;
 h+=`<p class="src">Ou toque nas cavidades, no 3D ou aqui: a parada fica depois da cavidade.</p><div class="cav-grid stop-grid" role="group" aria-label="Parar depois da cavidade">${own.slice(0,-1).map(c=>`<button class="cav-chip${on.has(c.id)?' stop':''}" data-stopcav="${c.id}" aria-pressed="${on.has(c.id)}" title="Parar depois da cavidade ${c.id}"><b>${c.id}</b></button>`).join('')}</div>`;
 h+=`<p class="v stop-sum">${pl.stops.length?`<b>${pl.stops.length} parada${pl.stops.length>1?'s':''}</b> · depois das cavidades ${esc(pl.stops.map(s=>s.after).join(', '))} · T${tool}`:'Nenhuma parada escolhida.'}</p>`;
 if(toolStopMsg)h+=`<div class="resume-card bad" role="alert">${esc(toolStopMsg)}</div>`;
 h+=`<p><button class="btn btn-primary btn-wide" id="sim-planSim" ${pl.stops.length?'':'disabled'}>${withPos?'Simular com parada programada':'Simular com as paradas (M0)'}</button></p>`;
 if(!withPos)h+=`<p class="src">Sem posição de troca cadastrada para a máquina, a simulação só para em M0 (demonstração, sem TAP). Não usar fim de curso como destino.</p>`;
 // Etapas, tempos e insertos: recolhido para a tela ficar limpa.
 h+=`<details class="resume-table"><summary>Etapas, tempos e insertos</summary><ol class="plan-steps">`;
 segs.forEach((s,k)=>{h+=`<li class="seg-cav"><span>Cavidades ${s.from}${s.to>s.from?'–'+s.to:''}</span><small>corte ~${clock(s.cutMin)} · até aqui ~${clock(s.untilMin)}</small></li>`;
  if(s.stop)h+=`<li class="seg-stop"><span><b>Parada ${k+1}</b> · após a ${s.stop.after}</span><select data-stop="${s.stop.after}" aria-label="Ação da parada ${k+1}"><option value="virar"${s.stop.action==='virar'?' selected':''}>Virar insertos</option><option value="trocar"${s.stop.action==='trocar'?' selected':''}>Trocar insertos</option><option value="inspecao"${s.stop.action==='inspecao'?' selected':''}>Inspeção</option></select><button class="btn btn-icon" data-del="${s.stop.after}" aria-label="Remover parada ${k+1}" title="Remover">×</button></li>`;
  else h+=`<li class="seg-end"><span>Fim do programa</span></li>`});
 h+=`</ol><div class="row-field"><label for="sim-replanAt">Desgaste antes? Replanejar a partir da cavidade</label><select id="sim-replanAt">${own.slice(0,-1).map(c=>`<option value="${c.id}"${c.id===Math.max(1,simDoneCount())?' selected':''}>${c.id}</option>`).join('')}</select><button class="btn" id="sim-replan">Replanejar</button></div>`;
 h+=`<p class="src">Tempos: comprimento de corte ÷ F programado; rápidos, trocas e a própria parada não entram.${pl.everySource?' Valor inicial: referência de revisão a cada '+planDefaults().every+' cavidades ('+esc(pl.everySource)+').':''}</p>`;
 h+=`<table class="mini kv"><tbody>
  <tr><th>Insertos no cabeçote</th><td>${ins&&ins.inserts?ins.inserts+' (cadastro)'+(ins.turned_together?', virados juntos':''):'não cadastrado'}</td></tr>
  <tr><th>Arestas por inserto</th><td>não cadastrado</td></tr>
  <tr><th>Cavidades por conjunto de arestas</th><td>${ip.minCavitiesPerSet===ip.maxCavitiesPerSet?ip.maxCavitiesPerSet:ip.minCavitiesPerSet+' a '+ip.maxCavitiesPerSet} (plano)</td></tr>
  <tr><th>Viradas · trocas planejadas</th><td>${ip.flips} · ${ip.swaps}${ip.insertsReplaced!==null?' ('+ip.insertsReplaced+' insertos)':''}</td></tr>
  <tr><th>Corte estimado</th><td>${clock(totalCut)}</td></tr>
  <tr><th><label for="sim-cost">Custo do inserto (opcional)</label></th><td><input type="number" id="sim-cost" min="0" step="0.01" value="${pl.cost??''}" placeholder="R$"></td></tr>
  ${Number.isFinite(pl.cost)&&ip.insertsReplaced?`<tr><th>Custo estimado das trocas</th><td>R$ ${fmtN(pl.cost*ip.insertsReplaced,2)} <small>(plano)</small></td></tr>`:''}
 </tbody></table><p class="src">${real?`Confirmado pelo operador: ${real.turns} virada(s), ${real.replacements} troca(s), ${real.cavities} cavidade(s) no Processo › Vida do insert.`:'Consumo real = o que o operador registra no Processo, nunca o simulado.'}</p></details>`;
 h+='<p class="resume-actions"><button class="btn btn-ghost" id="sim-planReport">Exportar relatório de planejamento</button></p>';
 setHtml(el,h);bindMachine(mc);$('planReport').onclick=exportPlanReport;
 const redraw=()=>{toolStopMsg='';savePlan(planKey(cur),pl);renderStops();buildCavityMarks()};
 $('everyApply').onclick=()=>{const v=parseInt($('every').value,10);if(!(v>=1))return;pl.every=v;pl.everySource=null;pl.stops=CNCPlan.everyN(total,v,pl.action);redraw()};
 el.querySelectorAll('[data-stopcav]').forEach(b=>b.onclick=()=>{pl.stops=CNCPlan.toggle(pl.stops,total,+b.dataset.stopcav,pl.action);redraw()});
 el.querySelectorAll('select[data-stop]').forEach(s=>s.onchange=()=>{const st=pl.stops.find(x=>x.after===+s.dataset.stop);if(st)st.action=s.value;savePlan(planKey(cur),pl)});
 el.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{pl.stops=pl.stops.filter(x=>x.after!==+b.dataset.del);redraw()});
 $('replan').onclick=()=>{pl.stops=CNCPlan.replanFrom(pl.stops,total,+$('replanAt').value,pl.every,pl.action);redraw()};
 $('cost').onchange=e=>{const v=parseFloat(e.target.value);pl.cost=Number.isFinite(v)&&v>=0?v:null;savePlan(planKey(cur),pl);renderStops()};
 $('planSim').onclick=()=>{
  if(withPos){busy('Gerando e conferindo a parada programada…');const after=pl.stops.map(s=>{const ph=P.phys[s.after-1];return ph?Math.max(...ph.regions):s.after});
   post({type:'toolstop',after,machine:JSON.parse(JSON.stringify(mc)),name:cur.name,sha:cur.sha});return}
  busy('Montando a demonstração com paradas…');post({type:'plan',stops:pl.stops,tool,tag:'plan',header:'DEMONSTRACAO - PARADAS PLANEJADAS - NAO USAR NA MAQUINA'});
 };
}

// Programa gerado (cópia do original + paradas): resultado, pendências físicas, diferenças e exportação.
function renderStopProgram(el){
 const r=cur.stopprog;const n=r.inserted.reduce((a,x)=>a+x.blocks.length,0);
 let h=r.exportable?`<div class="resume-card ok stop-ok" role="status"><b>Programa de TESTE · ${esc(r.machine.name)}</b> · parada depois das cavidades ${esc(r.stops.join(', '))} de ${r.total}.<br>Conferido: cortes idênticos ao original, Z sobe antes de Y, spindle e refrigeração desligados na troca, estado restabelecido na volta.</div>`
  :`<div class="resume-card bad" role="alert"><b>Exportação bloqueada.</b><ul>${r.blocked.map(b=>`<li>${esc(b)}</li>`).join('')}</ul></div>`;
 h+=`<p class="lead">Dê play: a ferramenta sobe, vai à troca (amarelo, fora de escala), para no M00 e volta à próxima cavidade com <b>Continuar</b>.</p>`;
 h+=`<p class="resume-actions">${r.exportable?'<button class="btn btn-primary" id="sim-stopExport">Exportar TAP de teste</button>':''}<button class="btn" id="sim-planBack">Voltar ao original</button></p>`;
 h+=`<div class="resume-card warn"><b>Antes de rodar na máquina</b><ul>${r.pending.map(p=>`<li>${esc(p)}</li>`).join('')}</ul></div>`;
 h+=`<details class="resume-table"><summary>Diferenças para o original (${n} blocos novos, nenhum alterado)</summary><p class="src">Original ${esc(r.source)} preservado. Todas as ${r.origLines.toLocaleString('pt-BR')} linhas estão no gerado, iguais e na mesma ordem. Só entram ${r.header} linhas de comentário no início e os blocos abaixo.</p>${r.inserted.map(x=>`<p class="src"><b>Depois da cavidade ${x.after}</b> · linhas ${x.lines[0]}–${x.lines[1]}</p><pre class="stop-diff">  ${esc(x.context[0])}\n${x.blocks.map(b=>'+ '+esc(b)).join('\n')}\n  ${esc(x.context[1])}</pre>`).join('')}</details>`;
 setHtml(el,h);
 const ex=$('stopExport');if(ex)ex.onclick=exportResume;
 $('planBack').onclick=()=>{const src=cur.parent;refreshProgramSelect(src);openProgram(src);setTimeout(()=>selectTab('stops'),0)};
}
async function onToolStopResult(r){
 const root=cur.parent||cur;
 if(!r.candidate){toolStopMsg='Não foi possível montar: '+(r.hard||[]).join(' ');renderStops();return}
 toolStopMsg='';
 const phys=r.stops.map(a=>{const k=(P.phys||[]).findIndex(c=>c.regions.includes(a));return k>=0?k+1:a});
 await addProgram(r.fileName,textBytes(r.text),'gerado no simulador: parada programada em '+root.name+' · máquina de destino '+r.machine.name+', programa de teste',
  {parent:root,kind:'stopprog',ids:null,stopprog:{machine:r.machine,target:r.target,targetIssues:r.targetIssues,stops:phys,total:(P.phys||[]).length||r.stops.length+1,exportable:r.exportable,blocked:r.blocked,pending:r.pending,inserted:r.inserted,source:root.name,
   retractZ:r.config.retractZ,change:[r.config.changeY,r.config.changeZ],origLines:r.originalLines,header:r.headerLines}});
 setTimeout(()=>selectTab('stops',true),0);
}

// ---------- 3D: ida à troca e volta (esquemática) ----------
// O G53 é posição de máquina; a relação com o zero peça não está cadastrada. Para mostrar a ida e a volta,
// os eixos movidos em G53 ganham posição esquemática FORA DE ESCALA: Y além da borda −Y dos cortes e Z
// abaixo/acima da retração. Só a vista muda; o TAP, o material e a conferência usam o programa real.
function schematicTrip(res,sp){
 const p=res.points;const b=res.summary.cutBounds||res.summary.bounds;if(!b)return null;
 const yOut=b.min[1]-Math.max(220,(b.max[1]-b.min[1])*.8);const rz=sp.retractZ;const zDown=rz-Math.max(50,rz*.4),zTop=rz+50;
 const ranges=[];let change=null;
 for(const ins of sp.inserted){
  const a=ins.lines[0]-1,e=ins.lines[1]-1;let g53z=0,i0=-1,i1=-1;
  for(let i=1;i<p.x.length;i++){const l=p.block[i];if(l<a||l>e)continue;if(i0<0)i0=i;i1=i;
   const code=res.lines[l].toUpperCase().replace(/\(.*?\)/g,'');
   const m53=/G0*53(?![\d.])/.test(code);
   if(m53&&/Y/.test(code))p.y[i]=yOut;
   if(m53&&/Z/.test(code)){g53z++;p.z[i]=g53z===1?zDown:zTop}
   for(const ax of [p.x,p.y,p.z])if(!Number.isFinite(ax[i]))ax[i]=ax[i-1];
   if(m53&&/Z/.test(code)&&g53z===1&&!change)change=[p.x[i],p.y[i],p.z[i]];
  }
  if(i0>0)ranges.push([i0,i1]);
 }
 return {ranges,change};
}
let stopTripGroup=null;
function buildStopTrip(){
 disposeObj(stopTripGroup);stopTripGroup=null;if(!(cur&&cur.stopprog&&P.trip))return;
 stopTripGroup=new THREE.Group();stopTripGroup.name='parada-programada';const p=P.res.points;const pos=[];const v=new THREE.Vector3();
 for(const [a,b] of P.trip.ranges)for(let i=Math.max(1,a);i<=b+1&&i<p.x.length;i++){if(![p.x[i-1],p.y[i-1],p.z[i-1],p.x[i],p.y[i],p.z[i]].every(Number.isFinite))continue;W(p.x[i-1],p.y[i-1],p.z[i-1],v);pos.push(v.x,v.y,v.z);W(p.x[i],p.y[i],p.z[i],v);pos.push(v.x,v.y,v.z)}
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
 const line=new THREE.LineSegments(g,new THREE.LineDashedMaterial({color:0xf2b705,dashSize:8,gapSize:5,depthTest:false,transparent:true}));line.computeLineDistances();line.renderOrder=7;line.frustumCulled=false;stopTripGroup.add(line);
 if(P.trip.change){const c=P.trip.change;const s=new THREE.Mesh(new THREE.SphereGeometry(7,20,14),new THREE.MeshBasicMaterial({color:0xf2b705,depthTest:false}));W(c[0],c[1],c[2],s.position);s.renderOrder=8;stopTripGroup.add(s);
  const cv=document.createElement('canvas');cv.width=512;cv.height=96;const x=cv.getContext('2d');x.fillStyle='#ffd21f';x.beginPath();x.roundRect(4,4,504,88,16);x.fill();x.fillStyle='#3a2e00';x.font='600 34px "Segoe UI",system-ui,sans-serif';x.textAlign='center';x.textBaseline='middle';
  x.fillText('Troca '+(cur.stopprog.change?'Y'+fmtN(cur.stopprog.change[0],3)+' Z'+fmtN(cur.stopprog.change[1],3):'')+' · fora de escala',256,50);
  const t=new THREE.CanvasTexture(cv);t.colorSpace=THREE.SRGBColorSpace;const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:t,depthTest:false,transparent:true}));sp.scale.set(280,52,1);W(c[0],c[1],c[2]+45,sp.position);sp.renderOrder=8;stopTripGroup.add(sp)}
 root3d.add(stopTripGroup);
}
