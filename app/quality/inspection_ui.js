/* Processo · inspeção dimensional por etapa (demonstração ISO 9001) e registros de calibração no histórico.
 * Plano: data/process.json → inspection_plans (engenharia/qualidade define). Registros: QualityStore (só neste navegador).
 * Fluxo da etapa com plano: Iniciar → Concluir → Registrar inspeção → (Não conforme: avaliação) → Liberar → Ir para próxima etapa.
 * Etapas sem plano seguem como antes. Conclusão da simulação nunca conta aqui.
 */
const QD=QualityDomain;
function qPlan(id){const p=OPERATOR_CONFIG.inspection_plans;return p&&p[String(id)]?p[String(id)]:null}
function qRec(id){return QualityStore.get('inspections',id)||{}}
function qState(id){return QD.stepState(jRecordTimes(id),qPlan(id),qRec(id))}
// Ação principal depois de concluir uma etapa com plano de inspeção (substitui "Ir para próxima etapa" até liberar).
function jQualityAction(id){
 const plan=qPlan(id);if(!plan)return null;const st=qState(id);
 if(st==='liberada')return null;
 if(st==='aguardando_liberacao')return ['release','Liberar etapa'];
 if(st==='nao_conforme')return ['inspect','Nova medição'];
 return ['inspect','Registrar inspeção'];
}
function jQualityStatus(id){const plan=qPlan(id);if(!plan)return null;const st=qState(id);return st==='aguardando_usinagem'||st==='em_execucao'?null:{state:st,label:QD.STATE_LABEL[st]}}
const Q_INSTR=['Paquímetro','Micrômetro interno','Súbito / relógio comparador','Calibrador / padrão','Braço de medição','Visual','Outro'];
let qMsg='';
function renderStageInspection(host){
 let box=host.querySelector('.sp-inspection');if(!box){box=document.createElement('section');box.className='sp-inspection';box.setAttribute('aria-label','Inspeção dimensional da etapa');host.append(box)}
 const id=state.phase,plan=qPlan(id),t=jRecordTimes(id);box.hidden=!plan;if(!plan){jSetHTML(box,'');return}
 const rec=qRec(id),st=qState(id),last=QD.lastRound(rec),ev=last?QD.evaluate(plan,last.values):null;
 const prog=plan.program,step=OPERATOR_CONFIG.steps.find(s=>s.phase===id);
 const calib=OPERATOR_CONFIG.calibration_plans&&OPERATOR_CONFIG.calibration_plans[prog];
 const cal=calib?QualityStore.get('calibrations',prog+'|T'+calib.tool_id):null;
 const states=['aguardando_usinagem','em_execucao','aguardando_inspecao','aguardando_liberacao','liberada'];
 let h='<header class="qi-head"><div><span class="qi-tag">Demonstração ISO 9001</span><h3>Inspeção dimensional · '+esc(plan.title)+'</h3><p>Prevista com '+esc(plan.after)+', antes de liberar a próxima etapa. Plano definido pela engenharia/qualidade.</p></div>'+
  '<ol class="qi-states">'+states.map(s=>'<li data-on="'+(s===st||(st==='nao_conforme'&&s==='aguardando_liberacao')?'1':'')+'"'+(st==='nao_conforme'&&s==='aguardando_liberacao'?' data-bad="1"':'')+'>'+esc(st==='nao_conforme'&&s==='aguardando_liberacao'?QD.STATE_LABEL.nao_conforme:QD.STATE_LABEL[s])+'</li>').join('')+'</ol></header>';
 if(calib)h+='<p class="qi-cal">Calibração da cavidade piloto (proposta): '+(cal&&cal.validated?'piloto '+esc(String(cal.pilot))+' validada por '+esc(cal.validated.by):cal&&Number.isInteger(cal.pilot)?'em andamento · piloto '+cal.pilot:'não registrada')+' · <button type="button" class="ds-link" id="qiCalib">Abrir In-Process</button></p>';
 box.dataset.summary=String(!t.completed);
 // Antes de concluir: só o resumo da inspeção prevista; os campos aparecem ao concluir a etapa.
 if(!t.completed){const cotas=plan.items.map(it=>{const L=QD.limits(it);return esc(it.label.split('·').pop().trim())+(L.lower!==null?' <span>('+jMm(L.lower,false)+' a '+jMm(L.upper,false)+')</span>':'')}).join(' · ');
  jSetHTML(box,'<p class="qi-summary"><b>Inspeção prevista ao concluir</b><span>'+plan.items.length+' cota(s): '+cotas+'</span>'+(calib?'<span>In-Process: '+(cal&&cal.validated?'piloto '+esc(String(cal.pilot))+' validada':cal&&Number.isInteger(cal.pilot)?'piloto '+cal.pilot+' em andamento':'calibração da cavidade piloto disponível')+' · <button type="button" class="ds-link" id="qiCalib">Abrir In-Process</button></span>':'')+'</p>');qBind(box,id,plan);return}
 if(st==='liberada'){h+='<p class="qi-ok">Liberada por <b>'+esc(rec.released.by)+'</b> às '+esc(J.formatClock(rec.released.at)||'—')+(rec.released.note?' · '+esc(rec.released.note):'')+'.</p>'+qTable(plan,ev,true);jSetHTML(box,h);qBind(box,id,plan);return}
 const ctx=[['OS',OPERATOR_CONFIG.part.order_display],['Peça',OPERATOR_CONFIG.part.name],['Operação',jOrdinal(jStageIndex(id).op.id)+' · '+phases[id].title],['Programa e revisão',prog+' · rev. '+(step&&step.program_revision?esc(step.program_revision):'não informada')]];
 h+='<dl class="qi-ctx">'+ctx.map(([k,v])=>'<div><dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd></div>').join('')+'<div><dt>Identificação da peça</dt><dd><input id="qiPart" value="'+esc(rec.partId||'')+'" placeholder="nº / marcação"></dd></div></dl>';
 h+=qTable(plan,ev,false,st==='nao_conforme'?null:last);
 h+='<div class="qi-fields"><label>Instrumento<select id="qiInstr">'+Q_INSTR.map(x=>'<option'+(last&&last.instrument===x?' selected':'')+'>'+x+'</option>').join('')+'</select></label><label>Identificação do instrumento<input id="qiInstrId" placeholder="quando aplicável" value="'+esc(last?.instrumentId||'')+'"></label><label>Responsável pela medição<input id="qiBy" placeholder="nome" value="'+esc(last?.by||'')+'"></label><label class="wide">Observação<input id="qiNote" value=""></label></div>';
 h+='<p class="qi-actions"><button type="button" class="ds-btn" id="qiSave">Salvar medição</button><span class="qi-time">Data e horário registrados automaticamente.</span></p>';
 if(ev){const label={conforme:'Conforme',nao_conforme:'Não conforme',avaliacao:'Cota sem limite cadastrado',incompleto:'Medição incompleta'}[ev.overall];
  h+='<div class="qi-result" data-r="'+ev.overall+'"><b>Última medição: '+label+'</b> · '+esc(new Date(last.at).toLocaleString('pt-BR'))+' · '+esc(last.by||'responsável não informado')+'</div>';
  if(ev.overall==='nao_conforme')h+='<div class="qi-nc"><b>Não conformidade registrada e encaminhada para avaliação.</b> A etapa não é liberada automaticamente. Registre a disposição definida pela qualidade e, se houver retrabalho, uma nova medição.<label>Disposição / avaliação<input id="qiNcNote" value="'+esc(rec.ncNote||'')+'"></label><button type="button" class="ds-btn" id="qiNcSave">Registrar avaliação</button></div>';
  else if(ev.overall!=='incompleto')h+='<div class="qi-release"><label>Responsável pela liberação<input id="qiRelBy" placeholder="nome"></label><button type="button" class="ds-btn" data-variant="primary" id="qiRelease">Liberar etapa</button>'+(ev.overall==='avaliacao'?'<small>Há cota sem limite cadastrado: a liberação registra a avaliação do responsável.</small>':'')+'</div>';
 }
 if(qMsg)h+='<p class="qi-msg" role="alert">'+esc(qMsg)+'</p>';
 h+='<p class="qi-note">Registro de demonstração neste navegador: não é evidência de auditoria. Persistência, responsáveis e controle de acesso ficam para a fase seguinte.</p>';
 jSetHTML(box,h);qMsg='';qBind(box,id,plan);
}
function qTable(plan,ev,readonly,prefill){
 return '<table class="ds-table qi-table"><thead><tr><th scope="col">Cota</th><th scope="col">Nominal</th><th scope="col">Limite inferior</th><th scope="col">Limite superior</th><th scope="col">Medida encontrada</th><th scope="col">Resultado</th></tr></thead><tbody>'+
  plan.items.map(it=>{const L=QD.limits(it),r=ev?ev.items.find(x=>x.id===it.id):null,v=prefill?prefill.values[it.id]:'';const f=n=>n===null?'—':jMm(n,false);
   const input=readonly?esc(ev&&ev.items?String((QD.lastRound(qRec(state.phase))||{values:{}}).values[it.id]??'—'):'—'):it.type==='atributo'?'<select data-qi="'+it.id+'"><option value="">—</option><option value="ok"'+(v==='ok'?' selected':'')+'>OK</option><option value="nok"'+(v==='nok'?' selected':'')+'>Não OK</option></select>':'<input type="number" step="0.001" inputmode="decimal" data-qi="'+it.id+'" value="'+esc(v??'')+'" placeholder="mm">';
   return '<tr><td>'+esc(it.label)+(it.required===false?' <small>(opcional)</small>':'')+(it.drawing?' <button type="button" class="ds-link" data-qi-drawing="'+it.drawing.page+'">desenho p.'+it.drawing.page+' · det. '+esc(it.drawing.detail)+'</button>':'')+'<br><small>'+esc(it.source)+'</small></td><td data-l="Nominal">'+(it.type==='atributo'?'—':f(L.nominal))+'</td><td data-l="Limite inferior">'+(it.type==='atributo'?'OK':f(L.lower))+'</td><td data-l="Limite superior">'+(it.type==='atributo'?'—':f(L.upper))+'</td><td data-l="Medida">'+input+'</td><td data-l="Resultado">'+(r?'<span class="qi-res" data-r="'+r.result+'">'+QD.RESULT_LABEL[r.result]+'</span>':'—')+'</td></tr>'}).join('')+'</tbody></table>';
}
function qBind(box,id,plan){
 const on=(k,f)=>{const n=box.querySelector('#'+k);if(n)n.onclick=f};
 on('qiCalib',()=>{if(window.CNCSim){CNCSim.openInProcess(plan.program,'calib')}});
 on('qiSave',()=>{const values={};box.querySelectorAll('[data-qi]').forEach(i=>{if(i.value!=='')values[i.dataset.qi]=i.tagName==='SELECT'?i.value:QD.num(i.value)});
  if(!Object.keys(values).length){qMsg='Informe ao menos uma medida.';renderStageInspection($('stagePanel'));return}
  const round={at:new Date().toISOString(),values,instrument:$('qiInstr').value,instrumentId:$('qiInstrId').value.trim(),by:$('qiBy').value.trim(),note:$('qiNote').value.trim()};
  QualityStore.update('inspections',id,r=>{r.partId=$('qiPart').value.trim();r.program=plan.program;r.rounds=(r.rounds||[]).concat([round]);const e=QD.evaluate(plan,values);if(e.overall==='nao_conforme')r.nc=(r.nc||[]).concat([{at:round.at,by:round.by}]);return r});
  journeyRender()});
 on('qiNcSave',()=>{QualityStore.update('inspections',id,r=>{r.ncNote=$('qiNcNote').value.trim();r.ncNoteAt=new Date().toISOString();return r});journeyRender()});
 on('qiRelease',()=>{const by=$('qiRelBy').value.trim();const ok=QD.canRelease(plan,qRec(id),by);if(!ok.ok){qMsg=ok.why;renderStageInspection($('stagePanel'));return}
  QualityStore.update('inspections',id,r=>{r.released={by,at:new Date().toISOString(),note:ok.why};return r});journeyRender()});
 box.querySelectorAll('[data-qi-drawing]').forEach(b=>b.onclick=()=>{const open=$('openDrawing')||document.querySelector('[data-inprocess-drawing]');if(open)open.click()});
}
// Histórico da peça e da OS: inspeções e calibrações (demonstração).
function qualityHistory(){
 const ins=QualityStore.load().inspections,cal=QualityStore.load().calibrations;
 return {schema:'columbia-quality-demo/1',aviso:'Registros de demonstração; não são evidência de auditoria.',inspecoes:Object.entries(ins).map(([phase,r])=>({etapa:Number(phase),programa:r.program||null,peca:r.partId||null,medicoes:r.rounds||[],naoConformidades:r.nc||[],avaliacao:r.ncNote||null,liberacao:r.released||null})),
  calibracoes:Object.entries(cal).map(([k,r])=>({programaFerramenta:k,piloto:r.pilot??null,medicoes:r.rounds||[],compensacaoAtualMm:r.compensation??null,correcaoDesgasteMm:r.wear??null,autorizadoPor:r.wearBy||null,validacao:r.validated||null,liberacaoDasDemais:r.released||null,reconhecimentoAnterior:r.archivedCalibrations||[]}))};
}
function renderQualityHistory(){
 const host=$('passportBody');if(!host)return;let box=host.querySelector('.qi-history');if(!box){box=document.createElement('div');box.className='qi-history';host.append(box)}
 const h=qualityHistory();
 const rows=[...h.inspecoes.map(i=>'<tr><td>Inspeção · etapa '+esc(stageLabels[i.etapa]||i.etapa)+'</td><td>'+esc(i.programa||'—')+'</td><td>'+i.medicoes.length+' medição(ões)'+(i.naoConformidades.length?' · '+i.naoConformidades.length+' não conforme':'')+'</td><td>'+(i.liberacao?'Liberada por '+esc(i.liberacao.by):i.naoConformidades.length?'Em avaliação':'Aguardando')+'</td></tr>'),
  ...h.calibracoes.map(c=>'<tr><td>Calibração piloto · '+esc(c.programaFerramenta)+'</td><td>cavidade '+esc(String(c.piloto??'—'))+'</td><td>'+c.medicoes.length+' conferência(s)'+(c.correcaoDesgasteMm!==null?' · correção '+jMm(c.correcaoDesgasteMm):'')+'</td><td>'+(c.validacao?'Validada por '+esc(c.validacao.by):'Em andamento')+'</td></tr>')];
 jSetHTML(box,rows.length?'<h4>Qualidade (demonstração)</h4><table class="ds-table passport-stages"><thead><tr><th scope="col">Registro</th><th scope="col">Referência</th><th scope="col">Medições</th><th scope="col">Situação</th></tr></thead><tbody>'+rows.join('')+'</tbody></table>':'');
}
QualityStore.onChange(()=>{if(!journeyRendering)renderQualityHistory()});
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
 const goPhase=id=>{location.hash='#processo';ciShow(false);columbiaJourney.openOperationView();selectPhase(id);journeyRender();setTimeout(()=>document.querySelector('.sp-inspection')?.scrollIntoView({block:'start'}),50)};
 $('ciOpenInspection').onclick=()=>goPhase(8);
 $('ciOpenCalib').onclick=()=>{ciShow(false);if(window.CNCSim)CNCSim.openFromProcess('O005.TAP').then(()=>CNCSim.selectTab('calib'))};
 $('ciOpenStops').onclick=()=>{ciShow(false);if(window.CNCSim)CNCSim.openFromProcess('O003.TAP').then(()=>CNCSim.selectTab('stops'))};
 const ciRoute=()=>setTimeout(()=>ciShow(location.hash==='#melhorias'),0);
 addEventListener('hashchange',ciRoute);ciRoute();
}
