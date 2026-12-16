/* Simulador CNC · Retomar usinagem (aba "Retomar"): escolher cavidades, gerar, conferir, simular e exportar.
 * Fragmento do mesmo escopo de simulador_ui.js e simulador_scene.js (build). A lógica está em cavity_resume.js
 * e roda no Worker; aqui só a tela e o destaque 3D. Nada é gravado sobre o original nem enviado à rede.
 */
const RS={sel:new Set(),anchor:null,result:null,done:new Set(),confirmDone:false};
let cavityGroup=null;
function cavities(){return P.res&&P.phys?P.phys:[]} // cavidades físicas (sim_panels.js: prepareCavities)
function resetResume(){RS.sel=new Set();RS.anchor=null;RS.result=null;RS.done=new Set();RS.confirmDone=false;RS.keep=null}
// Numeração do programa original: programa retomado e reaberto guarda no cabeçalho o número de cada cavidade.
function rootLineage(){const r=cur&&(cur.parent||cur);return r&&r.lineage||null}
function cavLab(id){const l=rootLineage();return l&&l.labels&&Number.isFinite(l.labels[id-1])?l.labels[id-1]:id}
const labText=ids=>rangeText(ids.map(cavLab));
// Paradas do programa aberto (parada programada já gerada): mantidas por padrão depois das escolhidas, menos a última.
function keepCandidates(ids){return ids.slice(0,-1).map(cavLab)}
function keptStops(ids){const l=rootLineage();const cand=keepCandidates(ids);const want=RS.keep||(l&&l.stops)||[];return cand.filter(x=>want.includes(x))}
function resumeState(){const r=RS.result;return P.res?{cavities:cavities().length,selected:[...RS.sel].sort((a,b)=>a-b),ok:r?r.ok:null,candidate:r?r.candidate:null,exportable:r?r.exportable:null,blocked:r?r.blocked.length:null,exit:r?r.exit:null,fileName:r?r.fileName:null,generated:!!(cur&&cur.resume),generatedExportable:cur&&cur.resume?cur.resume.exportable:null}:null}
const rangeText=ids=>CNCResume.rangeLabel(ids).map(s=>s.replace('-','–')).join(', ');

// ---------- 3D: número discreto de cada cavidade, contorno pelo estado e percurso das escolhidas ----------
const CAV_STYLE={base:{fill:'#ffffff',ring:'#0066b3',text:'#0a3250'},sel:{fill:'#d89126',ring:'#ffffff',text:'#132d40'},done:{fill:'#5b6b78',ring:'#ffffff',text:'#ffffff'},sim:{fill:'#d6e7f7',ring:'#0066b3',text:'#004f8c'},
 pilot:{fill:'#ffffff',ring:'#c77700',text:'#8a5200'},wait:{fill:'#eef2f5',ring:'#9aa8b3',text:'#5b6b78'},stop:{fill:'#ffd21f',ring:'#8a6d00',text:'#2b2200'},off:{fill:'#f3f5f7',ring:'#b8c3cc',text:'#8796a1'}};
