/* Processos (#processos): lista de peças, tela da engenharia e troca para a vista do operador.
 * Fragmento de interface: usa ProcessDomain, ProcessStore, PROCESS_CONFIG, DATA, MACHINE_PROFILES, CNCInterpreter e CNCSim.
 * O processo de referência (OS 10-713) continua na vista #processo, intacto; daqui ele só é lido como biblioteca de setups.
 * Desenho e TAPs importados ficam neste navegador (IndexedDB). Nada é enviado à rede.
 */
const peEl=id=>document.getElementById(id);
const peEsc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const peFmt=(v,d=3)=>Number.isFinite(v)?v.toLocaleString('pt-BR',{maximumFractionDigits:d}):'—';
const PE_STEPS=[['peca','Peça e máquina'],['desenho','Desenho'],['programas','Programas'],['paradas','Paradas programadas'],['inspecoes','Inspeções'],['liberacao','Liberação']];
const pe={proc:null,mode:'eng',step:'peca',sel:null,lib:null,msg:'',url:null,opSel:0,showDrawing:false};
function peLib(){return pe.lib||(pe.lib=ProcessDomain.referenceLibrary(PROCESS_CONFIG,DATA))}
function peMachine(id){return (typeof MACHINE_PROFILES!=='undefined'?MACHINE_PROFILES.machines:[]).find(m=>m.id===id)||null}
const pePlanKey=(proc,name)=>'proc:'+proc.id+':'+name;
function peFingerprint(p){const s=JSON.stringify([p.machineId,p.drawing&&p.drawing.sha,p.programs.map(x=>[x.sha,x.setup,x.resolved||null]),p.inspections.map(i=>[i.id,i.program,i.nominal,i.tol,i.type,i.confirmed&&i.confirmed.at])]);let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)}return (h>>>0).toString(16)}
function peStopsCtx(p){const m=peMachine(p.machineId);const any=p.programs.some(x=>{const pl=QualityStore.get('plans',pePlanKey(p,x.name));return pl&&pl.stops&&pl.stops.length});
 const pv=m&&m.toolChangeStop&&m.toolChangeStop.physicalValidation;return any&&m&&m.toolChangeStop&&!(pv&&pv.paradaProgramada&&pv.paradaProgramada.validated===true)?{stopsNeedValidation:'Validar fisicamente na '+m.name+' a ida e a volta da troca (trajetória, G53 com G43 e posição com a ferramenta do programa)'}:{}}
function pePending(p){return ProcessDomain.pending(p,peStopsCtx(p))}
function peReleased(p){return !!(p.release&&p.release.fp===peFingerprint(p)&&pePending(p).length===0)}
async function peSave(){if(pe.proc)await ProcessStore.put(pe.proc)}

// ---------- rota e vista ----------
let peWorkOrder=null;
function peShow(on){
 const v=peEl('processos');if(!v)return;v.hidden=!on;document.body.classList.toggle('pe-mode',on);
 const wo=peEl('workOrder');if(wo){if(peWorkOrder===null)peWorkOrder=wo.textContent;if(!on)wo.textContent=peWorkOrder}
 if(on)document.querySelectorAll('[data-site-view]').forEach(a=>{if(a.dataset.siteView==='processos')a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')});
 else{const n=document.querySelector('[data-site-view="processos"]');if(n)n.removeAttribute('aria-current')}
}
async function peRoute(){
 const h=location.hash;const on=h==='#processos'||h.startsWith('#processos/');peShow(on);if(!on)return;
 const parts=h.split('/');const id=parts[1]?decodeURIComponent(parts[1]):null;
 if(!id){pe.proc=null;peRenderList();return}
 if(!pe.proc||pe.proc.id!==id){pe.proc=await ProcessStore.get(id);pe.sel=null;pe.opSel=0;pe.showDrawing=false;if(pe.url){URL.revokeObjectURL(pe.url);pe.url=null}}
 if(!pe.proc){location.hash='#processos';return}
 pe.mode=parts[2]==='operador'?'op':'eng';peRender();window.scrollTo(0,0);
}
function peHeader(){
 const p=pe.proc;peEl('peTitle').textContent=p?p.part.name||'Processo novo':'Processos';
 peEl('peCrumbPart').textContent=p?' › '+(p.part.name||'Processo novo'):'';
 const wo=peEl('workOrder');if(wo)wo.textContent=p?(p.part.drawingNumber||p.part.name||'Processo novo'):peWorkOrder;
 const st=peEl('peStatus');st.hidden=!p;if(p){const rel=peReleased(p);st.textContent=rel?'Liberado para execução':'Em preparação';st.dataset.s=rel?'ok':'prep'}
 peEl('peModes').hidden=!p;peEl('peModes').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.peMode===pe.mode)));
}
function peRender(){peHeader();if(pe.mode==='op')peRenderOperator();else peRenderEngineering()}

