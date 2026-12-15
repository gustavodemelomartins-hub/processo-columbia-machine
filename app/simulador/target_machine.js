/* Simulador CNC · Máquina de destino: para qual máquina cadastrada o programa gerado é preparado.
 * Fragmento do mesmo escopo de simulador_ui.js (build). Vale para todas as gerações (Retomar, Parada programada,
 * In-Process, Faceamento multipasse). Padrão: a máquina do Processo (ou do processo local); troca livre, sem mudar a OS.
 * Regras: dados de uma máquina nunca são copiados para outra. Programa escrito para outra máquina com G53 (posições de
 * máquina) ou com comando diferente/não levantado gera prévia e simulação, mas a exportação fica bloqueada.
 */
const TM_KEY='columbia-sim-maquina-destino-v1';
function tmStore(){try{const s=JSON.parse(sessionStorage.getItem(TM_KEY)||'{}');return s&&typeof s==='object'?s:{}}catch{return {}}}
function tmMachines(){return typeof MACHINE_PROFILES!=='undefined'?MACHINE_PROFILES.machines:[]}
function tmMachine(id){return tmMachines().find(m=>m.id===id)||null}
function tmBase(m){return m&&typeof MACHINE_PROFILES!=='undefined'&&m.baseProfileId?MACHINE_PROFILES.baseProfiles[m.baseProfileId]||null:null}
function tmControl(m){if(!m)return null;if(m.control)return m.control;const b=tmBase(m);return b&&b.control||null}
function tmTable(m){if(!m)return null;if(m.tableMm)return m.tableMm;const b=tmBase(m);return b&&b.tableMm||null}
function tmStatus(m){return m&&(m.dataStatus||(tmBase(m)||{}).dataStatus)||null}
// Máquina para a qual o programa original foi escrito: processo local, OS do Processo ou desconhecida.
function tmOriginId(root){if(!root)return null;if(root.local)return root.local.machineId||null;if(root.os&&typeof PROCESS_CONFIG!=='undefined')return PROCESS_CONFIG.machine_id||null;return null}
// Escolha guardada por programa (nome + SHA) e origem: o mesmo TAP num processo de outra máquina começa na dela.
function tmKey(r){return r.name+'|'+(r.sha||'').slice(0,16)+'|'+(tmOriginId(r)||'')}
function tmRoot(){return cur?(cur.parent||cur):null}
function tmDerivedInfo(){return cur&&(cur.facing||cur.calib||cur.stopprog||cur.resume)||null}
function targetId(){
 const d=tmDerivedInfo();if(d&&d.target&&d.target.id)return d.target.id;
 const r=tmRoot();if(!r)return null;const s=tmStore();
 const k=tmKey(r);if(s[k]&&tmMachine(s[k]))return s[k];
 const o=tmOriginId(r);if(o)return o;
 const lin=r.lineage;if(lin&&lin.machine){const mm=tmMachines().find(x=>x.name===lin.machine);if(mm)return mm.id} // programa reaberto: máquina das paradas do arquivo
 const legacy=typeof stopStore==='function'?stopStore().selected:'';return legacy&&tmMachine(legacy)?legacy:null;
}
function targetMachine(){return tmMachine(targetId())}
function setTarget(id){const r=tmRoot();if(!r)return;const s=tmStore(),k=tmKey(r);if(id)s[k]=id;else delete s[k];try{sessionStorage.setItem(TM_KEY,JSON.stringify(s))}catch{}}
function tmG53Lines(root){
 if(!root||!root.bytes)return [];if(root._g53)return root._g53;
 const L=new TextDecoder('latin1').decode(root.bytes).split(/\r\n|\r|\n/);const out=[];
 L.forEach((t,i)=>{const c=t.replace(/\([^)]*\)/g,'').toUpperCase();if(/G0*53(?![\d.])/.test(c))out.push(i+1)});
 root._g53=out;return out;
}
// Avaliação da máquina de destino para o programa aberto: avisos e bloqueios de exportação.
function targetGate(){
 const root=tmRoot(),m=targetMachine(),o=tmMachine(tmOriginId(root));const issues=[];
 const add=(block,msg)=>issues.push({block,msg});
 if(!m){add(false,'Máquina de destino não informada: o programa é tratado como escrito para a máquina em que vai rodar.');return {machine:null,origin:o,issues}}
 const tc=tmControl(m);
 if(!tc)add(false,'Comando CNC da '+m.name+' não levantado.');
 if(tmStatus(m)&&tmStatus(m)!=='CONFIRMADO')add(false,'Cadastro da '+m.name+' '+(tmStatus(m)==='PROVISORIO'?'provisório':'a confirmar')+': dados da máquina ainda não levantados na própria máquina.');
 if(!o)add(false,'Máquina de origem do programa não identificada: o código é tratado como escrito para a '+m.name+'.');
 else if(o.id!==m.id){
  const g=tmG53Lines(root);
  if(g.length)add(true,'O '+root.name+' foi escrito para a '+o.name+' e tem '+g.length+' bloco(s) G53 (posições de máquina, linhas '+g.slice(0,4).join(', ')+(g.length>4?'…':'')+'). Essas posições não valem para a '+m.name+' e não são reaproveitadas: exportação bloqueada. Para a '+m.name+', abra o TAP feito para ela (Abrir TAP) ou o processo dela em Processos.');
  const oc=tmControl(o);
  if(!oc||!tc)add(true,'Comando da '+(oc?m.name:o.name)+' não levantado: a compatibilidade do código entre '+o.name+' e '+m.name+' não pode ser conferida.');
  else if(oc!==tc)add(true,'Comando diferente ('+o.name+': '+oc+' · '+m.name+': '+tc+'): conferir a compatibilidade do código antes de exportar.');
 }
 return {machine:m,origin:o,issues};
}
// Aplicado a todo resultado de geração antes de virar programa: identifica a máquina e bloqueia o que não vale nela.
function applyTarget(r){
 if(!r)return r;const g=targetGate(),m=g.machine;
 r.target=m?{id:m.id,name:m.name,control:tmControl(m)}:null;r.targetIssues=g.issues;
 const blocks=g.issues.filter(i=>i.block).map(i=>i.msg);
 if(blocks.length){r.exportable=false;if('ok' in r)r.ok=false;if(Array.isArray(r.blocked))r.blocked.unshift(...blocks);if(Array.isArray(r.issues))r.issues.unshift(...blocks.map(msg=>({msg,line:null})))}
 if(r.fileName)r.fileName=targetFileName(r.fileName,r);
 return r;
}
// Programa gerado para outra máquina que não a de origem: sufixo com a máquina no nome do arquivo.
function targetFileName(name,r){const o=tmOriginId(tmRoot());const id=r&&r.target&&r.target.id;return id&&o&&id!==o?name.replace(/(\.[^.]+)?$/,'_'+id.toUpperCase().replace(/[^A-Z0-9]/g,'')+'$1'):name}
// Cabeçalho que o Worker escreve no programa gerado (identificação no arquivo exportado).
function targetPayload(){const m=targetMachine();return m?{name:m.name,control:tmControl(m)}:{name:null,control:null}}
function targetLabel(r){return r&&r.target?r.target.name:'máquina não informada'}