const OUTLINE={sel:0x0066b3,done:0x5b6b78,pilot:0xc77700,wait:0x9aa8b3,off:0xb8c3cc,base:0x7fa7cf,sim:0x0066b3,stop:0xf2b705};
const spriteCache=new Map();
function labelSprite(text,style){
 const st=CAV_STYLE[style]||CAV_STYLE.base;const key=text+'|'+style;let t=spriteCache.get(key);
 if(!t){const c=document.createElement('canvas');c.width=c.height=96;const g=c.getContext('2d');
  g.fillStyle=st.fill;g.beginPath();g.arc(48,48,40,0,Math.PI*2);g.fill();g.lineWidth=style==='pilot'||style==='stop'?9:5;g.strokeStyle=st.ring;g.stroke();
  g.fillStyle=st.text;g.font='600 42px "Segoe UI",system-ui,sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText(text,48,51);
  t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;spriteCache.set(key,t)}
 const s=new THREE.Sprite(new THREE.SpriteMaterial({map:t,depthTest:false,transparent:true}));s.renderOrder=6;return s;
}
// Estado visual de cada cavidade (numeração do programa original) conforme a aba ativa.
function cavityStyles(){
 const geo=P.cavGeo||[];const st=new Map();const tab=activeTab;const exec=P.execIds; // derivado: cavidades executadas nesta simulação
 for(const c of geo){
  let s;
  if(exec&&!exec.has(c.id))s='off';
  else if(tab==='resume'&&!(cur&&cur.resume)){s=RS.sel.has(c.id)?'sel':RS.done.has(c.id)?'done':'base'}
  else if(tab==='stops'&&!(cur&&cur.stopprog)){s=planStopAfter(c.id)?'stop':'base'}
  else if(cur&&cur.stopprog&&cur.stopprog.stops.includes(c.id))s='stop';
  else if(tab==='calib'&&calibActive()&&calibPlan().auto&&!cur.parent){s=ipStyle(c.id)}
  else if(tab==='calib'&&calibActive()&&!calibPlan().auto){s=calibPilot()===c.id?'pilot':'sim'}
  else if(exec){s=simDoneIds().has(c.id)?'sim':'sel'}
  else s=simDoneIds().has(c.id)?'sim':'base';
  st.set(c.id,s);
 }
 return st;
}
let cavStyleKey='';
function buildCavityMarks(force){
 const list=cavities();if(cur&&cur.resume&&!RS.sel.size)RS.sel=new Set(list.map(c=>c.id)); // programa gerado: tudo em destaque
 const geo=P.cavGeo||[];const styles=cavityStyles();
 const outlines=false; // numeração e cor bastam; caixas em volta de cada cavidade poluíam a peça
 const key=[...styles].map(e=>e.join(':')).join(',')+'|'+outlines+'|'+activeTab+'|'+[...RS.sel].join(',')+'|'+$('layerNumbers').checked;
 if(!force&&key===cavStyleKey&&cavityGroup&&cavityGroup.parent)return;cavStyleKey=key;
 disposeObj(cavityGroup);cavityGroup=new THREE.Group();cavityGroup.name='cavidades';
 if(!P.res||geo.length<2&&!(cur&&cur.resume)){root3d.add(cavityGroup);return}
 const s=settings.stock;const size=Math.max(12,Math.min(22,Math.max(s.w,s.h)*.020));const top=settings.zero.topZ;
 for(const c of geo){
  const style=styles.get(c.id);
  if(['sel','pilot','stop'].includes(style))addCavityTint(c,style);
  if(!$('layerNumbers').checked)continue;
  const l=labelSprite(String(cavLab(c.id)),style);W(c.center[0],c.center[1],Math.max(Number.isFinite(c.zMax)?c.zMax:top,top)+size*.9,l.position);l.scale.set(size,size,1);l.userData={cavity:c.id};cavityGroup.add(l);
  if(outlines&&style!=='base'||outlines&&activeTab!=='sim'){const [x0,y0,x1,y1]=c.bbox;const pts=[[x0,y0],[x1,y0],[x1,y1],[x0,y1],[x0,y0]].map(([x,y])=>W(x,y,top+1.2,new THREE.Vector3()));
   const ln=new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),new THREE.LineBasicMaterial({color:OUTLINE[style]||OUTLINE.base,transparent:style==='base'||style==='off'||style==='wait',opacity:style==='base'?.55:style==='off'||style==='wait'?.7:1}));ln.renderOrder=5;cavityGroup.add(ln)}
 }
 root3d.add(cavityGroup);renderLegend(styles);draw();
}
function renderLegend(styles){
 const el=$('legend');const tab=activeTab;const counts={};styles.forEach(v=>counts[v]=(counts[v]||0)+1);
 const item=(k,label)=>counts[k]?`<span><i class="lg lg-${k}"></i>${label} (${counts[k]})</span>`:'';
 let h='';
 if(tab==='resume'&&!(cur&&cur.resume))h=item('done','Já usinada (confirmada)')+item('sel','Selecionada')+item('base','Não selecionada')+'<span class="lg-hint">Clique nas cavidades do modelo: Shift = intervalo</span>';
 else if(cur&&cur.stopprog)h=item('stop','Parada programada depois desta')+item('sim','Concluída na simulação')+'<span class="lg-hint">Tracejado amarelo: ida à troca (fora de escala)</span>';
 else if(tab==='stops')h=item('stop','Parada depois desta')+'<span class="lg-hint">Toque numa cavidade para pôr ou tirar uma parada depois dela</span>';
 else if(tab==='calib'&&calibActive()&&calibPlan().auto&&!cur.parent)h=item('sel','Selecionada')+item('pilot','Usinada · aguarda aprovação')+item('done','Aprovada')+item('base','Sem usinagem registrada')+'<span class="lg-hint">Clique nas cavidades para escolher</span>';
 else if(tab==='calib'&&calibActive()&&!calibPlan().auto)h=item('pilot','Cavidade piloto')+item('wait','Aguardam liberação')+item('sim','Liberadas')+'<span class="lg-hint">Clique para escolher a piloto</span>';
 else if(P.execIds)h=item('sel','Executada nesta simulação')+item('sim','Concluída na simulação')+item('off','Não executada (geometria preservada)');
 el.hidden=!h;setHtml(el,h);
}
function addCavityTint(c,style){
 let outline=c.outline;
 if(!outline&&cur&&(cur.setup||cur.parent&&cur.parent.setup)&&typeof DATA!=='undefined'&&DATA.contours.length===12&&P.cavGeo.length===12){
  outline=DATA.contours.slice().sort((a,b)=>{const distance=points=>{const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);return Math.hypot((Math.min(...xs)+Math.max(...xs))/2-c.center[0],(Math.min(...ys)+Math.max(...ys))/2-c.center[1])};return distance(a)-distance(b)})[0];
 }
 if(!outline){const [x0,y0,x1,y1]=c.bbox;outline=[[x0,y0],[x1,y0],[x1,y1],[x0,y1]]}
 const shape=new THREE.Shape();outline.forEach((p,i)=>i?shape.lineTo(p[0],p[1]):shape.moveTo(p[0],p[1]));shape.closePath();
 const mesh=new THREE.Mesh(new THREE.ShapeGeometry(shape),new THREE.MeshBasicMaterial({color:style==='stop'?0xf2b705:0xd89126,transparent:true,opacity:style==='sel'?.55:.35,depthTest:false,depthWrite:false,side:THREE.DoubleSide}));mesh.rotation.x=-Math.PI/2;mesh.position.y=settings.zero.topZ+.8;mesh.renderOrder=5;mesh.name='selecao-cavidade-'+c.id;cavityGroup.add(mesh);
}
// ---------- aba Retomar ----------
function setSelection(ids){generationEpoch++;busy(null);RS.sel=new Set(ids);RS.result=null;buildCavityMarks();renderResume()}
function toggleCavity(id,shift){
 if(shift&&RS.anchor!==null){const a=Math.min(RS.anchor,id),b=Math.max(RS.anchor,id);const s=new Set(RS.sel);for(let k=a;k<=b;k++)s.add(k);RS.anchor=id;setSelection(s);return}
 const s=new Set(RS.sel);s.has(id)?s.delete(id):s.add(id);RS.anchor=id;setSelection(s);
}
function renderResume(){
 const el=$('resumePanel');if(!el||!P.res)return;const list=cavities();const det=P.res.resume;
 let h='';
 if(cur&&cur.resume){
  const r=cur.resume;
  h+=r.exportable?`<div class="resume-card ok" role="status"><b>Programa conferido — pronto para exportar.</b><br><small>${esc(r.source)} · cavidades ${esc(labText(r.ids))} de ${r.labelTotal||r.total}${r.stopsKept&&r.stopsKept.length?' · paradas depois das cavidades '+esc(r.stopsKept.join(', ')):''}</small></div>`
   :`<div class="resume-card bad" role="alert"><b>Exportação bloqueada.</b> ${esc((r.issues&&r.issues[0]&&r.issues[0].msg)||'')}<details class="resume-table"><summary>Detalhes técnicos (${(r.issues||[]).length})</summary>${resumeIssuesHtml(r.issues)}</details></div>`;
  h+=`<p class="resume-actions">${r.exportable?'<button class="btn btn-primary" id="sim-resumeExport">Exportar TAP</button>':''}<button class="btn" id="sim-resumeCode">Ver código</button><button class="btn" id="sim-resumeBack">Voltar ao original</button></p>`;
  h+=`<p class="src">Arquivo: <b>${esc(cur.name)}</b>. É este programa, gerado e interpretado de novo, que está na tela.</p>`;
  h+='<details class="resume-table"><summary>Conferência técnica</summary><p class="src">'+resumeVerifyText(r)+'</p>'+resumeNotesHtml(r)+resumeTransitionsHtml(r.transitions)+resumeWarningsHtml(r.warnings)+'</details>';
 }else if(!list.length){
  h+='<p class="note">Nenhuma cavidade reconhecida neste programa: não há trechos de corte separados por reposicionamento em rápido.</p>';
 }else{
  const ids=[...RS.sel].sort((a,b)=>a-b);
  h+='<p class="lead">Clique nas cavidades que faltam, no 3D ou abaixo.</p>';
  h+=`<div class="cav-grid" role="group" aria-label="Cavidades na ordem de execução">${list.map(c=>`<button class="cav-chip${RS.done.has(c.id)?' done':''}" data-cav="${c.id}" aria-pressed="${RS.sel.has(c.id)}" title="Cavidade ${cavLab(c.id)}: N${c.n.entry??'—'} a N${c.n.end??'—'}${RS.done.has(c.id)?' · já usinada (confirmada)':''}"><b>${cavLab(c.id)}</b><small>N${c.n.entry??'—'}</small></button>`).join('')}</div>`;
  h+=`<p class="resume-quick"><button class="btn" id="sim-cavAll">Todas</button><button class="btn" id="sim-cavNone">Limpar seleção</button>${RS.anchor!==null&&RS.anchor<list.length?`<button class="btn" id="sim-cavFrom">Da ${cavLab(RS.anchor)} até a ${cavLab(list.length)}</button>`:''}${RS.done.size?`<button class="btn" id="sim-cavMissing">Só as faltantes (${list.length-RS.done.size})</button>`:''}</p>`;
  if(RS.confirmDone)h+=`<div class="resume-card warn" role="alertdialog"><b>Confirmar na peça real:</b> as cavidades ${esc(labText(ids))} já foram usinadas? Isto só marca a seleção para a retomada; não registra produção.<p class="resume-actions"><button class="btn btn-primary" id="sim-cavDoneYes">Confirmo, já usinadas</button><button class="btn" id="sim-cavDoneNo">Cancelar</button></p></div>`;
  else h+=`<p class="resume-quick"><button class="btn btn-ghost" id="sim-cavDoneAsk" ${ids.length?'':'disabled'}>Marcar selecionadas como já usinadas…</button>${RS.done.size?`<button class="btn btn-ghost" id="sim-cavDoneClear">Desmarcar usinadas (${RS.done.size})</button>`:''}</p>`;
  if(ids.length){const f=list[ids[0]-1];const tm=selectionCutMin(ids);h+=`<p class="v resume-sum"><b>Cavidades ${esc(labText(ids))}</b> · ${ids.length} de ${list.length} <span class="resume-tech">· início no bloco N${f.n.entry??'—'} (linha ${f.lines.entry+1})</span></p><p class="src">Corte estimado da seleção: <b>${tm>0?clock(tm):'—'}</b> (rápidos e trocas não incluídos).</p>`}
  const lin=rootLineage();
  if(lin&&lin.stop&&ids.length){const cand=keepCandidates(ids),kept=keptStops(ids);const mc=typeof stopMachine==='function'?stopMachine():null;
   h+=`<section class="card resume-stops"><h3>Paradas programadas</h3><p class="src">Programa aberto com paradas depois das cavidades ${esc(lin.stops.join(', '))}${lin.machine?' ('+esc(lin.machine)+')':''}. ${cand.length?'Marcadas = mantidas na retomada; a que já passou não se repete.':'A seleção não tem parada seguinte.'}</p>${cand.length?`<div class="cav-grid" role="group" aria-label="Paradas depois das cavidades">${cand.map(x=>`<button class="cav-chip${kept.includes(x)?' stop':''}" data-keep="${x}" aria-pressed="${kept.includes(x)}" title="Parada depois da cavidade ${x}"><b>${x}</b></button>`).join('')}</div>`:''}${kept.length?`<p class="src">Posição de troca: ${mc?esc(mc.name)+(mc.status&&mc.status.ready?' (cadastro da máquina)':' · sem posição conferida: exportação bloqueada'):'escolha a máquina de destino'}.</p>`:''}</section>`}
  h+=`<p><button class="btn btn-primary btn-wide" id="sim-resumeGen" ${ids.length?'':'disabled'}>${cur.os?.name==='O007.TAP'?'Simular repasse · raio 0,0':'Gerar retomada'}</button></p>`;
  const r=RS.result;
  if(r&&r.exportable){
   h+=`<div class="resume-card ok" role="status"><b>Programa conferido — pronto para exportar.</b>${r.lineage&&r.lineage.stopsKept.length?' Paradas depois das cavidades '+esc(r.lineage.stopsKept.join(', '))+'.':''}</div>`;
   h+=`<p class="resume-actions"><button class="btn btn-primary" id="sim-resumeSim">Simular retomada</button><button class="btn" id="sim-resumeExport">Exportar TAP</button></p>`;
   h+='<details class="resume-table"><summary>Conferência técnica</summary><p class="src">'+resumeVerifyText(r)+'</p>'+resumeNotesHtml(r)+resumeTransitionsHtml(r.transitions)+resumeWarningsHtml(r.warnings)+'</details>';
  }else if(r&&r.candidate&&r.demo&&!r.issues?.length){
   h+=`<div class="resume-card ok" role="status"><b>Repasse in-process · raio 0,0 · T6.</b> Cortes da seleção conferidos com o original. Demonstração sem TAP de produção.</div><p class="resume-actions"><button class="btn btn-primary" id="sim-resumeSim">Simular repasse</button></p>`;
  }else if(r&&r.candidate){
   h+=`<div class="resume-card bad" role="alert"><b>Exportação bloqueada.</b> ${esc((r.issues&&r.issues[0]&&r.issues[0].msg)||r.blocked[0]||'')}<details class="resume-table"><summary>Detalhes técnicos (${(r.issues||[]).length})</summary>${resumeIssuesHtml(r.issues)}</details></div>`;
   h+=`<p class="resume-actions"><button class="btn btn-primary" id="sim-resumeSim">Simular retomada</button></p>`+resumeNotesHtml(r)+resumeWarningsHtml(r.warnings);
  }else if(r){
   h+=`<div class="resume-card bad" role="alert"><b>Não foi possível montar o programa.</b><ul>${r.hard.map(b=>`<li>${esc(b)}</li>`).join('')}</ul></div>`;
  }
  h+=`<details class="resume-table"><summary>Blocos de cada cavidade</summary><table class="mini"><thead><tr><th>Cav.</th><th>Início</th><th>1º corte</th><th>Fim</th><th>Centro X; Y</th><th>Z mín</th></tr></thead><tbody>${list.map(c=>`<tr><td><b>${c.id}</b></td><td>N${c.n.entry??'—'}</td><td>N${c.n.firstCut??'—'}</td><td>N${c.n.end??'—'}</td><td>${fmtN(c.center[0],1)}; ${fmtN(c.center[1],1)}</td><td>${fmtN(c.zMin,3)}</td></tr>`).join('')}</tbody></table>
   <p class="src">Ordem de execução do programa. Cavidade = trecho de corte entre reposicionamentos em rápido; centro e Z do centro da ferramenta. Faixa de blocos: do reposicionamento até a subida.${det&&det.g43?' Aproximação do programa: G43 Z'+fmtN(det.g43.z,3)+' H'+det.g43.h+' (linha '+(det.g43.line+1)+').':''}${det&&det.home?' Retorno em Z de máquina: '+esc(det.home.text.trim())+'.':''}</p></details>`;
 }
 h+=`<p class="src">A validação virtual não substitui a conferência de fixação, offsets, folgas e a execução supervisionada na máquina.</p>`;
 el.innerHTML=h;updateExportAction();
 el.querySelectorAll('.cav-chip[data-cav]').forEach(b=>b.onclick=e=>toggleCavity(+b.dataset.cav,e.shiftKey));
 el.querySelectorAll('[data-keep]').forEach(b=>b.onclick=()=>{const ids=[...RS.sel].sort((a,b)=>a-b);const k=new Set(keptStops(ids));const x=+b.dataset.keep;k.has(x)?k.delete(x):k.add(x);RS.keep=[...k];generationEpoch++;busy(null);RS.result=null;renderResume()});
 const on=(id,f)=>{const n=$(id);if(n)n.onclick=f};
 on('cavAll',()=>setSelection(list.map(c=>c.id)));on('cavNone',()=>{RS.confirmDone=false;setSelection([])});
 on('cavMissing',()=>setSelection(list.filter(c=>!RS.done.has(c.id)).map(c=>c.id)));on('cavDoneAsk',()=>{RS.confirmDone=true;renderResume()});on('cavDoneNo',()=>{RS.confirmDone=false;renderResume()});
 on('cavDoneYes',()=>{RS.sel.forEach(id=>RS.done.add(id));RS.confirmDone=false;setSelection(list.filter(c=>!RS.done.has(c.id)).map(c=>c.id))});on('cavDoneClear',()=>{RS.done=new Set();buildCavityMarks(true);renderResume()});on('cavFrom',()=>setSelection(list.filter(c=>c.id>=RS.anchor).map(c=>c.id)));
 on('resumeGen',()=>{busy('Gerando e conferindo o programa…');const phys=[...RS.sel].sort((a,b)=>a-b);const mc=typeof stopMachine==='function'?stopMachine():null;post({type:'resume',ids:regionIdsFor(phys),physIds:phys,name:cur.name,sha:cur.sha,keepStops:rootLineage()&&rootLineage().stop?keptStops(phys):[],machine:mc?JSON.parse(JSON.stringify(mc)):null})});
 on('resumeSim',simulateResume);on('resumeExport',exportResume);on('resumeCode',()=>SIM.querySelector('.sim-tabs button[data-sim-tab=code]').click());
 el.querySelectorAll('[data-issue-line]').forEach(n=>n.onclick=()=>{const l=+n.dataset.issueLine;gotoLine(l-1);SIM.querySelector('.sim-tabs button[data-sim-tab=code]').click()});
 on('resumeBack',()=>{const src=programs.find(p=>p.sha===cur.resume.sourceSha);if(src){refreshProgramSelect(src);openProgram(src)}});
}
function resumeVerifyText(r){const v=r.verify;return `Equivalência conferida: o programa gerado foi interpretado de novo e os ${v.cutPoints.toLocaleString('pt-BR')} movimentos de corte (${fmtN(v.cutLength/1000,1)} m) são idênticos aos das cavidades escolhidas no original, com o mesmo estado modal (ferramenta, S, F, G43/H, origem, refrigeração). ${v.lines.toLocaleString('pt-BR')} linhas.`}
function resumeTransitionsHtml(t){if(!t||!t.length)return '';return `<h3 class="sec">Transições montadas</h3>${t.map(x=>`<p class="src"><b>Antes da cavidade ${x.label??x.cavity}</b> (linhas ${x.lines[0]}–${x.lines[1]} do gerado): ${esc(x.text)}</p>`).join('')}`}
function resumeIssuesHtml(list){return `<ul>${(list||[]).map(i=>`<li>${esc(i.msg)}${i.line&&cur&&cur.resume?` <button class="btn btn-link" data-issue-line="${i.line}">ver linha ${i.line}</button>`:i.line?` <small>(linha ${i.line} do candidato)</small>`:''}</li>`).join('')}</ul>`}
function resumeNotesHtml(r){const n=[...(r.notes||[])];n.unshift(r.exit==='original'?'Encerramento: o do programa original, copiado como está (estado e posição antes dele conferidos).':'Encerramento: reconstruído; sobe com o retorno em Z de máquina do próprio programa e segue o encerramento original (conferido: sem movimento lateral fora da altura de máquina).');return `<h3 class="sec">Saída do programa</h3>${n.map(x=>`<p class="src">${esc(x)}</p>`).join('')}`}
function resumeWarningsHtml(w){return w&&w.length?`<div class="resume-card warn">${w.map(x=>esc(x)).join('<br>')}</div>`:''}
function onResume(r){if(exportBlockedDemo()){r.ok=r.exportable=false;const msg='Origem demonstrativa: posição de manutenção, parada e retomada não validadas por máquina.';r.issues.push({msg,line:null});r.blocked.push(msg)}if(r.physIds){r.regionIds=r.ids;r.ids=r.physIds;if(!r.lineage)r.fileName=targetFileName(CNCResume.fileName(cur.name,r.physIds),r)}RS.result=r;renderResume();const t=SIM.querySelector('.sim-tabs button[data-sim-tab=resume]');if(t&&t.getAttribute('aria-pressed')!=='true')t.click()}
function textBytes(text){return bytesFromLines([text],'')}
async function simulateResume(){
 const r=RS.result;if(!r||!r.candidate)return;const source=cur;
 await addProgram(r.fileName,textBytes(r.text),'gerado no simulador: retomada de '+source.name+' (cavidades '+labText(r.ids)+(r.lineage&&r.lineage.stopsKept.length?'; paradas depois das '+r.lineage.stopsKept.join(', '):'')+') · máquina de destino '+targetLabel(r)+', '+(r.exportable?'equivalência conferida':'candidato para análise, exportação bloqueada'),
  {resume:{target:r.target,targetIssues:r.targetIssues,source:source.name,sourceSha:source.sha,ids:r.ids,total:cavities().length,labelTotal:rootLineage()&&rootLineage().labelTotal||null,stopsKept:r.lineage?r.lineage.stopsKept:[],stopprog:r.stopprog||null,verify:r.verify,transitions:r.transitions,warnings:r.warnings,notes:r.notes,exit:r.exit,exportable:r.exportable,issues:r.issues,issueLines:new Set(r.issues.flatMap(i=>i.line?Array.from({length:(i.end||i.line)-i.line+1},(_,k)=>i.line+k):[]))},demo:r.demo?'repasse in-process raio 0,0; somente simulação':source.demo||(source.parent&&source.parent.demo)||null,parent:source.parent||source,kind:'resume',ids:r.ids});
 selectTab(r.exportable?'sim':'resume',!r.exportable); // 3D livre quando conferido; com pendência, mostrar os motivos
}
function exportBlockedDemo(){return !!(cur&&!cur.stopprog&&(cur.demo||cur.parent&&cur.parent.demo))}
function updateExportAction(){
 if(cur&&cur.stopprog){const sp=cur.stopprog;$('exportTap').disabled=!sp.exportable;$('maintenanceDemo').hidden=true;$('toggleNumbers').hidden=!P.res;$('exportTap').title=sp.exportable?'Baixar o TAP de teste com a parada programada':'Exportação bloqueada: veja Parada programada';$('exportStatus').textContent=sp.exportable?'Programa de teste · validar na máquina':'Exportação bloqueada: veja Parada programada';return}
 if(cur&&cur.facing){const f=cur.facing;$('exportTap').disabled=!f.exportable;$('maintenanceDemo').hidden=true;$('toggleNumbers').hidden=!P.res;$('exportTap').title=f.exportable?'Baixar o TAP de teste do faceamento multipasse':'Exportação bloqueada: veja Faceamento multipasse';$('exportStatus').textContent=f.exportable?'Programa de teste · validar na máquina':'Exportação bloqueada: veja Faceamento multipasse';return}
 if(cur&&cur.calib){const c=cur.calib;$('exportTap').disabled=!c.exportable;$('maintenanceDemo').hidden=true;$('toggleNumbers').hidden=!P.res;$('exportTap').title=c.exportable?'Baixar o TAP de teste da calibração in-process':'Exportação bloqueada: veja In-Process';$('exportStatus').textContent=c.exportable?'Programa de teste · validar na máquina':'Exportação bloqueada: veja In-Process';return}
 const r=cur&&cur.resume?cur.resume:RS.result;const demo=exportBlockedDemo();
 const ok=!!(r&&r.exportable&&!demo);$('exportTap').disabled=!ok;$('maintenanceDemo').hidden=!(demo||r&&r.candidate&&!r.exportable||calibActive()&&!calibPlan().auto);$('toggleNumbers').hidden=!P.res;
 $('exportTap').title=ok?'Baixar o TAP derivado com equivalência conferida':'Exportação depende da validação do programa derivado';
 $('exportStatus').textContent=demo?'Demonstração: TAP bloqueado. Posição de manutenção não validada.':ok?'Programa conferido — pronto para exportar':r?'Exportação bloqueada: confira o motivo em Retomar.':RS.sel.size?'Gere e confira a retomada para exportar.':'Selecione cavidades em Retomar.';
}
function exportResume(){
 if(exportBlockedDemo()&&!(cur&&(cur.calib||cur.facing)))return;
 let bytes,name;if(cur&&cur.facing){if(!cur.facing.exportable)return;bytes=cur.bytes;name=cur.name}else if(cur&&cur.calib){if(!cur.calib.exportable)return;bytes=cur.bytes;name=cur.name}else if(cur&&cur.stopprog){if(!cur.stopprog.exportable)return;bytes=cur.bytes;name=cur.name}else if(cur&&cur.resume){if(!cur.resume.exportable)return;bytes=cur.bytes;name=cur.name}else{const r=RS.result;if(!r||!r.exportable)return;bytes=textBytes(r.text);name=r.fileName}
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
 if(cur&&cur.calib)calibExported(name);
}
