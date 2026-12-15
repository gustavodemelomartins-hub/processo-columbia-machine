/* Processos · passos Programas, Paradas, Inspeções e Liberação da tela da engenharia (mesmo escopo de engenharia_ui.js). */
const PE_LEVEL={compativel:['ok','Setup da referência'],parcial:['warn','Setup parcial: revisar'],nenhum:['none','Configurar setup']};
function peTools(info){return info.tools.map(t=>'T'+t.t+(Number.isFinite(t.diameter)?' Ø'+peFmt(t.diameter):'')+(t.tipRadius?' R'+peFmt(t.tipRadius):'')).join(' · ')}
const peInt=v=>Number.isFinite(v)?String(v).replace('.',','):'—';
function peSF(info){const t=info.tools;const s=[...new Set(t.flatMap(x=>x.rpm))],f=[...new Set(t.flatMap(x=>x.feeds))],fr=[...new Set(t.flatMap(x=>x.feedsPerRev))];
 return (s.length?'S'+s.map(peInt).join('/'):'S —')+' · '+(f.length?'F'+f.map(peInt).join('/'):fr.length?'F'+fr.map(v=>peFmt(v)).join('/')+' mm/rot':'F —')}
function peStepPrograms(p){
 let h=`<h3>Programas</h3><p class="pe-actions"><button class="ds-btn" data-variant="primary" id="peTapPick">Importar programas TAP</button><span class="pe-note">Selecione todos de uma vez. Os originais não são alterados.</span></p>`;
 if(!p.programs.length)return h+'<p class="pe-drop">Nenhum programa importado.</p>';
 const miss=new Set(ProcessDomain.missingPrograms(p.programs.map(x=>x.info)));
 h+=`<div class="pe-sum"><b>${p.programs.length} programas</b> · ${ProcessDomain.duration(ProcessDomain.totalSeconds(p.programs))} estimado (soma do cabeçalho do CAM)${miss.size?' · <span class="pe-warn">'+[...miss].map(ProcessDomain.progLabel).join(', ')+' não recebido</span>':''}</div>`;
 h+=`<div class="pe-tablewrap"><table class="ds-table pe-table pe-progs"><thead><tr><th>#</th><th>Programa</th><th>Operação</th><th>Ferramentas</th><th>Rotação · avanço</th><th>Tempo (CAM)</th><th>Setup</th><th><span class="sr-only">Ações</span></th></tr></thead><tbody>`;
 p.programs.forEach((x,i)=>{
  const lv=PE_LEVEL[x.setup.level];const div=(x.info.divergences||[]).filter(d=>!(x.resolved&&x.resolved[d.line])).length;
  h+=`<tr class="pe-row${pe.sel===i?' sel':''}" data-pe-row="${i}"><td>${i+1}</td><td><button type="button" class="pe-link" data-pe-open="${i}" aria-expanded="${pe.sel===i}"><b>${peEsc(x.name.replace(/\.[^.]+$/,''))}</b></button><small>${peEsc([...new Set(x.info.paths.map(q=>q.name))].slice(0,2).join(' · '))}</small></td><td>${peEsc(x.info.type.primary)}</td><td>${peEsc(peTools(x.info))}</td><td>${peEsc(peSF(x.info))}</td><td>${ProcessDomain.duration(x.info.header.estimatedSeconds)}</td>
   <td><span class="pe-badge" data-s="${lv[0]}">${lv[1]}</span>${div?' <span class="pe-badge" data-s="warn">Divergência</span>':''}</td>
   <td class="pe-rowact"><button class="ds-btn pe-mini" data-pe-move="${i}:-1" ${i?'':'disabled'} aria-label="Subir ${peEsc(x.name)}">↑</button><button class="ds-btn pe-mini" data-pe-move="${i}:1" ${i<p.programs.length-1?'':'disabled'} aria-label="Descer ${peEsc(x.name)}">↓</button><button class="ds-btn pe-mini" data-pe-sim="${i}">Simular</button></td></tr>`;
  if(pe.sel===i)h+=`<tr class="pe-detail"><td colspan="8">${peProgramDetail(p,x,i)}</td></tr>`;
  const nx=p.programs[i+1];if(nx)for(const k of miss)if(k>x.info.number&&k<nx.info.number)h+=`<tr class="pe-missing"><td></td><td><b>${ProcessDomain.progLabel(k)}</b></td><td colspan="6">Não recebido · nenhuma operação criada</td></tr>`;
 });
 return h+`</tbody></table></div><p class="pe-note">Ordem inicial pelo número do programa: ajuste com ↑ ↓. Tipo de operação, ferramentas, rotação, avanço e tempo são extraídos do texto e do cabeçalho do CAM de cada TAP.</p>`;
}
function peProgramDetail(p,x){
 const s=x.setup;const by=p.engineer;let h=`<div class="pe-det">`;
 h+=`<div class="pe-det-ref">${s.refTitle?`<b>Reaproveitado de ${peEsc(s.refTitle)}</b> <span class="pe-badge" data-s="${PE_LEVEL[s.level][0]}">${s.score} pontos</span><br><small>${peEsc(s.reasons.join(' · '))}</small>`:'<b>Sem setup compatível na referência.</b> Configure a fixação e o "Como fazer" abaixo.'}</div>`;
 h+=`<div class="pe-grid"><label class="pe-field"><span>Montagem / fixação</span><input data-pe-setup="fixation" value="${peEsc(s.fixation)}" placeholder="ex.: peça sobre calços, garras de cima"></label><label class="pe-field"><span>Origem (zero peça)</span><input data-pe-setup="zero" value="${peEsc(s.zero)}"></label></div>`;
 h+=`<label class="pe-field pe-wide"><span>Como fazer (uma instrução por linha)</span><textarea data-pe-setup="instructions" rows="4">${peEsc(s.instructions.join('\n'))}</textarea></label>`;
 const facts={fixacao:s.fixation||'não configurada',origem:s.zero,...s.facts};
 h+=`<h4>Conferir antes de valer</h4><ul class="pe-checks">${ProcessDomain.CHECKS.map(([k,l])=>{const c=s.checks[k];return `<li><label><input type="checkbox" data-pe-check="${k}" ${c?'checked':''} ${by||c?'':'disabled'}> <b>${l}</b></label> <span>${peEsc(facts[k]||'—')}</span>${c?` <small>conferido por ${peEsc(c.by)} em ${new Date(c.at).toLocaleDateString('pt-BR')}</small>`:''}</li>`}).join('')}</ul>${by?'':'<p class="pe-note">Informe o responsável da engenharia no passo 1 para marcar as conferências.</p>'}`;
 for(const d of x.info.divergences||[]){const r=x.resolved&&x.resolved[d.line];
  h+=`<div class="pe-div"><b>Divergência para a engenharia</b> · ${peEsc(d.message)} <small>(linha ${d.line})</small>${r?`<br><small>Retorno registrado por ${peEsc(r.by)}: ${peEsc(r.note)}</small>`:`<div class="pe-inline"><input data-pe-divnote="${d.line}" placeholder="Retorno da engenharia (o TAP não é alterado)"><button class="ds-btn pe-mini" data-pe-divok="${d.line}" ${by?'':'disabled'}>Registrar retorno</button></div>`}</div>`}
 const ref=s.refId?peLib().find(r=>r.id===s.refId):null;
 h+=`<details class="pe-more"><summary>Ferramentas e cabeçalho</summary><table class="ds-table pe-table"><thead><tr><th>T</th><th>Ferramenta</th><th>Ø · R</th><th>S</th><th>F</th><th>Z mín</th><th>Da referência</th></tr></thead><tbody>${x.info.tools.map(t=>{const rt=ref&&ref.tools.find(q=>q.t===t.t&&Math.abs((q.diameter||0)-(t.diameter||0))<0.05&&ProcessDomain.family(q.name)===ProcessDomain.family(t.name));const ins=rt&&ref.inserts[t.t];const photo=rt&&typeof TOOL_REFERENCE_PHOTOS!=='undefined'&&TOOL_REFERENCE_PHOTOS[t.t];
   return `<tr><td>T${t.t}</td><td>${peEsc(t.name||'—')}</td><td>Ø${peFmt(t.diameter)} · R${peFmt(t.tipRadius||0)}</td><td>${t.rpm.map(peInt).join('/')||'—'}</td><td>${t.feeds.map(peInt).join('/')||t.feedsPerRev.map(v=>peFmt(v)+' mm/rot').join('/')||'—'}</td><td>${t.zMin!==null?peFmt(t.zMin)+' <small>linha '+t.zLine+'</small>':'—'}</td><td>${rt?(photo?`<img class="pe-thumb" src="${photo.dataUrl}" alt="Foto de referência T${t.t}"> `:'')+'mesma ferramenta'+(ins?' · '+ins.inserts+' insertos'+(ins.turned_together?', virados juntos':''):''):'—'}</td></tr>`}).join('')}</tbody></table>
  <p class="pe-note">${peEsc(x.name)} · data do CAM ${peEsc(x.info.header.date||'—')} · tempo na linha ${x.info.header.line||'—'} · ${x.info.lines.toLocaleString('pt-BR')} linhas · SHA-256 ${peEsc(x.sha.slice(0,12))}${x.info.g05?' · G05 ativo':''}${x.info.subprograms?' · usa subprograma/macro':''}</p>
  <label class="pe-field"><span>Outro setup de referência</span><select data-pe-ref><option value="">Sem referência</option>${peLib().map(r=>`<option value="${r.id}"${r.id===s.refId?' selected':''}>${peEsc(r.program+' · '+r.title+' · '+r.type)}</option>`).join('')}</select></label>
  <p class="pe-actions"><button class="ds-btn" data-variant="ghost" data-pe-del="1">Remover programa do processo</button></p></details>`;
 return h+'</div>';
}
function peStepStops(p){
 const m=peMachine(p.machineId);const c=m&&m.toolChangeStop;
 let h=`<h3>Paradas programadas</h3>`;
 if(!m)return h+'<p class="pe-drop">Selecione a máquina no passo 1.</p>';
 h+=c?`<div class="pe-card pe-machine"><b>${peEsc(m.name)}</b> · retração G54 Z${peFmt(c.retractZ)} · X mantém · G53 Y${peFmt(c.changeY)} · G53 Z${peFmt(c.changeZ)} · ${peEsc(c.stopCode)}<br><small>${peEsc(c.confirmedBy||'')}</small><br><small class="${c.physicalValidation&&c.physicalValidation.paradaProgramada&&c.physicalValidation.paradaProgramada.validated===true?'pe-ok':'pe-warn'}">${peEsc(c.physicalValidationNote||'Validação física pendente.')}</small></div>`
  :`<div class="pe-card pe-machine"><b>${peEsc(m.name)}</b>: posição de troca não cadastrada. A simulação para em M0; a exportação fica bloqueada.</div>`;
 const list=p.programs.filter(x=>x.info.type.primary==='Desbaste'||(QualityStore.get('plans',pePlanKey(p,x.name))||{stops:[]}).stops.length);
 h+=`<p class="pe-note">Escolha no simulador, tocando nas cavidades, depois de quais a máquina para para trocar ou girar os insertos. Os movimentos de corte do original são preservados; o programa gerado é sempre de teste.</p>`;
 h+=list.map(x=>{const pl=QualityStore.get('plans',pePlanKey(p,x.name));const st=pl&&pl.stops||[];return `<div class="pe-line"><div><b>${peEsc(x.name.replace(/\.[^.]+$/,''))}</b> · ${peEsc(x.info.type.primary)} · ${peEsc(peTools(x.info))}<br><small>${st.length?st.length+' parada'+(st.length>1?'s':'')+' depois das cavidades '+st.map(s=>s.after).join(', '):'Nenhuma parada escolhida'}</small></div><button class="ds-btn" data-variant="primary" data-pe-stops="${p.programs.indexOf(x)}">Escolher cavidades no simulador</button></div>`}).join('')||'<p class="pe-note">Nenhum programa de desbaste importado.</p>';
 h+=`<details class="pe-more"><summary>Outro programa</summary><div class="pe-inline"><select id="peStopOther">${p.programs.map((x,i)=>`<option value="${i}">${peEsc(x.name)}</option>`).join('')}</select><button class="ds-btn" id="peStopOtherGo">Abrir no simulador</button></div></details>`;
 return h;
}
function peInspectionTargets(p){return p.programs.filter(x=>['Acabamento','Cantos e raios'].includes(x.info.type.primary)||p.inspections.some(i=>i.program===x.name))}
function peStepInspections(p){
 let h=`<h3>Inspeções</h3><p class="pe-note">Pontos de inspeção depois do programa. Medida do desenho só vale para aceitar ou rejeitar depois da confirmação da engenharia; antes disso o operador só registra o valor.</p>`;
 const targets=peInspectionTargets(p);if(!targets.length)return h+'<p class="pe-drop">Nenhum programa de acabamento importado.</p>';
 for(const x of targets){const pts=p.inspections.filter(i=>i.program===x.name);
  h+=`<div class="pe-card"><h4>${peEsc(x.name.replace(/\.[^.]+$/,''))} · ${peEsc(x.info.type.primary)} · ${peEsc(peTools(x.info))}</h4>`;
  h+=pts.length?`<table class="ds-table pe-table"><thead><tr><th>Ponto</th><th>Nominal</th><th>Tolerância</th><th>Situação</th><th><span class="sr-only">Ações</span></th></tr></thead><tbody>${pts.map(i=>`<tr><td>${peEsc(i.label)}<br><small>${peEsc(i.source||'')}</small></td><td>${i.type==='atributo'?'atributo':i.nominal!==null?peFmt(i.nominal):'—'}</td><td>${i.tol!==null?'± '+peFmt(i.tol):'—'}</td><td>${i.confirmed?`<span class="pe-badge" data-s="ok">Confirmado</span> <small>${peEsc(i.confirmed.by)}</small>`:'<span class="pe-badge" data-s="warn">Pendente de confirmação da engenharia</span>'}</td><td class="pe-rowact">${i.confirmed?'':`<button class="ds-btn pe-mini" data-pe-iok="${i.id}" ${p.engineer?'':'disabled'}>Confirmar</button>`}<button class="ds-btn pe-mini" data-variant="ghost" data-pe-idel="${i.id}">Remover</button></td></tr>`).join('')}</tbody></table>`:'<p class="pe-note">Nenhum ponto.</p>';
  h+=`<div class="pe-inline">${p.drawingMeasures.length?`<select data-pe-mpick="${peEsc(x.name)}"><option value="">Usar medida do desenho…</option>${p.drawingMeasures.map(m=>`<option value="${m.id}">${peEsc(m.label)} · ${m.nominal!==null?peFmt(m.nominal):'—'}${m.tol!==null?' ± '+peFmt(m.tol):''}</option>`).join('')}</select>`:''}<button class="ds-btn pe-mini" data-pe-iattr="${peEsc(x.name)}">Ponto visual (OK / não OK)</button></div></div>`}
 if(!p.engineer)h+='<p class="pe-note">Informe o responsável da engenharia no passo 1 para confirmar pontos.</p>';
 return h;
}
function peStepRelease(p,pend){
 const rel=peReleased(p);let h=`<h3>Liberação</h3>`;
 h+=rel?`<div class="pe-card" data-s="ok"><b>Liberado para execução</b> por ${peEsc(p.release.by)} em ${new Date(p.release.at).toLocaleString('pt-BR')}.</div>`:`<p class="pe-note">A simulação nunca depende da liberação. A execução real só é liberada sem pendências; a exportação de programas novos continua com as validações do simulador.</p>`;
 if(pend.length){const groups={};for(const x of pend)(groups[x.area]=groups[x.area]||[]).push(x);
  h+=`<p><b>${pend.length} pendência${pend.length>1?'s':''}</b></p>`+Object.entries(groups).map(([a,l])=>`<details class="pe-more"${l.length<4?' open':''}><summary>${peEsc(a)} · ${l.length}</summary><ul class="pe-pend">${l.map(x=>`<li>${peEsc(x.text)}</li>`).join('')}</ul></details>`).join('')}
 h+=`<p class="pe-actions"><button class="ds-btn" data-variant="primary" id="peRelease" ${pend.length||!p.engineer||rel?'disabled':''}>Liberar para execução${p.engineer?' ('+peEsc(p.engineer)+')':''}</button></p>`;
 return h;
}