// ---------- lista de processos ----------
async function peRenderList(){
 peHeader();const list=(await ProcessStore.list()).sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt)));
 const R=PROCESS_CONFIG;const refSteps=peLib().length;
 let h=`<div class="pe-cards"><article class="pe-card"><span class="pe-tag">Processo de referência</span><h3>${peEsc(R.part.order_display)} · ${peEsc(R.part.name)}</h3>
  <p>${peEsc((peMachine(R.machine_id)||{}).name||'')} · ${refSteps} etapas com programa · setups usados como biblioteca para os processos novos (somente leitura).</p>
  <p class="pe-actions"><a class="ds-btn" href="#processo">Abrir processo</a></p></article>`;
 for(const p of list){const pend=pePending(p).length;const rel=peReleased(p);
  h+=`<article class="pe-card"><span class="pe-tag" data-s="${rel?'ok':'prep'}">${rel?'Liberado para execução':'Em preparação'+(pend?' · '+pend+' pendência'+(pend>1?'s':''):'')}</span><h3>${peEsc(p.part.name||'Processo novo')}</h3>
   <p>${peEsc([p.part.drawingNumber,(peMachine(p.machineId)||{}).name,p.programs.length+' programa'+(p.programs.length===1?'':'s'),p.programs.length?ProcessDomain.duration(ProcessDomain.totalSeconds(p.programs))+' (CAM)':null].filter(Boolean).join(' · '))}</p>
   <p class="pe-actions"><a class="ds-btn" data-variant="primary" href="#processos/${encodeURIComponent(p.id)}/operador">Operador</a><a class="ds-btn" href="#processos/${encodeURIComponent(p.id)}">Engenharia</a></p></article>`}
 h+=`</div><p class="pe-actions"><button class="ds-btn" data-variant="primary" id="peNew">Novo processo</button><button class="ds-btn" id="peImportPkg">Importar pacote</button></p>
  <p class="pe-note">Processos novos ficam só neste navegador, com o desenho e os programas importados. Nada é publicado no site nem enviado à rede. Para levar a outro computador, use "Exportar pacote".</p>`;
 if(pe.msg)h+=`<p class="pe-msg" role="status">${peEsc(pe.msg)}</p>`;
 peEl('peBody').innerHTML=h;peEl('peNew').onclick=peNew;peEl('peImportPkg').onclick=()=>peEl('pePackageInput').click();
}
async function peNew(){
 const id='p'+Date.now().toString(36);
 const p={id,schema:'columbia-processo-local/1',createdAt:new Date().toISOString(),part:{name:'',drawingNumber:'',material:'',raw:{x:null,y:null,z:null},cavities:null,massKg:null},engineer:'',machineId:'',drawing:null,programs:[],inspections:[],drawingMeasures:[],records:{},release:null};
 await ProcessStore.put(p);pe.proc=p;pe.step='peca';location.hash='#processos/'+id;
}
peEl('pePackageInput').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
 try{const p=ProcessStore.fromPackage(JSON.parse(await f.text()));
  for(const x of p.programs){const sha=await CNCInterpreter.sha256Hex(x.bytes);if(x.sha&&sha!==x.sha)throw new Error(x.name+': SHA-256 diferente do registrado no pacote.');x.sha=sha}
  if(p.drawing)p.drawing.sha=await CNCInterpreter.sha256Hex(p.drawing.bytes);
  const old=await ProcessStore.get(p.id);if(old)p.id=p.id+'-'+Date.now().toString(36);
  await ProcessStore.put(p);pe.msg='Pacote importado: '+(p.part.name||p.id)+' ('+p.programs.length+' programas, SHA-256 conferido).';pe.proc=p;location.hash='#processos/'+encodeURIComponent(p.id)+'/operador';
 }catch(err){pe.msg='Não foi possível importar: '+err.message;peRenderList()}};
