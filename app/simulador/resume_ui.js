/* Simulador CNC · Retomar usinagem (aba "Retomar"): escolher cavidades, gerar, conferir, simular e exportar.
 * Fragmento do mesmo escopo de simulador_ui.js e simulador_scene.js (build). A lógica está em cavity_resume.js
 * e roda no Worker; aqui só a tela e o destaque 3D. Nada é gravado sobre o original nem enviado à rede.
 */
const RS={sel:new Set(),anchor:null,result:null};
let cavityGroup=null;
function cavities(){return P.res&&P.res.resume?P.res.resume.cavities:[]}
function resetResume(){RS.sel=new Set();RS.anchor=null;RS.result=null}
function resumeState(){const r=RS.result;return P.res?{cavities:cavities().length,selected:[...RS.sel].sort((a,b)=>a-b),ok:r?r.ok:null,candidate:r?r.candidate:null,exportable:r?r.exportable:null,blocked:r?r.blocked.length:null,exit:r?r.exit:null,fileName:r?r.fileName:null,generated:!!(cur&&cur.resume),generatedExportable:cur&&cur.resume?cur.resume.exportable:null}:null}
const rangeText=ids=>CNCResume.rangeLabel(ids).map(s=>s.replace('-','–')).join(', ');

// ---------- 3D: número de cada cavidade e percurso das escolhidas em destaque ----------
function labelSprite(text,on){
 const c=document.createElement('canvas');c.width=c.height=96;const g=c.getContext('2d');
 g.fillStyle=on?'#d9480f':'rgba(52,73,94,.82)';g.beginPath();g.arc(48,48,44,0,Math.PI*2);g.fill();
 g.lineWidth=5;g.strokeStyle='#fff';g.stroke();g.fillStyle='#fff';g.font='bold 46px "Segoe UI",system-ui,sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillText(text,48,51);
 const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;
 const s=new THREE.Sprite(new THREE.SpriteMaterial({map:t,depthTest:false,transparent:true}));s.renderOrder=6;return s;
}
function buildCavityMarks(){
 disposeObj(cavityGroup);cavityGroup=new THREE.Group();cavityGroup.name='cavidades-retomada';
 const list=cavities();if(cur&&cur.resume&&!RS.sel.size)RS.sel=new Set(list.map(c=>c.id)); // programa gerado: tudo em destaque
 if(!P.res||list.length<2&&!(cur&&cur.resume)){root3d.add(cavityGroup);return}
 const p=P.res.points;const s=settings.stock;const size=Math.max(14,Math.min(40,Math.max(s.w,s.h)*.035));
 const pos=[];
 for(const c of list){
  const on=RS.sel.has(c.id);
  if(on)for(let i=Math.max(1,c.points[0]);i<=c.points[1];i++){const k=p.kind[i];if(!(k===1||k===2||k===4))continue;
   if(!(Number.isFinite(p.x[i-1])&&Number.isFinite(p.z[i-1])&&Number.isFinite(p.x[i])&&Number.isFinite(p.z[i])))continue;
   W(p.x[i-1],p.y[i-1],p.z[i-1],tmp);pos.push(tmp.x,tmp.y,tmp.z);W(p.x[i],p.y[i],p.z[i],tmp);pos.push(tmp.x,tmp.y,tmp.z)}
  const l=labelSprite(String(cur&&cur.resume&&cur.resume.ids.length===list.length?cur.resume.ids[c.id-1]:c.id),on); // gerado: número da cavidade no originalW(c.center[0],c.center[1],(Number.isFinite(c.zMax)?Math.max(c.zMax,settings.zero.topZ):settings.zero.topZ)+size,l.position);l.scale.set(size,size,1);cavityGroup.add(l);
 }
 if(pos.length){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));const line=new THREE.LineSegments(g,new THREE.LineBasicMaterial({color:0xe8590c,transparent:true,opacity:.95,depthTest:false}));line.renderOrder=5;line.frustumCulled=false;cavityGroup.add(line)}
 root3d.add(cavityGroup);draw();
}

