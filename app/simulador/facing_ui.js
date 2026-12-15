/* Simulador CNC · Faceamento multipasse (aba "Faceamento multipasse") e contexto vindo do Processo.
 * Fragmento do mesmo escopo de simulador_ui.js (build). A lógica está em facing_multipass.js e roda no Worker.
 * O operador define Z inicial, Z final, redução por passe, passe no Z inicial e paradas; nada é preenchido sozinho
 * a partir do empenamento nem do sobremetal: o Processo só aparece como referência com botão "Usar".
 */
// ---------- contexto do Processo (OS, peça, máquina, operação, etapa, programa) ----------
const SIM_CTX_KEY='columbia-sim-contexto-v1';
let simCtx=(()=>{try{return JSON.parse(sessionStorage.getItem(SIM_CTX_KEY)||'null')}catch{return null}})();
function setSimContext(ctx){simCtx=ctx?Object.assign({},ctx):null;try{sessionStorage.setItem(SIM_CTX_KEY,JSON.stringify(simCtx))}catch{}if(cur)simCtxApply()}
function simCtxFor(entry){const root=entry&&(entry.parent||entry);return simCtx&&root&&simCtx.program===root.name&&!root.local?simCtx:null}
function simCtxApply(){
 const c=simCtxFor(cur);if(!c)return;
 $('osLabel').textContent=[c.os,c.machine,c.operation,c.stage].filter(Boolean).join(' · ')+(cur.parent?' · derivado de '+cur.parent.name:'');
}

