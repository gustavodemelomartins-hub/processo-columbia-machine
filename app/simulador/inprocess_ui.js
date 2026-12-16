/* Simulador CNC · In-Process de acabamento para TAP aberto fora do plano da OS (cavidades e raios dos cantos).
 * Fragmento do mesmo escopo de sim_panels.js (build). Fluxo:
 *  1. escolher uma ou mais cavidades (no 3D ou nos números); 2. o gerador identifica todos os passes do lugar;
 *  3. programa de teste copiado do original (CNCCalibration, conferido); 4. simular; 5. exportar;
 *  6. usinar e medir; 7. registrar medidas e correções do operador; 8. aprovar; 9. gerar as restantes.
 * Regras: simular ou exportar não marca nada como usinado nem aprovado; "Usinada" só depois de exportar um programa com a
 * cavidade e só por ação do operador; aprovar só com medida registrada daquela usinagem. Correções são só registro: nada
 * é aplicado na máquina. Registros acumulam em QualityStore → calibrations['arq:<sha16>|T<n>'] (navegador).
 */
const IP={key:null,sel:new Set()};
function ipState(){const k=calibKey();if(IP.key!==k){IP.key=k;IP.sel=new Set()}return IP}
function ipCav(rec,id){return (rec.cav||{})[id]||{}}
// Tentativa = maior usinagem registrada nas cavidades + 1 (repasse). Gerar ou exportar de novo não conta como tentativa.
function ipAttempt(rec,ids){let n=0;for(const id of ids){const c=ipCav(rec,id);if(c.machined)n=Math.max(n,c.machined.attempt||1)}return n+1}
function ipExported(rec,id){return (rec.programs||[]).filter(p=>p.exported&&p.exportable&&p.ids.includes(id)&&(p.purpose==='selecao'||p.purpose==='restantes'))}
function ipLastExport(rec,id){const l=ipExported(rec,id);return l.length?l[l.length-1]:null}
// Estado de cada cavidade para a tela e o 3D: aprovada > usinada (aguarda aprovação) > exportada > gerada > nenhum.
function ipStatus(rec,id){const c=ipCav(rec,id),e=ipLastExport(rec,id);
 if(c.machined&&(!e||(e.attempt||1)<=c.machined.attempt))return c.approved&&c.approved.attempt===c.machined.attempt?'aprovada':'usinada';
 if(e)return 'exportada';return (rec.programs||[]).some(p=>p.ids.includes(id))?'gerada':'nova'}
const IP_LABEL={aprovada:'Aprovada',usinada:'Usinada · aguarda aprovação',exportada:'TAP exportado',gerada:'Programa gerado',nova:''};
function ipUpdate(id,f){QualityStore.update('calibrations',calibKey(),r=>{r.cav=r.cav||{};const c=r.cav[id]=r.cav[id]||{};f(c,r);r.updatedAt=new Date().toISOString();return r});renderCalib();buildCavityMarks()}
function ipToggle(id){ipState();if(IP.sel.has(id))IP.sel.delete(id);else IP.sel.add(id);generationEpoch++;busy(null);renderCalib();buildCavityMarks()}
// Exportação do programa In-Process aberto: registra no histórico (habilita "Usinada na máquina").
function calibExported(name){const plan=calibPlan();if(!plan||!plan.auto)return;
 QualityStore.update('calibrations',calibKey(),r=>{const p=(r.programs||[]).slice().reverse().find(x=>x.fileName===name&&x.exportable);if(p&&!p.exported)p.exported=new Date().toISOString();return r});renderCalib()}
function ipRemaining(rec,plan){return plan.cavities.map(c=>c.id).filter(id=>!ipCav(rec,id).machined)}
function ipStyle(id){const rec=calibRec();const st=ipStatus(rec,id);ipState();return IP.sel.has(id)?'sel':st==='aprovada'?'done':st==='usinada'?'pilot':'base'}