// ---------- aba Retomar ----------
function setSelection(ids){RS.sel=new Set(ids);RS.result=null;buildCavityMarks();renderResume()}
function toggleCavity(id,shift){
 if(shift&&RS.anchor!==null){const a=Math.min(RS.anchor,id),b=Math.max(RS.anchor,id);const s=new Set(RS.sel);for(let k=a;k<=b;k++)s.add(k);RS.anchor=id;setSelection(s);return}
 const s=new Set(RS.sel);s.has(id)?s.delete(id):s.add(id);RS.anchor=id;setSelection(s);
}
function renderResume(){
 const el=$('resumePanel');if(!el||!P.res)return;const list=cavities();const det=P.res.resume;
 let h='';
 if(cur&&cur.resume){
  const r=cur.resume;
  h+=r.exportable?`<div class="resume-card ok" role="status"><b>Programa gerado e conferido</b> a partir de ${esc(r.source)} · cavidades ${esc(rangeText(r.ids))} de ${r.total}<br>${resumeVerifyText(r)}</div>`
   :`<div class="resume-card bad" role="alert"><b>Candidato para análise: exportação bloqueada.</b> Gerado a partir de ${esc(r.source)} · cavidades ${esc(rangeText(r.ids))} de ${r.total}. As linhas com problema estão marcadas no código.${resumeIssuesHtml(r.issues)}</div>`;
  h+=`<p class="resume-actions">${r.exportable?'<button class="btn btn-primary" id="sim-resumeExport">Exportar TAP</button>':''}<button class="btn" id="sim-resumeCode">Ver código</button><button class="btn" id="sim-resumeBack">Voltar ao original</button></p>`;
  h+=`<p class="src">Arquivo: <b>${esc(cur.name)}</b>. É este programa, gerado e interpretado de novo, que está na tela.</p>`;
  h+=resumeNotesHtml(r)+resumeTransitionsHtml(r.transitions)+resumeWarningsHtml(r.warnings);
 }else if(!list.length){
  h+='<p class="note">Nenhuma cavidade reconhecida neste programa: não há trechos de corte separados por reposicionamento em rápido.</p>';
 }else{
  const ids=[...RS.sel].sort((a,b)=>a-b);
  h+=`<p class="note">Escolha as cavidades a usinar. Toque liga e desliga<span class="desk">; Shift + clique marca um intervalo</span>.</p>`;
  h+=`<div class="cav-grid" role="group" aria-label="Cavidades na ordem de execução">${list.map(c=>`<button class="cav-chip" data-cav="${c.id}" aria-pressed="${RS.sel.has(c.id)}" title="Cavidade ${c.id}: N${c.n.entry??'—'} a N${c.n.end??'—'}"><b>${c.id}</b><small>N${c.n.entry??'—'}</small></button>`).join('')}</div>`;
  h+=`<p class="resume-quick"><button class="btn" id="sim-cavAll">Todas</button><button class="btn" id="sim-cavNone">Nenhuma</button>${RS.anchor!==null&&RS.anchor<list.length?`<button class="btn" id="sim-cavFrom">Da ${RS.anchor} até a ${list.length}</button>`:''}</p>`;
  if(ids.length){const f=list[ids[0]-1];h+=`<p class="v resume-sum"><b>Cavidades ${esc(rangeText(ids))}</b> · ${ids.length} de ${list.length} · início no bloco N${f.n.entry??'—'} (linha ${f.lines.entry+1})</p>`}
  h+=`<p><button class="btn btn-primary btn-wide" id="sim-resumeGen" ${ids.length?'':'disabled'}>Gerar programa</button></p>`;
  const r=RS.result;
  if(r&&r.exportable){
   h+=`<div class="resume-card ok" role="status"><b>Pronto para simular e exportar.</b> ${resumeVerifyText(r)}</div>`;
   h+=`<p class="resume-actions"><button class="btn btn-primary" id="sim-resumeSim">Simular e ver código</button><button class="btn" id="sim-resumeExport">Exportar TAP</button></p>`;
   h+=resumeNotesHtml(r)+resumeTransitionsHtml(r.transitions)+resumeWarningsHtml(r.warnings);
  }else if(r&&r.candidate){
   h+=`<div class="resume-card bad" role="alert"><b>Candidato gerado, exportação bloqueada.</b> Dá para simular e ver o código; o problema fica marcado.${resumeIssuesHtml(r.issues)}</div>`;
   h+=`<p class="resume-actions"><button class="btn btn-primary" id="sim-resumeSim">Simular e ver código</button></p>`+resumeNotesHtml(r)+resumeWarningsHtml(r.warnings);
  }else if(r){
   h+=`<div class="resume-card bad" role="alert"><b>Não foi possível montar o programa.</b><ul>${r.hard.map(b=>`<li>${esc(b)}</li>`).join('')}</ul></div>`;
  }
  h+=`<details class="resume-table"><summary>Blocos de cada cavidade</summary><table class="mini"><thead><tr><th>Cav.</th><th>Início</th><th>1º corte</th><th>Fim</th><th>Centro X; Y</th><th>Z mín</th></tr></thead><tbody>${list.map(c=>`<tr><td><b>${c.id}</b></td><td>N${c.n.entry??'—'}</td><td>N${c.n.firstCut??'—'}</td><td>N${c.n.end??'—'}</td><td>${fmtN(c.center[0],1)}; ${fmtN(c.center[1],1)}</td><td>${fmtN(c.zMin,3)}</td></tr>`).join('')}</tbody></table>
   <p class="src">Ordem de execução do programa. Cavidade = trecho de corte entre reposicionamentos em rápido; centro e Z do centro da ferramenta. Faixa de blocos: do reposicionamento até a subida.${det&&det.g43?' Aproximação do programa: G43 Z'+fmtN(det.g43.z,3)+' H'+det.g43.h+' (linha '+(det.g43.line+1)+').':''}${det&&det.home?' Retorno em Z de máquina: '+esc(det.home.text.trim())+'.':''}</p></details>`;
 }
 h+=`<p class="src">A validação virtual não substitui a conferência de fixação, offsets, folgas e a execução supervisionada na máquina.</p>`;
 el.innerHTML=h;
 el.querySelectorAll('.cav-chip').forEach(b=>b.onclick=e=>toggleCavity(+b.dataset.cav,e.shiftKey));
 const on=(id,f)=>{const n=$(id);if(n)n.onclick=f};
 on('cavAll',()=>setSelection(list.map(c=>c.id)));on('cavNone',()=>setSelection([]));on('cavFrom',()=>setSelection(list.filter(c=>c.id>=RS.anchor).map(c=>c.id)));
 on('resumeGen',()=>{busy('Gerando e conferindo o programa…');post({type:'resume',ids:[...RS.sel],name:cur.name,sha:cur.sha})});
 on('resumeSim',simulateResume);on('resumeExport',exportResume);on('resumeCode',()=>SIM.querySelector('.sim-tabs button[data-sim-tab=code]').click());
 el.querySelectorAll('[data-issue-line]').forEach(n=>n.onclick=()=>{const l=+n.dataset.issueLine;gotoLine(l-1);SIM.querySelector('.sim-tabs button[data-sim-tab=code]').click()});
 on('resumeBack',()=>{const src=programs.find(p=>p.sha===cur.resume.sourceSha);if(src){refreshProgramSelect(src);openProgram(src)}});
}
function resumeVerifyText(r){const v=r.verify;return `Equivalência conferida: o programa gerado foi interpretado de novo e os ${v.cutPoints.toLocaleString('pt-BR')} movimentos de corte (${fmtN(v.cutLength/1000,1)} m) são idênticos aos das cavidades escolhidas no original, com o mesmo estado modal (ferramenta, S, F, G43/H, origem, refrigeração). ${v.lines.toLocaleString('pt-BR')} linhas.`}
function resumeTransitionsHtml(t){if(!t||!t.length)return '';return `<h3 class="sec">Transições montadas</h3>${t.map(x=>`<p class="src"><b>Antes da cavidade ${x.cavity}</b> (linhas ${x.lines[0]}–${x.lines[1]} do gerado): ${esc(x.text)}</p>`).join('')}`}
function resumeIssuesHtml(list){return `<ul>${(list||[]).map(i=>`<li>${esc(i.msg)}${i.line&&cur&&cur.resume?` <button class="btn btn-link" data-issue-line="${i.line}">ver linha ${i.line}</button>`:i.line?` <small>(linha ${i.line} do candidato)</small>`:''}</li>`).join('')}</ul>`}
function resumeNotesHtml(r){const n=[...(r.notes||[])];n.unshift(r.exit==='original'?'Encerramento: o do programa original, copiado como está (estado e posição antes dele conferidos).':'Encerramento: reconstruído; sobe com o retorno em Z de máquina do próprio programa e segue o encerramento original (conferido: sem movimento lateral fora da altura de máquina).');return `<h3 class="sec">Saída do programa</h3>${n.map(x=>`<p class="src">${esc(x)}</p>`).join('')}`}
function resumeWarningsHtml(w){return w&&w.length?`<div class="resume-card warn">${w.map(x=>esc(x)).join('<br>')}</div>`:''}
function onResume(r){RS.result=r;renderResume();const t=SIM.querySelector('.sim-tabs button[data-sim-tab=resume]');if(t&&t.getAttribute('aria-selected')!=='true')t.click()}
function textBytes(text){return bytesFromLines([text],'')}
async function simulateResume(){
 const r=RS.result;if(!r||!r.candidate)return;const source=cur;
 await addProgram(r.fileName,textBytes(r.text),'gerado no simulador: retomada de '+source.name+' (cavidades '+rangeText(r.ids)+'), '+(r.exportable?'equivalência conferida':'candidato para análise, exportação bloqueada'),
  {resume:{source:source.name,sourceSha:source.sha,ids:r.ids,total:cavities().length,verify:r.verify,transitions:r.transitions,warnings:r.warnings,notes:r.notes,exit:r.exit,exportable:r.exportable,issues:r.issues,issueLines:new Set(r.issues.flatMap(i=>i.line?Array.from({length:(i.end||i.line)-i.line+1},(_,k)=>i.line+k):[]))}});
 SIM.querySelector('.sim-tabs button[data-sim-tab='+(r.exportable?'code':'resume')+']').click(); // código completo à vista; com pendência, a lista que aponta as linhas
}
function exportResume(){
 let bytes,name;if(cur&&cur.resume){if(!cur.resume.exportable)return;bytes=cur.bytes;name=cur.name}else{const r=RS.result;if(!r||!r.exportable)return;bytes=textBytes(r.text);name=r.fileName}
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
