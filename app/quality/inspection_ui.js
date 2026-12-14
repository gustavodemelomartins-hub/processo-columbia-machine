/* Processo · aba "Inspeção dimensional" da etapa e histórico da peça.
 * Formulários só onde o processo define (data/process.json → process_inspections):
 *  - espessura real antes do T.T. depois do faceamento da segunda face (prevista = objetivo cadastrado no Recebimento);
 *  - forma da cavidade no O005 (cotas e tolerâncias de inspection_plans; cavidade piloto do In-Process como sugestão).
 * Registros em QualityStore → measurements[etapa].rounds (acumulam; nunca sobrescrevem), com OS, peça, operação, programa,
 * data e horário. Nada bloqueia o avanço da etapa. Registros antigos (inspections, calibrations) ficam preservados.
 */
const QD=QualityDomain;
function qPlan(id){const p=OPERATOR_CONFIG.inspection_plans;return p&&p[String(id)]?p[String(id)]:null}
function qRec(id){return QualityStore.get('inspections',id)||{}}
function qForm(id){const f=OPERATOR_CONFIG.process_inspections;return f&&f[String(id)]?f[String(id)]:null}
function qRounds(id){const r=QualityStore.get('measurements',id);return r&&Array.isArray(r.rounds)?r.rounds:[]}
function qDone(id){return qRounds(id).length>0}
function qOpenTab(){tab('quality');$('techSection').scrollIntoView({block:'start',behavior:'smooth'});setTimeout(()=>$('qualityPanel').querySelector('input,select')?.focus({preventScroll:true}),300)}
let qMsg='';
function qBase(id){const s=jStageIndex(id);return {at:new Date().toISOString(),os:OPERATOR_CONFIG.part.order_display,part:OPERATOR_CONFIG.part.name,machine:OPERATOR_CONFIG.machine_id,operation:jOrdinal(s.op.id),phase:id,stage:phases[id]?.title||'',program:qForm(id)?.program||null}}
function qSave(id,round){QualityStore.update('measurements',id,r=>{r.rounds=(r.rounds||[]).concat([round]);return r})}
const qNum=v=>QD.num(v);
const qFmt=(v,d=2)=>v===null||v===undefined||!Number.isFinite(v)?'—':v.toLocaleString('pt-BR',{minimumFractionDigits:d,maximumFractionDigits:3});
function qPilotHint(program){const cp=OPERATOR_CONFIG.calibration_plans?.[program];if(!cp)return null;const r=QualityStore.get('calibrations',program+'|T'+cp.tool_id);return r&&Number.isInteger(r.pilot)?r.pilot:null}
function renderInspectionTab(){
 const box=$('qualityPanel');if(!box||box.hidden)return;
 const id=state.phase,f=qForm(id),rounds=qRounds(id);
 if(!f){jSetHTML(box,'<p class="qi-empty">Sem inspeção dimensional prevista nesta etapa.</p>');return}
 let h='<header class="qi-head"><h3>'+esc(f.title)+'</h3><p>'+esc(OPERATOR_CONFIG.part.order_display)+' · '+esc(OPERATOR_CONFIG.part.name)+' · '+esc(phases[id]?.title||'')+(f.program?' · '+esc(f.program):'')+'</p></header>';
 if(f.kind==='thickness'){
  const nominal=J.target(OPERATOR_CONFIG).valueMm,last=rounds[rounds.length-1];
  h+='<div class="qi-form"><dl class="qi-fixed"><div><dt>Espessura prevista</dt><dd>'+jMm(nominal)+'</dd></div><div><dt>Diferença</dt><dd id="qiDiff">—</dd></div></dl>'+
   '<label class="ds-field"><span class="ds-field-label">Espessura real medida</span><span class="ds-field-control"><input id="qiThick" type="number" inputmode="decimal" step="0.01" min="0" placeholder="Medir"><span class="ds-field-unit">mm</span></span></label>'+
   '<label class="qi-note-field">Observações <input id="qiNote" placeholder="opcional"></label><button type="button" class="ds-btn" data-variant="primary" id="qiSave">Registrar inspeção</button></div>';
  if(last)h+='<p class="qi-last">Último registro: <b>'+qFmt(last.measuredMm)+' mm</b> · diferença '+(last.diffMm>0?'+':'')+qFmt(last.diffMm)+' mm · '+esc(new Date(last.at).toLocaleString('pt-BR'))+'</p>';
 }else if(f.kind==='plan'){
  const plan=qPlan(f.plan);const geo=12;const pilot=qPilotHint(f.program);
  h+='<div class="qi-form qi-form-plan"><label>Cavidade<select id="qiCav"><option value="">—</option>'+Array.from({length:(f.cavities||geo)},(_,i)=>i+1).map(n=>'<option value="'+n+'"'+(n===pilot?' selected':'')+'>'+n+(n===pilot?' · piloto':'')+'</option>').join('')+'</select></label>'+
   plan.items.map(it=>{const L=QD.limits(it);return '<label class="qi-item"><span>'+esc(it.label.split('·').pop().trim())+(L.lower!==null?' <small>'+qFmt(L.lower,3)+' a '+qFmt(L.upper,3)+'</small>':' <small>sem tolerância cadastrada</small>')+'</span>'+(it.type==='atributo'?'<select data-qi="'+it.id+'"><option value="">—</option><option value="ok">OK</option><option value="nok">Não OK</option></select>':'<input type="number" step="0.001" inputmode="decimal" data-qi="'+it.id+'" placeholder="mm">')+'<b class="qi-res" data-qi-res="'+it.id+'"></b></label>'}).join('')+
   '<label class="qi-note-field">Observações <input id="qiNote" placeholder="opcional"></label><button type="button" class="ds-btn" data-variant="primary" id="qiSave">Registrar inspeção</button></div>';
 }
 if(qMsg)h+='<p class="qi-msg" role="alert">'+esc(qMsg)+'</p>';
 if(rounds.length){
  const plan=f.kind==='plan'?qPlan(f.plan):null;
  h+='<details class="qi-hist"'+(rounds.length?' open':'')+'><summary>Histórico ('+rounds.length+')</summary><table class="ds-table"><thead><tr><th scope="col">Data</th>'+(f.kind==='plan'?'<th scope="col">Cavidade</th>':'')+'<th scope="col">Medidas</th><th scope="col">Resultado</th></tr></thead><tbody>'+
   rounds.slice().reverse().map(r=>'<tr><td>'+esc(new Date(r.at).toLocaleString('pt-BR'))+'</td>'+(f.kind==='plan'?'<td>'+esc(String(r.cavity??'—'))+'</td>':'')+'<td>'+(f.kind==='thickness'?qFmt(r.measuredMm)+' mm':plan.items.map(it=>{const v=r.values[it.id];return typeof v==='number'?qFmt(v,3):esc(v??'—')}).join(' · '))+(r.note?'<br><small>'+esc(r.note)+'</small>':'')+'</td><td>'+(f.kind==='thickness'?(r.diffMm>0?'+':'')+qFmt(r.diffMm)+' mm':esc(({conforme:'Conforme',nao_conforme:'Não conforme',avaliacao:'Sem tolerância cadastrada',incompleto:'Incompleta'})[r.result]||r.result))+'</td></tr>').join('')+'</tbody></table></details>';
 }
 h+='<p class="qi-note">Registro neste navegador, vinculado à OS, peça, operação e programa, com data e horário. Não libera nem bloqueia a máquina.</p>';
 jSetHTML(box,h);qMsg='';
 const save=$('qiSave');if(!save)return;
 if(f.kind==='thickness'){
  const inp=$('qiThick'),nominal=J.target(OPERATOR_CONFIG).valueMm;
  const diff=()=>{const v=qNum(inp.value);$('qiDiff').textContent=v===null||!nominal?'—':(v-nominal>0?'+':'')+qFmt(Math.round((v-nominal)*1e4)/1e4)+' mm'};inp.oninput=diff;
  save.onclick=()=>{const v=qNum(inp.value);if(v===null||v<=0){qMsg='Informe a espessura medida.';renderInspectionTab();return}
   qSave(id,Object.assign(qBase(id),{kind:'thickness',nominalMm:nominal,measuredMm:v,diffMm:Math.round((v-nominal)*1e4)/1e4,note:$('qiNote').value.trim()}));renderInspectionTab();journeyRender()};
 }else{
  const plan=qPlan(f.plan);
  const live=()=>box.querySelectorAll('[data-qi]').forEach(i=>{const it=plan.items.find(x=>x.id===i.dataset.qi);const r=QD.classify(it,i.tagName==='SELECT'?i.value:qNum(i.value));const o=box.querySelector('[data-qi-res="'+it.id+'"]');o.dataset.r=r;o.textContent=r==='pendente'?'':QD.RESULT_LABEL[r]});
  box.querySelectorAll('[data-qi]').forEach(i=>i.oninput=i.onchange=live);
  save.onclick=()=>{const cav=Number($('qiCav').value)||null;const values={};box.querySelectorAll('[data-qi]').forEach(i=>{if(i.value!=='')values[i.dataset.qi]=i.tagName==='SELECT'?i.value:qNum(i.value)});
   if(!cav){qMsg='Escolha a cavidade inspecionada.';renderInspectionTab();return}
   if(!Object.keys(values).length){qMsg='Informe ao menos uma medida.';renderInspectionTab();return}
   const e=QD.evaluate(plan,values);const cp=OPERATOR_CONFIG.calibration_plans?.[f.program];
   qSave(id,Object.assign(qBase(id),{kind:'cavity',cavity:cav,pilot:qPilotHint(f.program)===cav,tool:cp?'T'+cp.tool_id:null,values,result:e.overall,items:e.items,note:$('qiNote').value.trim()}));renderInspectionTab();journeyRender()};
 }
}
// Histórico da peça e da OS: recebimento, inspeções do Processo e registros anteriores (demonstração).
function qualityHistory(){
 const ins=QualityStore.load().inspections,cal=QualityStore.load().calibrations,mea=QualityStore.load().measurements,rec=QualityStore.load().receiving;
 return {schema:'columbia-quality-demo/1',aviso:'Registros neste navegador; não são evidência de auditoria.',
  recebimento:Object.entries(rec).map(([os,r])=>({os,conferencias:r.checks||[]})),
  inspecoesProcesso:Object.entries(mea).map(([phase,r])=>({etapa:Number(phase),registros:r.rounds||[]})),
  inspecoes:Object.entries(ins).map(([phase,r])=>({etapa:Number(phase),programa:r.program||null,peca:r.partId||null,medicoes:r.rounds||[],naoConformidades:r.nc||[],avaliacao:r.ncNote||null,liberacao:r.released||null})),
  calibracoes:Object.entries(cal).map(([k,r])=>({programaFerramenta:k,piloto:r.pilot??null,programas:r.programs||[],medicoes:r.rounds||[],compensacaoAtualMm:r.compensation??null,correcaoDesgasteMm:r.wear??null,autorizadoPor:r.wearBy||null,validacao:r.validated||null,liberacaoDasDemais:r.released||null,reconhecimentoAnterior:r.archivedCalibrations||[]}))};
}
function renderQualityHistory(){
 const host=$('passportBody');if(!host)return;let box=host.querySelector('.qi-history');if(!box){box=document.createElement('div');box.className='qi-history';host.append(box)}
 const h=qualityHistory();
 const rows=[...h.recebimento.flatMap(r=>r.conferencias.map(c=>'<tr><td>Recebimento · empenamento</td><td>'+esc(r.os)+'</td><td>'+(c.warpageMm===null?'não informado':jMm(c.warpageMm))+' · sobremetal '+(c.stockMm===null?'—':jMm(c.stockMm))+'</td><td>'+esc(new Date(c.at).toLocaleString('pt-BR'))+'</td></tr>')),
  ...h.inspecoesProcesso.flatMap(i=>i.registros.map(r=>'<tr><td>Inspeção · '+esc(stageLabels[i.etapa]||i.etapa)+'</td><td>'+esc(r.program||'—')+(r.cavity?' · cav. '+r.cavity:'')+'</td><td>'+(r.kind==='thickness'?jMm(r.measuredMm)+' ('+(r.diffMm>0?'+':'')+jMm(r.diffMm)+')':esc(({conforme:'Conforme',nao_conforme:'Não conforme',avaliacao:'Sem tolerância',incompleto:'Incompleta'})[r.result]||r.result))+'</td><td>'+esc(new Date(r.at).toLocaleString('pt-BR'))+'</td></tr>')),
  ...h.inspecoes.map(i=>'<tr><td>Inspeção anterior · etapa '+esc(stageLabels[i.etapa]||i.etapa)+'</td><td>'+esc(i.programa||'—')+'</td><td>'+i.medicoes.length+' medição(ões)'+(i.naoConformidades.length?' · '+i.naoConformidades.length+' não conforme':'')+'</td><td>'+(i.liberacao?'Liberada por '+esc(i.liberacao.by):'—')+'</td></tr>'),
  ...h.calibracoes.map(c=>'<tr><td>In-Process · '+esc(c.programaFerramenta)+'</td><td>piloto '+esc(String(c.piloto??'—'))+'</td><td>'+c.programas.length+' programa(s)'+(c.medicoes.length?' · '+c.medicoes.length+' medição(ões) anteriores':'')+'</td><td>'+(c.validacao?'Validada por '+esc(c.validacao.by):'—')+'</td></tr>')];
 jSetHTML(box,rows.length?'<h4>Qualidade</h4><table class="ds-table passport-stages"><thead><tr><th scope="col">Registro</th><th scope="col">Referência</th><th scope="col">Resultado</th><th scope="col">Data</th></tr></thead><tbody>'+rows.join('')+'</tbody></table>':'');
}
QualityStore.onChange(()=>{if(!journeyRendering){renderQualityHistory();renderInspectionTab()}});
// Vista "Melhoria contínua" (#melhorias): mapa ISO 9001 e proposta de preset. Nenhum número inventado.
function ciPresetCount(){
 const ops=processOperations.filter(o=>o.status!=='pending').map(o=>({o,n:o.phases.reduce((s,i)=>s+toolsToPreset(i).length,0)}));
 return {total:ops.reduce((s,x)=>s+x.n,0),detail:ops.map(x=>jOrdinal(x.o.id)+': '+x.n).join(' · ')};
}
function ciRender(){
 const c=ciPresetCount();$('ciPresetCount').textContent=c.total;$('ciPresetDetail').textContent=c.detail;
 const a=J.toNumber($('ciNow').value),b=J.toNumber($('ciNew').value);
 $('ciResult').textContent=a===null||b===null?'Sem tempos medidos: nenhuma economia é estimada.':'Com os tempos informados: '+((a-b)*c.total).toLocaleString('pt-BR',{maximumFractionDigits:1})+' min por peça ('+c.total+' presets × '+(a-b).toLocaleString('pt-BR',{maximumFractionDigits:1})+' min). Vale só para os tempos medidos.';
}
function ciShow(on){
 const v=$('melhorias');if(!v)return;v.hidden=!on;document.body.classList.toggle('ci-mode',on);
 if(on){document.querySelectorAll('[data-site-view]').forEach(x=>{if(x.dataset.siteView==='melhorias')x.setAttribute('aria-current','page');else x.removeAttribute('aria-current')});ciRender();window.scrollTo(0,0)}
 else{const nav=document.querySelector('[data-site-view="melhorias"]');if(nav)nav.removeAttribute('aria-current')}
}
if($('melhorias')){
 $('ciNow').oninput=ciRender;$('ciNew').oninput=ciRender;
 const goPhase=id=>{location.hash='#processo';ciShow(false);columbiaJourney.openOperationView();selectPhase(id);journeyRender();setTimeout(qOpenTab,50)};
 $('ciOpenInspection').onclick=()=>goPhase(8);
 $('ciOpenCalib').onclick=()=>{ciShow(false);if(window.CNCSim)CNCSim.openFromProcess('O005.TAP').then(()=>CNCSim.selectTab('calib'))};
 $('ciOpenStops').onclick=()=>{ciShow(false);if(window.CNCSim)CNCSim.openFromProcess('O003.TAP').then(()=>CNCSim.selectTab('stops'))};
 const ciRoute=()=>setTimeout(()=>ciShow(location.hash==='#melhorias'),0);
 addEventListener('hashchange',ciRoute);ciRoute();
}