function renderInProcess(el,plan){
 ipState();const rec=calibRec(),src=calibProgram(),geo=plan.cavities,total=geo.length;
 const sel=[...IP.sel].filter(id=>geo.some(c=>c.id===id)).sort((a,b)=>a-b);
 const passes=plan.strategies||[];
 let h=`<header class="calib-head"><p class="calib-ctx">${esc(src.name)} · ${esc(plan.tool_text)} · ${passes.length} passe(s): ${esc(passes.join(' · '))}</p></header>`;
 if(calibMsg)h+=`<div class="resume-card bad" role="alert">${esc(calibMsg)}</div>`;
 // 1. Seleção
 h+=`<section class="card ip-step"><h3>1. Cavidades</h3><div class="cav-grid small">${geo.map(c=>{const st=ipStatus(rec,c.id);return `<button class="cav-chip ip-${st}" data-ip-cav="${c.id}" aria-pressed="${sel.includes(c.id)}" title="${esc(IP_LABEL[st]||'')}"><b>${c.id}</b>${st!=='nova'?`<small>${esc(st==='aprovada'?'aprovada':st==='usinada'?'usinada':st==='exportada'?'exportada':'gerada')}</small>`:''}</button>`}).join('')}</div>`;
 const att=sel.length?ipAttempt(rec,sel):1;
 h+=`<p class="v ip-sum">${sel.length?`<b>Cavidade(s) ${esc(rangeText(sel))}</b> · todos os ${passes.length} passes${att>1?' · repasse (tentativa '+att+')':''}`:'Clique nas cavidades do modelo ou nos números.'}</p>`;
 h+=`<p class="resume-actions"><button class="btn btn-primary" id="sim-ipGen" ${!sel.length?'disabled':''}>${att>1?'Gerar repasse':'Gerar programa de teste'}</button>${sel.length?'<button class="btn" id="sim-ipClear">Limpar seleção</button>':''}</p></section>`;
 // 2–5. Conferência do programa aberto (ou do último pedido bloqueado)
 const shown=cur.kind==='calib'?cur.calib:calibLast&&calibLast.candidate===false?{purpose:calibLast.purpose,ids:[],total,exportable:false,checks:[],blocked:calibLast.blocked}:null;
 h+=calibChecksHtml(shown);
 if(cur.kind==='calib'&&cur.calib&&cur.calib.exportable)h+=`<p class="src ip-next">Simule com ▶ e baixe com <b>Exportar TAP</b>. Exportar não marca a cavidade como usinada.</p>`;
 // 6–8. Usinagem, medição e aprovação (só cavidades com programa exportado)
 const rows=geo.filter(c=>ipLastExport(rec,c.id)||ipCav(rec,c.id).machined);
 if(rows.length){
  h+=`<section class="card ip-step"><h3>2. Usinagem e medição</h3>`;
  for(const c of rows){
   const st=ipStatus(rec,c.id),cv=ipCav(rec,c.id),e=ipLastExport(rec,c.id),att=e?e.attempt||1:cv.machined?cv.machined.attempt:1;
   const rounds=(cv.rounds||[]).filter(r=>cv.machined&&r.attempt===cv.machined.attempt);
   h+=`<div class="ip-row" data-ip-row="${c.id}"><p class="v"><b>Cavidade ${c.id}</b> · <span class="ip-badge ip-${st}">${esc(IP_LABEL[st])}</span> · tentativa ${att}</p>`;
   if(st==='exportada')h+=`<p class="resume-actions"><button class="btn btn-primary" data-ip-machined="${c.id}">Usinada na máquina</button></p><p class="src">Marque só depois de usinar na máquina o TAP ${esc(e.fileName)}.</p>`;
   if(st==='usinada'||st==='aprovada'){
    if(rounds.length)h+=`<ul class="ip-rounds">${rounds.map(r=>`<li>${esc(new Date(r.at).toLocaleString('pt-BR'))} · ${r.measures.map(m=>esc(m.label)+': '+esc(fmtN(m.value,3))+' mm').join(' · ')}${r.correction?' · correção: '+esc(r.correction):''}${r.note?' · '+esc(r.note):''}</li>`).join('')}</ul>`;
    if(st==='usinada'){
     h+=`<div class="ip-form" data-ip-form="${c.id}"><label>Cota<input type="text" data-f="label" maxlength="40" placeholder="ex.: 105,7"></label><label>Medida (mm)<input type="number" step="0.001" inputmode="decimal" data-f="value"></label>
      <label class="ip-wide">Correção feita pelo operador<input type="text" data-f="correction" maxlength="80" placeholder="ex.: D8 desgaste −0,02"></label><label class="ip-wide">Observação<input type="text" data-f="note" maxlength="120"></label>
      <p class="resume-actions"><button class="btn" data-ip-measure="${c.id}">Registrar medição</button><button class="btn btn-primary" data-ip-approve="${c.id}" ${rounds.length?'':'disabled'}>Aprovar cavidade</button><button class="btn" data-ip-repass="${c.id}">Repassar</button></p>
      ${rounds.length?'':'<p class="src">Aprovar exige ao menos uma medição desta usinagem.</p>'}</div>`;
    }else h+=`<p class="src">Aprovada em ${esc(new Date(cv.approved.at).toLocaleString('pt-BR'))}. <button class="btn btn-link" data-ip-repass="${c.id}">Repassar</button></p>`;
   }
   h+=`</div>`;
  }
  h+=`</section>`;
 }
 // 9. Restantes: cavidades nunca usinadas; só depois de aprovar e sem usinada pendente.
 const rest=ipRemaining(rec,plan),approved=geo.filter(c=>ipStatus(rec,c.id)==='aprovada').length,pending=geo.filter(c=>ipStatus(rec,c.id)==='usinada').map(c=>c.id);
 const why=!approved?'Aprove ao menos uma cavidade antes.':pending.length?'Cavidade '+rangeText(pending)+' usinada e não aprovada: aprove ou repasse antes.':!rest.length?'Todas as cavidades já foram usinadas.':'';
 h+=`<section class="card ip-step"><h3>3. Cavidades restantes</h3><p class="v">${rest.length} de ${total} sem usinagem registrada${rest.length&&rest.length<=40?': '+esc(rangeText(rest)):''}.</p><p class="resume-actions"><button class="btn${why?'':' btn-primary'}" id="sim-ipRest" ${why?'disabled':''}>Gerar programa das restantes</button></p>${why?`<p class="src">${esc(why)}</p>`:''}</section>`;
 if((rec.programs||[]).length)h+=`<details class="resume-table"><summary>Programas gerados (${rec.programs.length})</summary>${rec.programs.slice().reverse().map(p=>`<p class="src">${new Date(p.at).toLocaleString('pt-BR')} · ${esc(p.fileName)} · ${p.exportable?'conferido':'bloqueado'}${p.exported?' · exportado':''}</p>`).join('')}</details>`;
 h+=`<p class="src">Simular não marca cavidade como usinada nem aprovada. Correções são só registro: nada é aplicado na máquina. Registros ficam neste navegador.</p>`;
 setHtml(el,h);calibMsg='';
 el.querySelectorAll('[data-ip-cav]').forEach(b=>b.onclick=()=>ipToggle(+b.dataset.ipCav));
 const on=(id,f)=>{const n=$(id);if(n)n.onclick=f};
 on('ipGen',()=>calibRequest('selecao',sel));
 on('ipClear',()=>{IP.sel.clear();generationEpoch++;busy(null);renderCalib();buildCavityMarks()});
 on('ipRest',()=>calibRequest('restantes',rest));
 el.querySelectorAll('[data-ip-machined]').forEach(b=>b.onclick=()=>{const id=+b.dataset.ipMachined;const e=ipLastExport(calibRec(),id);if(!e)return;IP.sel.delete(id);ipUpdate(id,c=>{c.machined={at:new Date().toISOString(),attempt:e.attempt||1,fileName:e.fileName};delete c.approved})});
 el.querySelectorAll('[data-ip-measure]').forEach(b=>b.onclick=()=>{const id=+b.dataset.ipMeasure;const f=el.querySelector(`[data-ip-form="${id}"]`);const v=k=>f.querySelector(`[data-f=${k}]`).value.trim();
  const value=Number(v('value').replace(',','.'));if(!v('label')||!Number.isFinite(value)){calibMessage('Informe a cota e a medida da cavidade '+id+'.');return}
  ipUpdate(id,c=>{c.rounds=(c.rounds||[]).concat([{at:new Date().toISOString(),attempt:c.machined.attempt,measures:[{label:v('label'),value}],correction:v('correction')||null,note:v('note')||null,machine:targetId()||null}])})});
 el.querySelectorAll('[data-ip-approve]').forEach(b=>b.onclick=()=>{const id=+b.dataset.ipApprove;ipUpdate(id,c=>{if(c.machined&&(c.rounds||[]).some(r=>r.attempt===c.machined.attempt))c.approved={at:new Date().toISOString(),attempt:c.machined.attempt}})});
 el.querySelectorAll('[data-ip-repass]').forEach(b=>b.onclick=()=>{const id=+b.dataset.ipRepass;IP.sel=new Set([id]);generationEpoch++;busy(null);renderCalib();buildCavityMarks();calibRequest('selecao',[id])});
}