// ---------- faceamento multipasse ----------
const FC={info:null,epoch:-1,cfg:null,last:null,msg:'',want:false};
const FC_STEPS=[0.2,0.5,1];
function facingRoot(){return cur?(cur.parent||cur):null}
function facingDefaults(){return {zStart:0,zEnd:null,step:0.5,custom:false,firstAtStart:false,stopMode:'0',stopN:4,finish:{on:false,stockMm:0.2,stop:true,feedPct:60,feedCustom:false,rpm:900}}}
function facingCfg(){const r=facingRoot();if(!r)return facingDefaults();const k='facing:'+r.name;if(!FC.cfg||FC.cfg.key!==k){const saved=QualityStore.get('plans',k);const base=facingDefaults();FC.cfg=Object.assign(base,saved&&saved.cfg||{},{key:k});FC.cfg.finish=Object.assign(facingDefaults().finish,saved&&saved.cfg&&saved.cfg.finish||{})}return FC.cfg}
function facingSave(){const c=facingCfg();const {key,...cfg}=c;QualityStore.put('plans',key,{cfg,updatedAt:new Date().toISOString()})}
function facingEvery(c){return c.stopMode==='n'?Math.max(1,Math.round(Number(c.stopN)||0)):Number(c.stopMode)||0}
// Pede a análise ao Worker quando o programa aberto é original (não derivado).
function renderFacing(){
 const tab=$('facingTab');if(!tab)return;
 const root=facingRoot();
 if(!root||!P.res){tab.hidden=true;return}
 if(FC.epoch!==programEpoch&&!cur.parent){FC.epoch=programEpoch;FC.info=null;post({type:'facing-analyze'})}
 const ok=!!(cur.facing||(FC.info&&FC.info.ok&&FC.info.program===root.name));tab.hidden=!ok;
 if(!ok){if(activeTab==='facing'&&FC.info)selectTab('sim');return} // análise pendente: mantém a aba
 renderFacingPanel();
}
function onFacingAnalyze(a){FC.info=Object.assign({},a,{program:cur&&!cur.parent?cur.name:null});renderFacing();if(FC.want&&!$('facingTab').hidden){FC.want=false;selectTab('facing',true)}}
// Aberto pelo Processo (botão da etapa de faceamento): abre o programa dentro do Processo já na aba multipasse.
async function openFacing(name){FC.want=true;await window.CNCSim.openInProcess(name,'sim');if(!$('facingTab').hidden){FC.want=false;selectTab('facing',true)}}
function facingRefs(){
 // Referências do Processo (só para consulta): remoção planejada da face e empenamento registrado no recebimento.
 const out={};const c=simCtxFor(cur);
 try{if(window.columbiaJourney){const s=columbiaJourney.stock();const faces=PROCESS_CONFIG.process_timing.face_milling.stage_ids;
  if(s&&s.valid){out.faceA=s.faceAMm;out.faceB=s.faceBMm;out.face=c&&Number.isInteger(c.phase)?(c.phase===faces[0]?'A':c.phase===faces[1]?'B':null):null}}}catch{}
 try{const w=QualityStore.get('receiving',PROCESS_CONFIG.part.order);const last=w&&Array.isArray(w.checks)?w.checks[w.checks.length-1]:null;if(last)out.warp=last}catch{}
 return out;
}
function facingFinishCfg(c){const f=c.finish||{};return f.on?{on:true,stockMm:f.stockMm,stop:f.stop!==false,feedPct:f.feedPct,rpm:f.rpm}:null}
function facingPassesBefore(line){if(!cur||!cur.facing)return 0;const L=String(new TextDecoder('latin1').decode(cur.bytes)).split(/\r\n|\r|\n/);let k=0;for(let i=0;i<=line&&i<L.length;i++)if(/^\(PASSE \d+ DE \d+/.test(L[i]))k++;return Math.max(0,k)}
function renderFacingPanel(){
 const el=$('facingPanel');if(!el)return;const root=facingRoot(),c=facingCfg(),info=FC.info&&FC.info.ok?FC.info:null;
 if(cur.facing){setHtml(el,facingResultHtml(cur.facing,root));const b=$('facingBack');if(b)b.onclick=()=>{FC.want=true;refreshProgramSelect(root);openProgram(root)};return}
 const fcf=facingFinishCfg(c),f=c.finish;
 const d=CNCFacing.depths({zStart:c.zStart,zEnd:c.zEnd,step:c.step,firstAtStart:c.firstAtStart,finish:fcf});const every=facingEvery(c);const stops=d.ok?CNCFacing.stopsFor(d.list.length,every,!!(fcf&&fcf.stop)):[];
 const mc=typeof stopMachine==='function'?stopMachine():null,mcReady=!!(mc&&mc.status&&(mc.status.ready||mc.status.stopReady)),gate=targetGate();
 const stopWhere=mcReady?'na posição de troca da '+mc.name:'na posição final do próprio programa'+(info&&info.park?' ('+info.park+')':'');
 const refs=facingRefs();const ctx=simCtxFor(cur);const allow=PROCESS_CONFIG.process_timing.allowance_percent;
 const per=info?info.feedTimeMin:null;
 const fmtZ=v=>(v>0?'+':'')+fmtN(v,2);
 let h=`<header class="calib-head"><p class="calib-ctx">${esc(ctx?[ctx.os,ctx.machine,ctx.stage].filter(Boolean).join(' · '):root.name)}</p><p class="calib-ctx">${esc(root.name)} · T${info?info.tool:'—'} · plano de corte do original Z${info?fmtN(info.zPlane,2):'—'}</p></header>`;
 if(FC.msg)h+=`<div class="resume-card bad" role="alert">${esc(FC.msg)}</div>`;
 // Referências do Processo, nunca aplicadas sozinhas.
 const sug=refs.face==='A'?refs.faceA:refs.face==='B'?refs.faceB:null;
 h+=`<section class="card fc-refs"><h3>Referência do Processo</h3>`;
 h+=`<p class="v">${refs.faceA!==undefined?`Face A ${fmtN(refs.faceA,2)} mm · Face B ${fmtN(refs.faceB,2)} mm`:'Sobremetal ainda não calculado no Recebimento'}${sug!==null&&sug!==undefined?` · <button class="btn btn-link" id="sim-fcUseStock">Usar Z final ${fmtZ(-sug)}</button>`:''}</p>`;
 h+=`<p class="v">Empenamento: ${refs.warp?(refs.warp.warpageMm===null?'não informado':fmtN(refs.warp.warpageMm,2)+' mm')+' <small>('+new Date(refs.warp.at).toLocaleString('pt-BR')+')</small>':'não registrado'}</p><p class="src">Só referência: o Z final é decisão do operador.</p></section>`;
 // Configuração
 h+=`<section class="card"><h3>Profundidades</h3><div class="field-grid"><label>Z inicial (mm)<input type="number" step="0.01" id="sim-fcZ0" value="${esc(c.zStart??'')}"></label><label>Z final (mm)<input type="number" step="0.01" id="sim-fcZ1" value="${esc(c.zEnd??'')}" placeholder="ex.: -2.25"></label></div>
  <p class="v fc-label">Redução por passe</p><div class="fc-steps" role="group" aria-label="Redução por passe">${FC_STEPS.map(v=>`<button class="cav-chip${!c.custom&&Math.abs(c.step-v)<1e-9?' pilot':''}" data-fc-step="${v}" aria-pressed="${!c.custom&&Math.abs(c.step-v)<1e-9}">${fmtN(v,2)}</button>`).join('')}<button class="cav-chip${c.custom?' pilot':''}" data-fc-step="custom" aria-pressed="${!!c.custom}">Outro</button>${c.custom?`<input type="number" step="0.01" min="0.01" id="sim-fcStep" value="${esc(c.step??'')}" aria-label="Redução por passe em mm"> mm`:''}</div>
  <label class="calib-exclude"><input type="checkbox" id="sim-fcFirst" ${c.firstAtStart?'checked':''}> Primeiro passe no Z inicial</label>
  <div class="field-grid"><label>Parada para insertos<select id="sim-fcStop">${[['0','Sem parada'],['1','A cada passe'],['2','A cada 2 passes'],['3','A cada 3 passes'],['n','A cada N passes']].map(([v,t])=>`<option value="${v}" ${c.stopMode===v?'selected':''}>${t}</option>`).join('')}</select></label>${c.stopMode==='n'?`<label>N passes<input type="number" min="1" step="1" id="sim-fcStopN" value="${esc(c.stopN)}"></label>`:''}</div>
  <label class="calib-exclude fc-finish-toggle"><input type="checkbox" id="sim-fcFinish" ${f.on?'checked':''}> Último passe de acabamento</label>
  ${f.on?`<div class="fc-finish" id="sim-fcFinishBox"><div class="field-grid"><label>Sobremetal para acabamento (mm)<input type="number" step="0.01" min="0.01" id="sim-fcFinStock" value="${esc(f.stockMm??'')}"></label><label>Rotação de acabamento (rpm)<input type="number" step="10" min="1" id="sim-fcFinRpm" value="${esc(f.rpm??'')}"></label></div>
   <p class="v fc-label">Avanço de acabamento (% do avanço de corte${info&&Number.isFinite(info.cutFeed)?' F'+fmtN(info.cutFeed,0):''})</p><div class="fc-steps" role="group" aria-label="Avanço de acabamento">${[50,60].map(v=>`<button class="cav-chip${!f.feedCustom&&Number(f.feedPct)===v?' pilot':''}" data-fc-feed="${v}" aria-pressed="${!f.feedCustom&&Number(f.feedPct)===v}">${v}%</button>`).join('')}<button class="cav-chip${f.feedCustom?' pilot':''}" data-fc-feed="custom" aria-pressed="${!!f.feedCustom}">Outro</button>${f.feedCustom?`<input type="number" step="1" min="1" max="100" id="sim-fcFinFeed" value="${esc(f.feedPct??'')}" aria-label="Avanço de acabamento em %"> %`:''}</div>
   <label class="calib-exclude"><input type="checkbox" id="sim-fcFinStop" ${f.stop!==false?'checked':''}> Parada para virar insertos antes do acabamento (M0)</label>
   <p class="src">Valores do operador: conferir com a ferramenta, os insertos, o material e a máquina de destino. Só o avanço dos cortes muda; mergulho, aproximação e saída ficam com o original.</p></div>`:''}</section>`;
 // Prévia
 if(!d.ok)h+=`<p class="src" role="status">${esc(d.why)}</p>`;
 else{
  const pct=fcf?Number(fcf.feedPct):100,nR=d.finishIndex>=0?d.list.length-1:d.list.length;
  const tot=per!==null?(per*nR+(d.finishIndex>=0&&pct>0?per*100/pct:0))*(1+allow/100):null;
  const prev=k=>k===0?Math.max(Number(c.zStart)||0,info?info.zPlane:0):d.list[k-1];
  h+=`<section class="card"><h3>${d.list.length} passe(s)${d.finishIndex>=0?' · '+nR+' de desbaste + acabamento':''}${tot!==null?' · ~'+Math.round(tot)+' min':''}</h3><ol class="fc-list">${d.list.map((z,k)=>{const isF=k===d.finishIndex,lastR=k===nR-1;
   return `<li class="${isF?'fc-fin':'fc-rough'}"><b>Z${fmtN(z,2)}</b> <small>${fmtN(prev(k)-z,2)} mm${isF?' · acabamento S'+fmtN(fcf.rpm,0)+(info&&Number.isFinite(info.cutFeed)?' · F'+fmtN(info.cutFeed*pct/100,0):'')+' ('+fmtN(pct,0)+'%)':d.finishIndex>=0?' · desbaste':''}${lastR&&nR>1&&Math.abs(d.last-c.step)>1e-6?' · último desbaste ajustado':''}</small>${stops.includes(k+1)?`<span class="fc-stop">M0 · ${fcf&&fcf.stop&&k+1===d.list.length-1?'virar insertos para o acabamento':'virar ou trocar insertos'}</span>`:''}</li>`}).join('')}</ol>
   <p class="src">Tempo: corte do original (~${per!==null?fmtN(per,1):'—'} min por passe) × passes${d.finishIndex>=0?', acabamento com o avanço reduzido':''} + ${allow}% de margem. Estimativa, não tempo real.</p>
   ${stops.length?`<p class="src">Parada ${esc(stopWhere)}${mcReady?(CNCToolStop.validation(mc.cfg,'faceamentoMultipasse')?' · validada na fábrica ('+esc(CNCToolStop.validation(mc.cfg,'faceamentoMultipasse'))+')':' · faceamento sem validação física nesta máquina'):mc?' (a '+esc(mc.name)+' não tem posição de troca conferida)':''}.</p>`:''}</section>`;
 }
 h+=`<p class="resume-actions"><button class="btn btn-primary" id="sim-fcGen" ${d.ok?'':'disabled'}>Gerar programa multipasse</button></p>`;
 if(gate.issues.some(i=>i.block))h+=`<div class="resume-card warn" role="status"><b>${esc(gate.machine.name)}:</b> prévia e simulação liberadas, exportação bloqueada. ${esc(gate.issues.find(i=>i.block).msg)}</div>`;
 if(info&&info.flaggedText&&info.flaggedText.length)h+=`<p class="src fc-m32">Linha ${info.flaggedText.map(x=>x.line+' · '+esc(x.text)).join(', ')}: código que o simulador não interpreta (não é M padrão do FANUC). É copiado igual em cada passe e não muda as coordenadas geradas; depois dele a simulação é nominal. Confirmar a função na máquina.</p>`;
 h+=`<p class="src">Cada passe repete o corpo do ${esc(root.name)} (aproximação com G43, S, F, M e saída do próprio programa); só a aproximação e o mergulho mudam de Z. O original não é alterado.</p>`;
 setHtml(el,h);FC.msg='';
 const upd=f=>{f(c);facingSave();generationEpoch++;busy(null);renderFacingPanel()};
 const num=v=>{const n=Number(String(v).replace(',','.'));return v===''||!Number.isFinite(n)?null:n};
 const z0=$('fcZ0'),z1=$('fcZ1');z0.onchange=()=>upd(x=>x.zStart=num(z0.value));z1.onchange=()=>upd(x=>x.zEnd=num(z1.value));
 el.querySelectorAll('[data-fc-step]').forEach(b=>b.onclick=()=>upd(x=>{if(b.dataset.fcStep==='custom')x.custom=true;else{x.custom=false;x.step=Number(b.dataset.fcStep)}}));
 const st=$('fcStep');if(st)st.onchange=()=>upd(x=>x.step=num(st.value));
 $('fcFirst').onchange=e=>upd(x=>x.firstAtStart=e.target.checked);
 $('fcStop').onchange=e=>upd(x=>x.stopMode=e.target.value);
 const sn=$('fcStopN');if(sn)sn.onchange=()=>upd(x=>x.stopN=num(sn.value));
 $('fcFinish').onchange=e=>upd(x=>x.finish.on=e.target.checked);
 const fs=$('fcFinStock');if(fs)fs.onchange=()=>upd(x=>x.finish.stockMm=num(fs.value));
 const fr=$('fcFinRpm');if(fr)fr.onchange=()=>upd(x=>x.finish.rpm=num(fr.value));
 const ff=$('fcFinFeed');if(ff)ff.onchange=()=>upd(x=>x.finish.feedPct=num(ff.value));
 const fst=$('fcFinStop');if(fst)fst.onchange=e=>upd(x=>x.finish.stop=e.target.checked);
 el.querySelectorAll('[data-fc-feed]').forEach(b=>b.onclick=()=>upd(x=>{if(b.dataset.fcFeed==='custom')x.finish.feedCustom=true;else{x.finish.feedCustom=false;x.finish.feedPct=Number(b.dataset.fcFeed)}}));
 const us=$('fcUseStock');if(us)us.onclick=()=>upd(x=>x.zEnd=Math.round(-(sug)*1e4)/1e4);
 $('fcGen').onclick=()=>{busy('Gerando e conferindo o faceamento multipasse…');post({type:'facing',cfg:{zStart:c.zStart,zEnd:c.zEnd,step:c.step,firstAtStart:c.firstAtStart,stopEvery:every,finish:fcf},opt:{program:root.name,sha:root.sha,machine:mc?JSON.parse(JSON.stringify(mc)):null,context:ctx?{os:ctx.os,part:ctx.part,machine:ctx.machine}:{os:PROCESS_CONFIG.part.order_display,part:PROCESS_CONFIG.part.name}}})};
}
async function onFacingResult(r){
 const root=facingRoot();FC.last=r;
 if(!r.candidate){FC.msg='Programa não montado: '+(r.blocked[0]||'motivo não informado');renderFacingPanel();return}
 const info={exportable:r.exportable,checks:r.checks,blocked:r.blocked,pending:r.pending,passes:r.passes,stops:r.stops,park:r.park,time:r.time,source:root.name,tool:r.tool,finish:r.finish,stopPosition:r.stopPosition,target:r.target,targetIssues:r.targetIssues};
 if(r.finish){const lp=$('layerPath');if(lp&&!lp.checked){lp.checked=true;lp.dispatchEvent(new Event('change'))}} // desbaste × acabamento visíveis no percurso
 await addProgram(r.fileName,textBytes(r.text),'faceamento multipasse de '+root.name+' · '+r.passes.length+' passes'+(r.finish?' com acabamento':'')+' · máquina de destino '+targetLabel(r)+' · '+(r.exportable?'programa de teste conferido':'exportação bloqueada'),{parent:root,kind:'facing',facing:info,ids:null});
}
function facingResultHtml(f,root){
 const allow=PROCESS_CONFIG.process_timing.allowance_percent;
 let h=`<section class="card calib-check ${f.exportable?'ok':'bad'}"><h3>${f.exportable?'Programa de teste conferido':'Exportação bloqueada'}</h3><p class="v"><b>${f.passes.length} passes</b> · Z${fmtN(f.passes[0].z,2)} até Z${fmtN(f.passes[f.passes.length-1].z,2)}${f.stops.length?' · M0 depois dos passes '+f.stops.join(', '):' · sem parada'} · ~${Math.round(f.time.feedMin*(1+allow/100))} min</p>`;
 if(f.finish)h+=`<p class="v"><span class="fc-swatch fc-swatch-rough"></span>desbaste <span class="fc-swatch fc-swatch-fin"></span>acabamento no 3D (camada Percurso)</p><p class="v">Acabamento Z${fmtN(f.finish.z,2)} · sobremetal ${fmtN(f.finish.stockMm,2)} mm · S${fmtN(f.finish.rpm,0)} · F${fmtN(f.finish.feed,0)} (${fmtN(f.finish.feedPct,0)}% de F${fmtN(f.finish.origFeed,0)})${f.finish.stop?' · M0 antes para virar insertos':''}</p>`;
 if(f.stopPosition)h+=`<p class="src">Parada ${f.stopPosition.kind==='maquina'?'na posição de troca da '+esc(f.stopPosition.machine)+' ('+esc(f.stopPosition.lines.join(' · '))+')':'na posição final do próprio programa ('+esc(f.stopPosition.text||'—')+')'} · máquina de destino ${esc(targetLabel(f))}</p>`;
 h+=`<ul class="calib-checks">${f.checks.map(x=>`<li data-ok="${x.ok}"><b>${x.ok?'✓':'✕'} ${esc(x.label)}</b><small>${esc(x.detail||'')}</small></li>`).join('')}</ul>`;
 if(!f.exportable&&f.blocked.length)h+=`<p class="src" role="alert">${esc(f.blocked[0])}</p>`;
 h+=`</section>${targetIssuesHtml(f)}<details class="resume-table"><summary>Pendências de validação (${f.pending.length})</summary><ul>${f.pending.map(p=>`<li class="src">${esc(p)}</li>`).join('')}</ul></details>`;
 h+=`<p class="resume-actions"><button class="btn" id="sim-facingBack">Voltar ao ${esc(root.name)}</button></p>`;
 return h;
}
window.CNCSim.setContext=setSimContext;window.CNCSim.openFacing=openFacing;Object.defineProperty(window.CNCSim,'context',{get(){return simCtx},configurable:true});