function peExportPackage(){const p=pe.proc;const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(ProcessStore.toPackage(p))],{type:'application/json'}));
 a.download=(p.part.drawingNumber||p.part.name||p.id).replace(/[^\w.-]+/g,'_')+'_processo.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),3000)}

// ---------- engenharia ----------
function peRenderEngineering(){
 const p=pe.proc;const pend=pePending(p);
 let h=`<ol class="pe-stepper" role="list">${PE_STEPS.map(([k,l],i)=>`<li><button type="button" data-pe-step="${k}" aria-current="${pe.step===k?'step':'false'}"><span>${i+1}</span>${l}</button></li>`).join('')}</ol><div class="pe-section">`;
 h+=({peca:peStepPart,desenho:peStepDrawing,programas:peStepPrograms,paradas:peStepStops,inspecoes:peStepInspections,liberacao:peStepRelease})[pe.step](p,pend);
 const i=PE_STEPS.findIndex(s=>s[0]===pe.step);
 h+=`</div><p class="pe-actions pe-foot">${i>0?`<button class="ds-btn" data-pe-step="${PE_STEPS[i-1][0]}">Voltar</button>`:''}${i<PE_STEPS.length-1?`<button class="ds-btn" data-variant="primary" data-pe-step="${PE_STEPS[i+1][0]}">Próximo: ${PE_STEPS[i+1][1]}</button>`:''}<a class="ds-btn" data-variant="ghost" href="#processos/${encodeURIComponent(p.id)}/operador">Ver como o operador</a></p>`;
 if(pe.msg)h+=`<p class="pe-msg" role="status">${peEsc(pe.msg)}</p>`;pe.msg='';
 peEl('peBody').innerHTML=h;
 peEl('peBody').querySelectorAll('[data-pe-step]').forEach(b=>b.onclick=()=>{pe.step=b.dataset.peStep;peRender();window.scrollTo(0,0)});
 peBindEngineering(p);
}
function peField(label,key,val,type='text',extra=''){return `<label class="pe-field"><span>${label}</span><input type="${type}" data-pe-part="${key}" value="${peEsc(val??'')}" ${extra}></label>`}
function peStepPart(p){
 const r=p.part.raw;const ms=typeof MACHINE_PROFILES!=='undefined'?MACHINE_PROFILES.machines:[];
 return `<h3>Peça e máquina</h3><div class="pe-grid">
  ${peField('Peça','name',p.part.name,'text','placeholder="Nome da peça"')}${peField('Desenho nº','drawingNumber',p.part.drawingNumber)}${peField('Material','material',p.part.material)}
  ${peField('Cavidades','cavities',p.part.cavities,'number','min="0" step="1"')}${peField('Massa no desenho (kg)','massKg',p.part.massKg,'number','min="0" step="0.01"')}
  <label class="pe-field"><span>Máquina</span><select data-pe-part="machineId"><option value="">Escolha a máquina…</option>${ms.map(m=>`<option value="${peEsc(m.id)}"${p.machineId===m.id?' selected':''}>${peEsc(m.name)}</option>`).join('')}</select></label></div>
  <h4>Bruto</h4><div class="pe-grid">${peField('Comprimento X (mm)','raw.x',r.x,'number','min="0" step="0.01"')}${peField('Largura Y (mm)','raw.y',r.y,'number','min="0" step="0.01"')}${peField('Espessura Z (mm)','raw.z',r.z,'number','min="0" step="0.01"')}</div>
  <h4>Responsável</h4><div class="pe-grid">${peField('Engenharia (quem confere e libera)','engineer',p.engineer,'text','placeholder="Nome"')}</div>
  <p class="pe-note">Valores informados pela engenharia. O bruto é usado no simulador com X/Y no centro e Z no topo, como sugestão a conferir.</p>
  <details class="pe-more"><summary>Mais opções</summary><p class="pe-actions"><button class="ds-btn" id="peExport">Exportar pacote</button><button class="ds-btn" data-variant="ghost" id="peDelete">Excluir este processo</button></p><p class="pe-note">O pacote contém o desenho e os programas: não publicar sem autorização da empresa.</p></details>`;
}
function peStepDrawing(p){
 let h='<h3>Desenho</h3>';
 if(p.drawing){h+=`<p class="pe-file"><b>${peEsc(p.drawing.name)}</b> · ${peFmt(p.drawing.bytes.length/1024,0)} KB · SHA-256 ${peEsc((p.drawing.sha||'').slice(0,12))}</p><p class="pe-actions"><button class="ds-btn" id="peDrawOpen">Abrir em outra aba</button><button class="ds-btn" id="peDrawPick">Trocar desenho</button></p>${peDrawingFrame(p)}`}
 else h+=`<p class="pe-drop">Anexe o desenho da peça (PDF ou imagem). Ele fica só neste navegador.</p><p class="pe-actions"><button class="ds-btn" data-variant="primary" id="peDrawPick">Anexar desenho</button></p>`;
 h+=`<h4>Medidas do desenho</h4><p class="pe-note">Toda medida lida do desenho fica <b>pendente de confirmação da engenharia</b> até ser confirmada no ponto de inspeção.</p>`;
 h+=p.drawingMeasures.length?`<table class="ds-table pe-table"><thead><tr><th>Medida</th><th>Nominal</th><th>Tolerância</th><th>Origem</th></tr></thead><tbody>${p.drawingMeasures.map(m=>`<tr><td>${peEsc(m.label)}</td><td>${m.nominal!==null?peFmt(m.nominal):'—'}</td><td>${m.tol!==null?'± '+peFmt(m.tol):'—'}</td><td><small>${peEsc(m.source||'')}</small></td></tr>`).join('')}</tbody></table>`:'<p class="pe-note">Nenhuma medida cadastrada.</p>';
 h+=`<details class="pe-more"><summary>Adicionar medida</summary><div class="pe-grid"><label class="pe-field"><span>Descrição</span><input id="peMLabel" placeholder="ex.: Cavidade · largura"></label><label class="pe-field"><span>Nominal (mm)</span><input id="peMNom" inputmode="decimal"></label><label class="pe-field"><span>Tolerância ± (mm)</span><input id="peMTol" inputmode="decimal"></label><label class="pe-field"><span>Onde no desenho</span><input id="peMSrc" placeholder="ex.: detalhe A"></label></div><p class="pe-actions"><button class="ds-btn" id="peMAdd">Adicionar</button></p></details>`;
 return h;
}
function peDrawingUrl(p){if(!pe.url&&p.drawing)pe.url=URL.createObjectURL(new Blob([p.drawing.bytes],{type:p.drawing.type||'application/pdf'}));return pe.url}
function peDrawingFrame(p){const u=peDrawingUrl(p);if(!u)return '';return /^image\//.test(p.drawing.type)?`<img class="pe-drawing" src="${u}" alt="Desenho ${peEsc(p.drawing.name)}">`:`<iframe class="pe-drawing" src="${u}" title="Desenho ${peEsc(p.drawing.name)}"></iframe>`}