function renderTarget(){
 const sel=$('targetMachine'),note=$('targetNote');if(!sel)return;
 const root=tmRoot();const box=$('targetBox');if(box)box.hidden=!root;if(!root)return;
 const d=tmDerivedInfo(),id=targetId(),o=tmOriginId(root);
 sel.innerHTML=(id?'':'<option value="">Escolha a máquina…</option>')+tmMachines().map(m=>`<option value="${esc(m.id)}"${m.id===id?' selected':''}>${esc(m.name)}${m.id===o?' (processo)':''}</option>`).join('');
 sel.disabled=!!cur.parent;sel.title=cur.parent?'Programa gerado para esta máquina: volte ao original para gerar para outra':'Máquina para a qual os programas gerados são preparados; não muda a máquina da OS';
 const g=d&&d.target!==undefined?{issues:d.targetIssues||[],machine:tmMachine(d.target&&d.target.id)}:targetGate();
 const m=g.machine,tb=tmTable(m),bad=g.issues.filter(i=>i.block),warn=g.issues.filter(i=>!i.block);
 const parts=[];if(m)parts.push(tmControl(m)||'comando não levantado');
 if(m&&o&&m.id!==o)parts.push(tb?'3D: mesa '+tb.x+' × '+tb.y+' mm':'3D ilustrativo');
 note.dataset.state=bad.length?'bad':warn.length?'warn':'ok';
 note.textContent=(cur.parent?'Gerado para '+(m?m.name:'máquina não informada')+' · ':'')+parts.join(' · ')+(bad.length?' · exportação bloqueada':warn.length?' · '+warn.length+' aviso(s)':'');
 note.title=g.issues.map(i=>(i.block?'Bloqueia: ':'Aviso: ')+i.msg).join('\n');
 // Cabeçalho do simulador: com destino diferente do processo, a máquina de destino aparece no lugar da do processo.
 const ol=$('osLabel');if(ol){const base=ol.textContent.replace(/ · Máquina de destino: [^·]*$/,'');const on=tmMachine(o);
  ol.textContent=m&&o&&m.id!==o?(on?base.replace(' · '+on.name,' · processo '+on.name):base)+' · Máquina de destino: '+m.name:base}
 syncOsBarTarget();
 // Etiqueta do 3D: com outra máquina, o setup do Processo (fixação da OS) não vale; mostra a mesa do cadastro dela.
 const tag=$('setupTag');if(!tag)return;
 if(m&&o&&m.id!==o){if(!tag.dataset.target){tag.dataset.orig=tag.innerHTML;tag.dataset.origHidden=tag.hidden?'1':''}tag.dataset.target='1';tag.hidden=false;
  tag.innerHTML='<b>'+esc(m.name)+' · máquina de destino</b><span>'+(tb?'mesa '+tb.x+' × '+tb.y+' mm do cadastro ('+(tmStatus(m)==='PROVISORIO'?'provisório':'a confirmar')+')':'sem medidas cadastradas: mesa ilustrativa')+' · fixação da OS não se aplica</span>'}
 else if(tag.dataset.target){tag.innerHTML=tag.dataset.orig||'';tag.hidden=!!tag.dataset.origHidden;delete tag.dataset.target}
}
function targetIssuesHtml(r){
 const list=r&&r.targetIssues||[];if(!list.length)return '';
 return `<details class="resume-table target-issues"${list.some(i=>i.block)?' open':''}><summary>Máquina de destino: ${esc(targetLabel(r))} (${list.length})</summary><ul>${list.map(i=>`<li class="src"${i.block?' data-block="true"':''}>${i.block?'<b>Bloqueia:</b> ':''}${esc(i.msg)}</li>`).join('')}</ul></details>`;
}
$('targetMachine').onchange=e=>{setTarget(e.target.value);generationEpoch++;busy(null);if(typeof toolStopMsg!=='undefined')toolStopMsg='';buildMachine();requestRender();renderTarget();renderPanels()};

// Barra da OS (Processo) com o simulador aberto: a máquina da OS não muda, mas o destino diferente fica à vista.
function syncOsBarTarget(){
 const m=targetMachine(),o=tmOriginId(tmRoot());
 // Topo do site: com o simulador na tela, a máquina mostrada é a de destino quando difere da máquina da OS.
 const jm=document.getElementById('jobMachineName');
 if(jm){const job=jm.dataset.job||jm.textContent;const show=!SIM.hidden&&m&&m.name!==job;
  if(show){jm.dataset.job=job;jm.textContent='Destino: '+m.name;jm.title='Máquina de destino do simulador; a máquina da OS continua '+job}
  else if(jm.dataset.job){jm.textContent=jm.dataset.job;delete jm.dataset.job;jm.title=''}}
 const cell=document.querySelector('.osbar-machine');if(!cell)return;let sm=cell.querySelector('.osbar-target');
 const emb=document.body.classList.contains('process-cnc-open');
 if(!(emb&&m&&o&&m.id!==o)){if(sm)sm.remove();return}
 if(!sm){sm=document.createElement('small');sm.className='osbar-target';cell.append(sm)}sm.textContent='Simulador: destino '+m.name;
}
