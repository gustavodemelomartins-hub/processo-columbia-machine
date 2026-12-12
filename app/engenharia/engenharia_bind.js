/* Processos · eventos da tela da engenharia (mesmo escopo de engenharia_ui.js). */
function peBindEngineering(p){
 const B=peEl('peBody');const q=(sel,fn)=>B.querySelectorAll(sel).forEach(fn);
 const rerender=async m=>{if(m)pe.msg=m;await peSave();peRender()};
 q('[data-pe-part]',el=>el.onchange=async()=>{const k=el.dataset.pePart;const v=el.value.trim();
  if(k==='machineId')p.machineId=v;else if(k==='engineer')p.engineer=v;
  else if(k.startsWith('raw.'))p.part.raw[k.slice(4)]=ProcessDomain.num(v);
  else if(k==='cavities'||k==='massKg')p.part[k]=ProcessDomain.num(v);else p.part[k]=v;
  await peSave();peHeader()});
 const ex=peEl('peExport');if(ex)ex.onclick=peExportPackage;
 const del=peEl('peDelete');if(del)del.onclick=async()=>{if(!del.dataset.armed){del.dataset.armed='1';del.textContent='Confirmar: excluir processo, desenho e programas deste navegador';return}await ProcessStore.remove(p.id);pe.proc=null;pe.msg='Processo excluído deste navegador.';location.hash='#processos'};
 const dp=peEl('peDrawPick');if(dp)dp.onclick=()=>peEl('peDrawingInput').click();
 const dop=peEl('peDrawOpen');if(dop)dop.onclick=()=>window.open(peDrawingUrl(p),'_blank','noopener');
 const ma=peEl('peMAdd');if(ma)ma.onclick=async()=>{const label=peEl('peMLabel').value.trim();if(!label)return;
  p.drawingMeasures.push({id:'m'+Date.now().toString(36),label,nominal:ProcessDomain.num(peEl('peMNom').value),tol:ProcessDomain.num(peEl('peMTol').value),source:'informado na engenharia'+(peEl('peMSrc').value.trim()?' · '+peEl('peMSrc').value.trim():'')});await rerender()};
 const tp=peEl('peTapPick');if(tp)tp.onclick=()=>peEl('peTapInput').click();
 q('[data-pe-open]',b=>b.onclick=()=>{const i=+b.dataset.peOpen;pe.sel=pe.sel===i?null:i;peRender()});
 q('[data-pe-move]',b=>b.onclick=async()=>{const [i,d]=b.dataset.peMove.split(':').map(Number);const a=p.programs;[a[i],a[i+d]]=[a[i+d],a[i]];if(pe.sel===i)pe.sel=i+d;else if(pe.sel===i+d)pe.sel=i;await rerender()});
 q('[data-pe-sim]',b=>b.onclick=()=>peSimulate(p,p.programs[+b.dataset.peSim],'sim'));
 q('[data-pe-stops]',b=>b.onclick=()=>peSimulate(p,p.programs[+b.dataset.peStops],'stops'));
 const so=peEl('peStopOtherGo');if(so)so.onclick=()=>peSimulate(p,p.programs[+peEl('peStopOther').value],'stops');
 const x=pe.sel!==null?p.programs[pe.sel]:null;
 if(x){
  q('[data-pe-setup]',el=>el.onchange=async()=>{const k=el.dataset.peSetup;x.setup[k]=k==='instructions'?el.value.split('\n').map(s=>s.trim()).filter(Boolean):el.value.trim();
   if(k==='fixation'||k==='zero')x.setup.checks[k==='fixation'?'fixacao':'origem']=null;await rerender()});
  q('[data-pe-check]',el=>el.onchange=async()=>{x.setup.checks[el.dataset.peCheck]=el.checked?{by:p.engineer,at:new Date().toISOString()}:null;await rerender()});
  q('[data-pe-divok]',b=>b.onclick=async()=>{const line=b.dataset.peDivok;const note=B.querySelector('[data-pe-divnote="'+line+'"]').value.trim();if(!note)return;x.resolved=x.resolved||{};x.resolved[line]={note,by:p.engineer,at:new Date().toISOString()};await rerender()});
  q('[data-pe-ref]',el=>el.onchange=async()=>{const ref=peLib().find(r=>r.id===el.value)||null;const sc=ref?ProcessDomain.scoreSetup(x.info,ref,p.machineId):{score:0,reasons:[]};
   x.setup=ProcessDomain.setupFor(x.info,{ref,score:sc.score,reasons:ref?['Escolhido pela engenharia',...sc.reasons]:[],level:ref?(sc.score>=70?'compativel':'parcial'):'nenhum'});await rerender()});
  q('[data-pe-del]',b=>b.onclick=async()=>{if(!b.dataset.armed){b.dataset.armed='1';b.textContent='Confirmar remoção de '+x.name;return}p.programs.splice(pe.sel,1);pe.sel=null;await rerender(x.name+' removido do processo (o arquivo original não é tocado).')});
 }
 q('[data-pe-mpick]',el=>el.onchange=async()=>{const m=p.drawingMeasures.find(z=>z.id===el.value);if(!m)return;
  p.inspections.push({id:'i'+Date.now().toString(36),program:el.dataset.peMpick,label:m.label,nominal:m.nominal,tol:m.tol,type:'medida',measure:m.id,source:'desenho: '+(m.source||''),confirmed:null});await rerender()});
 q('[data-pe-iattr]',b=>b.onclick=async()=>{p.inspections.push({id:'i'+Date.now().toString(36),program:b.dataset.peIattr,label:'Conferência visual das cavidades e raios',nominal:null,tol:null,type:'atributo',source:'definido na engenharia',confirmed:null});await rerender()});
 q('[data-pe-iok]',b=>b.onclick=async()=>{const i=p.inspections.find(z=>z.id===b.dataset.peIok);if(i)i.confirmed={by:p.engineer,at:new Date().toISOString()};await rerender()});
 q('[data-pe-idel]',b=>b.onclick=async()=>{p.inspections=p.inspections.filter(z=>z.id!==b.dataset.peIdel);await rerender()});
 const rl=peEl('peRelease');if(rl)rl.onclick=async()=>{if(pePending(p).length||!p.engineer)return;p.release={by:p.engineer,at:new Date().toISOString(),fp:peFingerprint(p)};await rerender('Processo liberado para execução.')};
}
peEl('peDrawingInput').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f||!pe.proc)return;const bytes=new Uint8Array(await f.arrayBuffer());
 pe.proc.drawing={name:f.name,type:f.type||(/\.pdf$/i.test(f.name)?'application/pdf':''),bytes,sha:await CNCInterpreter.sha256Hex(bytes),attachedAt:new Date().toISOString()};
 if(pe.url){URL.revokeObjectURL(pe.url);pe.url=null}await peSave();peRender()};
