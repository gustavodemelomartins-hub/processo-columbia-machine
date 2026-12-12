/* Processos · vista do operador: sequência, ferramenta, tempo, montagem, como fazer, desenho, simulador e inspeção.
 * Mesmo escopo de engenharia_ui.js. Registros de medição ficam no processo local (só neste navegador).
 * Ponto sem confirmação da engenharia: o valor é registrado, mas não há aceite nem rejeição automáticos.
 */
function peRenderOperator(){
 const p=pe.proc;const pend=pePending(p);const rel=peReleased(p);const progs=p.programs;
 let h=rel?`<div class="pe-banner" data-s="ok">Liberado para execução por ${peEsc(p.release.by)} em ${new Date(p.release.at).toLocaleDateString('pt-BR')}.</div>`
  :`<div class="pe-banner">Prévia · processo em preparação${pend.length?': '+pend.length+' pendência'+(pend.length>1?'s':'')+' da engenharia':''}. Simulação disponível; não liberado para execução real.</div>`;
 if(!progs.length){peEl('peBody').innerHTML=h+'<p class="pe-drop">Nenhum programa importado.</p>';return}
 pe.opSel=Math.min(pe.opSel,progs.length-1);
 const miss=new Set(ProcessDomain.missingPrograms(progs.map(x=>x.info)));
 h+=`<div class="pe-sum"><b>${peEsc(p.part.name||'')}</b>${p.part.drawingNumber?' · desenho '+peEsc(p.part.drawingNumber):''}${p.part.material?' · '+peEsc(p.part.material):''} · ${progs.length} programas · ${ProcessDomain.duration(ProcessDomain.totalSeconds(progs))} estimado (CAM)${miss.size?' · <span class="pe-warn">'+[...miss].map(ProcessDomain.progLabel).join(', ')+' não recebido</span>':''}</div><div class="pe-op">`;
 h+=`<nav class="pe-seq" aria-label="Sequência de operações"><ol>`;let lastFix=null;
 progs.forEach((x,i)=>{
  if(x.setup.fixation!==lastFix){lastFix=x.setup.fixation;h+=`<li class="pe-seq-fix">${peEsc(x.setup.fixation||'Montagem a configurar')}</li>`}
  h+=`<li><button type="button" data-pe-op="${i}" aria-current="${i===pe.opSel?'step':'false'}"><span class="pe-seq-n">${i+1}</span><span><b>${peEsc(x.name.replace(/\.[^.]+$/,''))}</b> · ${peEsc(x.info.type.primary)}<small>${peEsc(peTools(x.info))} · ${ProcessDomain.duration(x.info.header.estimatedSeconds)}</small></span></button></li>`;
  const nx=progs[i+1];if(nx)for(const k of miss)if(k>x.info.number&&k<nx.info.number)h+=`<li class="pe-seq-miss">${ProcessDomain.progLabel(k)} não recebido</li>`;
 });
 h+=`</ol></nav><section class="pe-step" aria-live="polite">${peOperatorStep(p,progs[pe.opSel],pe.opSel)}</section></div>`;
 peEl('peBody').innerHTML=h;
 peEl('peBody').querySelectorAll('[data-pe-op]').forEach(b=>b.onclick=()=>{pe.opSel=+b.dataset.peOp;pe.showDrawing=false;peRender()});
 const x=progs[pe.opSel];
 const ps=peEl('peOpStops');if(ps)ps.onclick=()=>peSimulate(p,x,'stops');
 const sim=peEl('peOpSim');if(sim)sim.onclick=()=>peSimulate(p,x,'sim');
 const dr=peEl('peOpDraw');if(dr)dr.onclick=()=>{pe.showDrawing=!pe.showDrawing;peRender()};
 const pv=peEl('peOpPrev'),nx=peEl('peOpNext');if(pv)pv.onclick=()=>{pe.opSel--;pe.showDrawing=false;peRender()};if(nx)nx.onclick=()=>{pe.opSel++;pe.showDrawing=false;peRender()};
 peEl('peBody').querySelectorAll('[data-pe-rec]').forEach(el=>el.onchange=async()=>{const v=el.type==='radio'?el.value:el.value.trim();
  if(v==='')delete p.records[el.dataset.peRec];else p.records[el.dataset.peRec]={value:v,at:new Date().toISOString()};await peSave();peRender()});
}
function peResult(i,rec){
 if(!rec)return '';if(!i.confirmed)return '<span class="pe-badge" data-s="warn">Registrado · sem aceite: medida pendente de confirmação da engenharia</span>';
 const r=QualityDomain.classify({type:i.type,nominal_mm:i.nominal,tolerance_plus_minus_mm:i.tol},rec.value);
 return `<span class="pe-badge" data-s="${r==='conforme'?'ok':r==='nao_conforme'?'bad':'warn'}">${peEsc(QualityDomain.RESULT_LABEL&&QualityDomain.RESULT_LABEL[r]||r)}</span>${r==='nao_conforme'?' <small>Encaminhar para avaliação; não seguir sozinho.</small>':''}`;
}
function peOperatorStep(p,x,i){
 const s=x.setup;const open=ProcessDomain.CHECKS.filter(([k])=>!s.checks[k]).map(([,l])=>l.toLowerCase());
 let h=`<header class="pe-step-head"><h3>${peEsc(x.name.replace(/\.[^.]+$/,''))} · ${peEsc(x.info.type.primary)}</h3><span class="pe-time">${ProcessDomain.duration(x.info.header.estimatedSeconds)} <small>estimativa do CAM</small></span></header>`;
 h+=`<div class="pe-chips">${x.info.tools.map(t=>`<span class="pe-chip"><b>T${t.t}</b> ${peEsc(t.name||'')}${Number.isFinite(t.diameter)?' · Ø'+peFmt(t.diameter):''} · S${t.rpm.map(peInt).join('/')||'—'} · F${t.feeds.map(peInt).join('/')||t.feedsPerRev.map(v=>peFmt(v)+' mm/rot').join('/')||'—'}</span>`).join('')}</div>`;
 h+=`<div class="pe-box"><h4>Montagem</h4><p>${peEsc(s.fixation||'Montagem a configurar pela engenharia')}<br><small>Origem: ${peEsc(s.zero)}</small></p>${open.length?`<p class="pe-warn"><small>A conferir pela engenharia: ${peEsc(open.join(', '))}</small></p>`:''}</div>`;
 h+=`<div class="pe-box"><h4>Como fazer</h4><ol>${s.instructions.map(t=>`<li>${peEsc(t)}</li>`).join('')}</ol></div>`;
 const pl=QualityStore.get('plans',pePlanKey(p,x.name));const stops=pl&&pl.stops||[];
 if(stops.length)h+=`<div class="pe-box"><h4>Parada programada</h4><p>${stops.length} parada${stops.length>1?'s':''} para trocar ou girar insertos depois das cavidades ${peEsc(stops.map(z=>z.after).join(', '))} · ${peEsc((peMachine(p.machineId)||{}).name||'')}<br><small>Programa de teste gerado no simulador: rodar em bloco a bloco e com rápido reduzido até a validação física.</small></p><p class="pe-actions"><button class="ds-btn" id="peOpStops">Ver parada no simulador</button></p></div>`;
 const pts=p.inspections.filter(z=>z.program===x.name);
 if(pts.length)h+=`<div class="pe-box"><h4>Inspeção depois do ${peEsc(x.name.replace(/\.[^.]+$/,''))}</h4><ul class="pe-insp">${pts.map(z=>{const rec=p.records[z.id];
  const input=z.type==='atributo'?`<label><input type="radio" name="pe-r-${z.id}" value="ok" data-pe-rec="${z.id}" ${rec&&rec.value==='ok'?'checked':''}> OK</label> <label><input type="radio" name="pe-r-${z.id}" value="nok" data-pe-rec="${z.id}" ${rec&&rec.value==='nok'?'checked':''}> Não OK</label>`
   :`<input class="pe-measure" inputmode="decimal" data-pe-rec="${z.id}" value="${peEsc(rec?rec.value:'')}" aria-label="Medida de ${peEsc(z.label)}" placeholder="mm">`;
  return `<li><div><b>${peEsc(z.label)}</b>${z.type==='atributo'?'':` · ${z.nominal!==null?peFmt(z.nominal):'—'}${z.tol!==null?' ± '+peFmt(z.tol):''} mm`}${z.confirmed?'':' <small class="pe-warn">pendente de confirmação da engenharia</small>'}</div><div>${input} ${peResult(z,rec)}</div></li>`}).join('')}</ul><p class="pe-note">Registros só neste navegador; não são evidência de auditoria.</p></div>`;
 h+=`<p class="pe-actions"><button class="ds-btn" data-variant="primary" id="peOpSim">Simular ${peEsc(x.name.replace(/\.[^.]+$/,''))}</button>${p.drawing?`<button class="ds-btn" id="peOpDraw" aria-pressed="${pe.showDrawing}">${pe.showDrawing?'Fechar desenho':'Ver desenho'}</button>`:''}</p>`;
 if(pe.showDrawing&&p.drawing)h+=peDrawingFrame(p);
 h+=`<p class="pe-actions pe-foot">${i>0?'<button class="ds-btn" id="peOpPrev">Anterior</button>':''}${i<p.programs.length-1?'<button class="ds-btn" id="peOpNext">Próxima etapa</button>':''}</p>`;
 return h;
}