peEl('peTapInput').onchange=async e=>{const files=[...e.target.files];e.target.value='';if(files.length&&pe.proc)await peImportTaps(files)};
async function peImportTaps(files){
 const p=pe.proc;const first=!p.programs.length;let added=0,same=0,replaced=0;const lib=peLib();pe.msg='Lendo '+files.length+' programa(s)…';peRender();
 for(const f of files){const bytes=new Uint8Array(await f.arrayBuffer());const sha=await CNCInterpreter.sha256Hex(bytes);
  if(p.programs.some(x=>x.sha===sha)){same++;continue}
  const info=ProcessDomain.readTap(CNCInterpreter.decodeBytes(bytes),f.name);
  const rec={name:f.name,sha,bytes,size:bytes.length,importedAt:new Date().toISOString(),info,setup:ProcessDomain.setupFor(info,ProcessDomain.matchSetup(info,lib,p.machineId)),resolved:{}};
  const k=p.programs.findIndex(x=>x.name===f.name);if(k>=0){p.programs[k]=rec;replaced++}else{p.programs.push(rec);added++}}
 if(first)p.programs.sort((a,b)=>(a.info.number??1e9)-(b.info.number??1e9));
 pe.msg=[added?added+' importado(s)':null,replaced?replaced+' substituído(s) por nova revisão (mesmo nome, SHA-256 diferente)':null,same?same+' já estava(m) no processo':null].filter(Boolean).join(' · ');
 await peSave();peRender();
}
// Abre o programa no Simulador CNC existente, com o bruto, a máquina e o setup deste processo.
function peSimulate(p,x,tab){
 if(!x||!window.CNCSim||!CNCSim.openLocal)return;const r=p.part.raw;const ok=[r.x,r.y,r.z].every(v=>Number.isFinite(v)&&v>0);
 const local={processId:p.id,planKey:pePlanKey(p,x.name),machineId:p.machineId||null,back:'#processos/'+encodeURIComponent(p.id)+(pe.mode==='op'?'/operador':''),
  label:(p.part.name||'Processo novo')+' · '+x.name.replace(/\.[^.]+$/,'')+' · '+x.info.type.primary,
  stock:ok?{w:r.x,h:r.y,t:r.z,cx:0,cy:0,source:'bruto do processo '+(p.part.name||'')+': '+peFmt(r.x)+' × '+peFmt(r.y)+' × '+peFmt(r.z)+' mm, X/Y no centro e Z no topo (sugestão a conferir). Material removido é estimativa; programas anteriores da sequência não são somados.'}:null,
  setupTitle:x.setup.refTitle?'Setup reaproveitado de '+x.setup.refTitle:'Setup a configurar',fix:x.setup.fixation||'fixação não configurada',pending:ProcessDomain.CHECKS.filter(([k])=>!x.setup.checks[k]).length};
 CNCSim.openLocal(x.name,x.bytes,local,tab);
}
addEventListener('hashchange',peRoute);setTimeout(peRoute,0);
document.querySelectorAll('[data-pe-mode]').forEach(b=>b.onclick=()=>{if(pe.proc)location.hash='#processos/'+encodeURIComponent(pe.proc.id)+(b.dataset.peMode==='op'?'/operador':'')});
