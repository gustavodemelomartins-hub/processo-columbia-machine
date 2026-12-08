/* Simulador CNC · interface: abrir TAP → gerar geometria → play.
 * Toda interpretação roda num Web Worker criado a partir do próprio código da página (funciona offline).
 * Nada é enviado à máquina, à rede ou gravado sobre arquivos originais.
 * Fragmento: o build (scripts/build_simulador.py) junta este arquivo e simulador_scene.js num único escopo.
 */
const $=id=>document.getElementById(id);
const fmt=(v,d=3)=>Number.isFinite(v)?v.toLocaleString('pt-BR',{minimumFractionDigits:d,maximumFractionDigits:d}):'—';
const fmtN=(v,d=2)=>Number.isFinite(v)?v.toLocaleString('pt-BR',{maximumFractionDigits:d}):'—';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ANIM_RAPID_MM_MIN=10000; // só para a animação; não é a velocidade de rápido da máquina (não cadastrada)
const ANIM_NOFEED_MM_MIN=1000;
const W=(x,y,z,v)=>v.set(x,z,-y); // trabalho (X,Y,Z) → three (x, y=Z, z=-Y)

// ---------- Worker ----------
const coreSource=$('coreSource').textContent;
const workerSource=coreSource+`
self.onmessage=async e=>{
 const m=e.data;
 try{
  if(m.type==='run'){
   const text=CNCInterpreter.decodeBytes(new Uint8Array(m.bytes));
   self.postMessage({type:'progress',text:'Interpretando '+m.name+'…'});
   const res=CNCInterpreter.interpret(text,m.options||{});
   const K=res.modalKeys.length;const modal=new Float64Array(res.lines.length*K).fill(NaN);
   res.modalAt.forEach((s,i)=>{if(s)for(let k=0;k<K;k++)modal[i*K+k]=s[k]===null?NaN:s[k]});
   const p={};for(const k in res.points)p[k]=res.points[k].slice(); // cópia: o original fica no Worker para a geometria
   self.postMessage({type:'interp',res:{lines:res.lines,points:p,modal,modalKeys:res.modalKeys,flagged:res.flagged,executed:res.executed,diagnostics:res.diagnostics,camTools:res.camTools,operations:res.operations,firstUncertainLine:res.firstUncertainLine,summary:res.summary}},
     [p.x.buffer,p.y.buffer,p.z.buffer,p.block.buffer,p.kind.buffer,p.tool.buffer,p.feed.buffer,p.rpm.buffer,p.comp.buffer,modal.buffer]);
   self._last=res;
  }
  if(m.type==='infer'){
   self.postMessage({type:'progress',text:'Reconhecendo a geometria…'});
   const g=CNCGeometry.infer(self._last,{tools:m.tools});
   const out=Object.assign({},g);delete out.depth;delete out.touch;
   self.postMessage({type:'geom',geom:out},out.islandOwner?[out.islandOwner.buffer]:[]);
  }
 }catch(err){self.postMessage({type:'error',message:String(err&&err.message||err)})}
};`;
let worker=null;
try{worker=new Worker(URL.createObjectURL(new Blob([workerSource],{type:'text/javascript'})))}catch(e){worker=null}
// Sem Worker (navegador restrito): executa na própria página.
let pageWorker=null;
function post(msg){
 if(worker){worker.postMessage(msg,msg.bytes?[msg.bytes]:[]);return}
 if(!pageWorker){pageWorker={self:{postMessage:d=>onWorker({data:d})}};new Function('self',workerSource.slice(coreSource.length))(pageWorker.self)}
 setTimeout(()=>pageWorker.self.onmessage({data:msg}),0);
}
if(worker)worker.onmessage=e=>onWorker(e);

// ---------- estado ----------
const programs=[]; // {name, sha, bytes, size}
let cur=null; // programa ativo
const P={}; // dados de reprodução
const settings={stock:null,zero:{dx:0,dy:0,topZ:0},tools:{},blockSkip:false,userStock:false,laserOpen:true};

// ---------- carregar programa ----------
async function addFiles(files){
 for(const f of files){const bytes=new Uint8Array(await f.arrayBuffer());await addProgram(f.name,bytes)}
}
async function addProgram(name,bytes,origin){
 let sha=null;try{sha=await CNCInterpreter.sha256Hex(bytes)}catch{}
 let entry=programs.find(p=>p.sha&&p.sha===sha);
 if(!entry){entry={name,sha,bytes,size:bytes.length,origin:origin||'arquivo local'};programs.push(entry)}
 refreshProgramSelect(entry);openProgram(entry);
}
function refreshProgramSelect(active){
 const s=$('programSelect');s.hidden=programs.length<2;
 s.innerHTML=programs.map((p,i)=>`<option value="${i}" ${p===active?'selected':''}>${esc(p.name)} · ${p.sha?p.sha.slice(0,8):'?'}</option>`).join('');
}
$('programSelect').onchange=e=>openProgram(programs[+e.target.value]);
function busy(text){$('busy').hidden=!text;if(text)$('busyText').textContent=text}
function openProgram(entry){
 pause();cur=entry;P.geom=null;busy('Interpretando '+entry.name+'…');$('emptyState').hidden=true;
 settings.userStock=false;settings.tools={};selectedFeature=null;
 const copy=entry.bytes.slice().buffer;
 post({type:'run',bytes:copy,name:entry.name,options:{blockSkip:settings.blockSkip}});
}
function onWorker(e){
 const m=e.data;
 if(m.type==='progress')busy(m.text);
 else if(m.type==='error'){busy(null);alertBox('Falha ao interpretar: '+m.message)}
 else if(m.type==='interp'){
  P.res=m.res;P.geom=null;
  for(const t of m.res.camTools)if(!settings.tools[t.t])settings.tools[t.t]={diameter:t.diameter,tipRadius:t.tipRadius,source:'cabeçalho do CAM (linha '+t.line+')',name:t.name};
  post({type:'infer',tools:settings.tools});
 }
 else if(m.type==='geom'){busy(null);P.geom=m.geom;ready()}
}
function alertBox(msg){$('emptyState').hidden=false;$('emptyState').querySelector('p').textContent=msg}

function defaultStock(){
 const g=P.geom;const s=P.res.summary;
 if(!g||g.empty){const b=s.bounds;if(!b)return {w:200,h:200,t:20,cx:0,cy:0,source:'sem corte com posição conhecida: bruto ilustrativo'};return {w:Math.max(50,b.max[0]-b.min[0]),h:Math.max(50,b.max[1]-b.min[1]),t:20,cx:(b.max[0]+b.min[0])/2,cy:(b.max[1]+b.min[1])/2,source:'ilustrativo'}}
 const e=g.extent;const depth=Math.abs(Math.min(0,e.minZ));
 return {w:Math.ceil(e.w),h:Math.ceil(e.h),t:depth>=1?Math.round(depth*1000)/1000:20,cx:g.centered?0:Math.round(e.cx*10)/10,cy:g.centered?0:Math.round(e.cy*10)/10,
  source:'estimado: menor caixa que contém os cortes'+(g.centered?', centrada no zero':'')+'. Espessura = '+(depth>=1?'descida máxima do programa':'ilustrativa (programa sem descida)')+'. Informe o bruto real.'};
}

function ready(){
 if(!settings.userStock)settings.stock=defaultStock();
 const r=P.res;const n=r.points.x.length;
 // tempo de animação acumulado (min)
 const t=new Float64Array(n);const p=r.points;
 for(let i=1;i<n;i++){
  const ok=Number.isFinite(p.x[i-1])&&Number.isFinite(p.y[i-1])&&Number.isFinite(p.z[i-1])&&Number.isFinite(p.x[i])&&Number.isFinite(p.y[i])&&Number.isFinite(p.z[i]);
  let dt=0.002;if(ok){const len=Math.hypot(p.x[i]-p.x[i-1],p.y[i]-p.y[i-1],p.z[i]-p.z[i-1]);const k=p.kind[i];const rate=k===0||k===3?ANIM_RAPID_MM_MIN:(Number.isFinite(p.feed[i])&&p.feed[i]>0?p.feed[i]:ANIM_NOFEED_MM_MIN);dt=len/rate}
  t[i]=t[i-1]+dt;
 }
 P.t=t;P.total=t[n-1];P.time=0;P.idx=0;P.rapidHits=[];
 // primeiro/último ponto de cada linha
 const L=r.lines.length;P.first=new Int32Array(L).fill(-1);P.last=new Int32Array(L).fill(-1);
 for(let i=1;i<n;i++){const b=p.block[i];if(b<0)continue;if(P.first[b]<0)P.first[b]=i;P.last[b]=i}
 if(!scene)init3d();
 $('hud').hidden=$('player').hidden=$('side').hidden=$('layers').hidden=$('modes').hidden=$('zoomBar').hidden=false;$('main').classList.remove('no-side');
 buildMachine();buildMaterial();buildPath();buildTool();buildFeatures();buildAxes();
 frame();setTime(0);renderTabs();renderSettings();resize();
 $('programTitle').textContent=cur.name+' · '+(cur.sha?'SHA-256 '+cur.sha.slice(0,12):'')+' · '+r.lines.length.toLocaleString('pt-BR')+' linhas · '+cur.origin;
 document.title=cur.name+' · Simulador CNC';
}

// ---------- reprodução ----------
let playing=false,lastTs=0;
function play(){if(!P.res)return;if(P.time>=P.total)setTime(0);playing=true;$('play').textContent='❚❚ Pausa';$('play').setAttribute('aria-pressed','true');$('play').setAttribute('aria-label','Pausa');lastTs=performance.now();requestAnimationFrame(tick)}
function pause(){playing=false;$('play').textContent='▶ Play';$('play').setAttribute('aria-pressed','false');$('play').setAttribute('aria-label','Play')}
function tick(ts){if(!playing)return;const dt=Math.min(.1,(ts-lastTs)/1000);lastTs=ts;const speed=+$('speed').value;setTime(P.time+dt/60*speed);if(P.time>=P.total){pause();return}requestAnimationFrame(tick)}
function indexAt(time){const t=P.t;let lo=0,hi=t.length-1;while(lo<hi){const mid=(lo+hi)>>1;if(t[mid]<time)lo=mid+1;else hi=mid}return lo}
function setTime(time){
 time=Math.max(0,Math.min(P.total,time));P.time=time;const i=indexAt(time);P.idx=i;
 const p=P.res.points;let x=p.x[i],y=p.y[i],z=p.z[i];
 if(i>0&&P.t[i]>P.t[i-1]){const f=(time-P.t[i-1])/(P.t[i]-P.t[i-1]);const ax=p.x[i-1],ay=p.y[i-1],az=p.z[i-1];if(Number.isFinite(ax)&&Number.isFinite(x)){x=ax+(x-ax)*f;y=ay+(y-ay)*f;z=az+(z-az)*f}}
 // material até o segmento anterior completo
 stampTo(P.t[i]<=time?i:i-1);
 pathDone.geometry.setDrawRange(0,2*(P.segOfPoint[i]||0));
 setToolShape(p.tool[i]);
 if(Number.isFinite(x)&&Number.isFinite(y)&&Number.isFinite(z)){W(x,y,z,toolObj.position);toolObj.visible=true}else toolObj.visible=false;
 $('hudX').textContent=fmt(x);$('hudY').textContent=fmt(y);$('hudZ').textContent=fmt(z);
 const line=p.block[i];updateHud(line,i);
 $('timeline').value=P.total?Math.round(time/P.total*1000):0;
 $('timeText').textContent=clock(time)+' / '+clock(P.total);
 setCurrentLine(line);updateModes();draw();
}
function clock(min){const s=Math.round(min*60);const h=Math.floor(s/3600),m=Math.floor(s%3600/60),ss=s%60;return (h?h+':'+String(m).padStart(2,'0'):m)+':'+String(ss).padStart(2,'0')}
function modalAt(line){const K=P.res.modalKeys.length;for(let l=line;l>=0;l--){const v=P.res.modal[l*K];if(Number.isFinite(v)){const o={};P.res.modalKeys.forEach((k,j)=>o[k]=P.res.modal[l*K+j]);return o}}return null}
function updateHud(line,i){
 const m=line>=0?modalAt(line):null;const p=P.res.points;const t=p.tool[i];const g=settings.tools[t];
 $('hudTool').textContent=t>=0?'T'+t+(g&&g.diameter?' · Ø'+fmtN(g.diameter)+(g.tipRadius?' R'+fmtN(g.tipRadius):''):' · Ø não informado'):'Sem ferramenta';
 $('hudFeed').textContent='F '+(m&&Number.isFinite(m.F)?fmtN(m.F,3):'—')+(m&&m.feedMode===95?' mm/rot':'');
 $('hudRpm').textContent='S '+(m&&Number.isFinite(m.S)?fmtN(m.S,0):'—');
 $('hudLine').textContent='Linha '+(line>=0?(line+1).toLocaleString('pt-BR'):'—');
 if(!m){$('hudModal').innerHTML='';return}
 const chips=[['G'+(m.cycle!==80?m.cycle:m.motion),true],['G'+m.plane],['G'+m.dist],['G'+m.units],['G'+m.wcs],[m.comp===40?'G40':'G'+m.comp+' D'+m.D,m.comp!==40,m.comp!==40],[m.lenComp===49?'G49':'G'+m.lenComp+' H'+m.H],['G'+m.feedMode],[m.cycle===80?'G80':'G'+m.retract],['M'+m.spindle],['M'+m.coolant]];
 $('hudModal').innerHTML=chips.map(([t,on,warn])=>`<span class="chip${on?' on':''}${warn?' warn':''}">${t}</span>`).join('');
}
function updateModes(){
 const r=P.res;const s=r.summary;const line=P.res.points.block[P.idx]+1;
 const unc=r.firstUncertainLine;const comp=r.diagnostics.some(d=>d.code==='RAIO_NAO_VERIFICADO');
 const modes=[];
 modes.push(`<div class="mode ok"><b>Trajetória nominal</b> · ${(s.points-1).toLocaleString('pt-BR')} movimentos</div>`);
 if(unc===null)modes.push(`<div class="mode ok"><b>Interpretação CNC</b>: todos os códigos reconhecidos</div>`);
 else modes.push(`<div class="mode warn"><b>Interpretação CNC</b>: código não interpretado na linha ${unc}${line>=unc?'; daqui em diante só visualização nominal':''}</div>`);
 if(comp)modes.push(`<div class="mode limit"><b>Compensação de raio</b>: corretor D não cadastrado; percurso programado</div>`);
 modes.push(`<div class="mode limit"><b>Remoção de material</b>: estimada${settings.userStock?'':' sobre bruto estimado'}${P.rapidHits.length?' · <span style="color:var(--status-confirm)">rápido em material na linha '+P.rapidHits[0]+'</span>':''}</div>`);
 modes.push(`<div class="mode limit"><b>Colisão</b>: não verificada (máquina, montagens e fixação não cadastradas)</div>`);
 $('modes').innerHTML=modes.join('');
}
$('play').onclick=()=>playing?pause():play();
$('toStart').onclick=()=>{pause();setTime(0)};
$('timeline').oninput=e=>{pause();setTime(P.total*e.target.value/1000)};
function stepBlock(dir){
 pause();const p=P.res.points;let line=p.block[P.idx];const L=P.res.lines.length;
 if(dir>0){
  // se o bloco atual ainda não terminou, termina-o; senão vai ao próximo bloco com movimento
  if(line>=0&&P.last[line]>=0&&P.time<P.t[P.last[line]]-1e-12){setTime(P.t[P.last[line]]);return}
  for(let l=line+1;l<L;l++)if(P.last[l]>=0){setTime(P.t[P.last[l]]);return}
  setTime(P.total);
 }else{
  for(let l=line-1;l>=0;l--)if(P.last[l]>=0){setTime(P.t[P.last[l]]);return}
  setTime(0);
 }
}
$('stepFwd').onclick=()=>stepBlock(1);$('stepBack').onclick=()=>stepBlock(-1);
document.addEventListener('keydown',e=>{
 if(!P.res||/INPUT|SELECT|TEXTAREA/.test(e.target.tagName))return;
 if(e.key===' '){e.preventDefault();playing?pause():play()}
 else if(e.key==='.'||e.key==='PageDown'){e.preventDefault();stepBlock(1)}
 else if(e.key===','||e.key==='PageUp'){e.preventDefault();stepBlock(-1)}
});
function gotoLine(line){
 // linha sem movimento: vai ao fim do bloco com movimento anterior
 let l=line;while(l>=0&&P.last[l]<0)l--;pause();setTime(l>=0?P.t[P.last[l]]:0);
}

// ---------- painel de código (virtual) ----------
const ROW=22;let curLine=-1,selRange=null;
function setCurrentLine(line){if(line===curLine)return;curLine=line;const c=$('code');if(!c.offsetParent){return}const top=line*ROW;if(top<c.scrollTop||top>c.scrollTop+c.clientHeight-ROW*2)c.scrollTop=Math.max(0,top-c.clientHeight/3);renderCode()}
function renderCode(){
 const c=$('code');if(!P.res||!c.offsetParent)return;const lines=P.res.lines;$('codeSpacer').style.height=lines.length*ROW+'px';
 const a=Math.max(0,Math.floor(c.scrollTop/ROW)-5),b=Math.min(lines.length,a+Math.ceil(c.clientHeight/ROW)+10);
 let html='';for(let i=a;i<b;i++){const txt=lines[i];const cls=['code-row'];if(i===curLine)cls.push('cur');if(P.res.flagged[i])cls.push('bad');if(/^\s*\(/.test(txt))cls.push('cmt');if(selRange&&i+1>=selRange[0]&&i+1<=selRange[1])cls.push('sel');
  html+=`<div class="${cls.join(' ')}" style="top:${i*ROW}px" data-line="${i}"><span class="ln">${i+1}</span><span>${esc(txt)}</span></div>`}
 c.querySelectorAll('.code-row').forEach(n=>n.remove());c.insertAdjacentHTML('beforeend',html);
}
$('code').addEventListener('scroll',()=>requestAnimationFrame(renderCode));
$('code').addEventListener('click',e=>{const r=e.target.closest('.code-row');if(r)gotoLine(+r.dataset.line)});
$('code').addEventListener('keydown',e=>{if(e.key==='ArrowDown'){e.preventDefault();e.stopPropagation();stepBlock(1)}else if(e.key==='ArrowUp'){e.preventDefault();e.stopPropagation();stepBlock(-1)}});
// Cartões clicáveis também respondem a Enter/Espaço.
const keyActivate=root=>root.querySelectorAll('[data-id],[data-line].diag').forEach(n=>{n.tabIndex=0;n.setAttribute('role','button');n.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();n.click()}}});

// ---------- abas ----------
document.querySelectorAll('.tabs button').forEach(b=>b.onclick=()=>{document.querySelectorAll('.tabs button').forEach(x=>x.setAttribute('aria-selected',x===b));document.querySelectorAll('.tab-panel').forEach(p=>p.hidden=p.dataset.panel!==b.dataset.tab);if(b.dataset.tab==='code'){curLine=-2;setCurrentLine(P.res?P.res.points.block[P.idx]:-1)}});
function renderTabs(){renderCode();renderGeom();renderToolsTab();renderDiag()}
function renderGeom(){
 const g=P.geom;const el=$('geomPanel');if(!g||g.empty){el.innerHTML='<p class="note">'+esc(g?.notes?.join(' ')||'Sem geometria reconhecida.')+'</p>';return}
 const e=g.extent;let h=`<p class="note"><b>Estimativa a partir dos percursos.</b> Não é desenho técnico: o TAP não define o bruto, o sobremetal nem a peça final.</p>`;
 h+=`<h3 class="sec">Envelope usinado</h3><p class="v">${fmtN(e.w)} × ${fmtN(e.h)} mm · Z de ${fmtN(e.minZ,3)} a ${fmtN(e.maxZ,3)}${g.centered?' · centrado no zero (compatível com X/Y no centro)':' · não centrado no zero'}</p>`;
 for(const n of g.notes)h+=`<p class="note">${esc(n)}</p>`;
 if(g.patterns.length){h+='<h3 class="sec">Padrões</h3>';for(const p of g.patterns)h+=`<div class="feat" data-ids="${p.ids.join(',')}"><div class="k">${esc(p.type)} × ${p.count}${p.grid?' · grade '+p.grid[0]+' × '+p.grid[1]:''}</div><div class="v">Envelope ${fmtN(p.envelope[0])} × ${fmtN(p.envelope[1])} mm · Z mín ${fmtN(p.zMin,3)}<br>Centros X: ${p.centersX.map(v=>fmtN(v)).join('; ')}<br>Centros Y: ${p.centersY.map(v=>fmtN(v)).join('; ')}${p.pitchX?'<br>Passo X '+fmtN(p.pitchX):''}${p.pitchY?' · Passo Y '+fmtN(p.pitchY):''}</div></div>`}
 h+='<h3 class="sec">Elementos</h3>';
 for(const f of g.features)h+=`<div class="feat${selectedFeature===f.id?' sel':''}" data-id="${f.id}"><div class="k">${f.id}. ${esc(f.type)}</div><div class="v">Centro (${fmtN(f.center[0])}; ${fmtN(f.center[1])}) · envelope ${fmtN(f.envelope[0])} × ${fmtN(f.envelope[1])} mm · Z mín ${fmtN(f.zMin,3)} · T${f.tools.join(', T')} · linhas ${f.lines[0]}–${f.lines[1]}${f.innerOpening?'<br>Interno não usinado ~'+fmtN(f.innerOpening[0],1)+' × '+fmtN(f.innerOpening[1],1)+' mm':''}</div></div>`;
 for(const o of g.holes)h+=`<div class="feat${selectedFeature===o.id?' sel':''}" data-id="${o.id}"><div class="k">${o.id}. Furo</div><div class="v">(${fmtN(o.x,3)}; ${fmtN(o.y,3)}) · Ø${o.diameter?fmtN(o.diameter):' não informado'} · Z ${fmtN(o.zMin,3)} · T${o.tool} · linha ${o.line}</div></div>`;
 if(g.features.some(f=>f.innerNote))h=h.replace('<h3 class="sec">Elementos</h3>',`<h3 class="sec">Vazio interno</h3><p class="note">${esc(g.features.find(f=>f.innerNote).innerNote)}</p><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="laserOpen" ${settings.laserOpen?'checked':''}> Tratar o interno das cavidades como já aberto no laser (processo usual)</label><h3 class="sec">Elementos</h3>`);
 el.innerHTML=h;
 const lo=$('laserOpen');if(lo)lo.onchange=e=>{settings.laserOpen=e.target.checked;const t=P.time;buildMaterialFresh();dexDone=0;setTime(t)};
 el.querySelectorAll('.feat[data-id]').forEach(n=>n.onclick=()=>selectFeature(+n.dataset.id));keyActivate(el);
}
function selectFeature(id){
 selectedFeature=selectedFeature===id?null:id;const g=P.geom;const f=g.features.find(x=>x.id===id)||g.holes.find(x=>x.id===id);
 selRange=selectedFeature&&f?(f.lines||[f.line,f.line]):null;
 buildFeatures();renderGeom();
 if(selectedFeature&&f){const c=f.center||[f.x,f.y];W(c[0],c[1],f.zMin/2,view.target);view.radius=Math.max(250,(f.envelope?Math.max(...f.envelope):60)*2.6);gotoLine(selRange[0]-1)}
 draw();
}
function renderToolsTab(){
 const r=P.res;let h='<table class="mini"><thead><tr><th>T</th><th>Ø / raio</th><th>Z mín</th><th>F</th><th>S</th><th>Corte</th></tr></thead><tbody>';
 for(const t of r.summary.tools){const g=settings.tools[t.t];h+=`<tr><td><b>${t.t>=0?'T'+t.t:'—'}</b>${g&&g.name?'<br><small>'+esc(g.name)+'</small>':''}</td><td>${g&&g.diameter?'Ø'+fmtN(g.diameter)+' R'+fmtN(g.tipRadius||0):'não informado'}</td><td>${fmtN(t.zMin,3)}</td><td>${t.feeds.map(v=>fmtN(v,0)).join(', ')||'—'}</td><td>${t.rpm.map(v=>fmtN(v,0)).join(', ')||'—'}</td><td>${fmtN(t.cutLength/1000,1)} m · ${clock(t.feedTimeMin)}</td></tr>`}
 h+='</tbody></table>';
 h+=`<p class="src">Ø e raio: comentário do CAM no programa, quando existe (editável em Ajustes). F efetivo em mm/min. Tempo de corte = comprimento ÷ F programado; rápidos sem tempo porque a velocidade de rápido da máquina não está cadastrada. Montagem sugerida = descida + 10 mm (regra usual, não validação).</p>`;
 h+=`<p class="src">Tempo de corte total estimado: <b>${clock(r.summary.feedTimeMin)}</b> · rápidos: ${fmtN(r.summary.rapidLength/1000,1)} m sem tempo.</p>`;
 $('toolsPanel').innerHTML=h;
}
function renderDiag(){
 const d=P.res.diagnostics;const errors=d.filter(x=>x.severity==='erro').length;$('diagCount').textContent=errors||'';
 const groups=new Map();for(const x of d){const k=x.code+'|'+x.message;if(!groups.has(k))groups.set(k,{...x,lines:[]});groups.get(k).lines.push(x.line)}
 let h=d.length?'':'<p class="note">Nenhum aviso.</p>';
 for(const g of groups.values())h+=`<div class="diag ${g.severity}" data-line="${g.lines[0]}"><b>${esc(g.severity==='erro'?'Não interpretado':g.severity==='aviso'?'Atenção':'Info')}</b> · ${esc(g.message)}<code>Linha ${g.lines.slice(0,8).join(', ')}${g.lines.length>8?' … ('+g.lines.length+')':''}: ${esc(g.text)}</code></div>`;
 h+=`<p class="src">Código não interpretado não gera movimento. Nada aqui é enviado à máquina.</p>`;
 $('diagPanel').innerHTML=h;$('diagPanel').querySelectorAll('.diag').forEach(n=>n.onclick=()=>{gotoLine(+n.dataset.line-1);document.querySelector('.tabs button[data-tab=code]').click()});keyActivate($('diagPanel'));
}

// ---------- ajustes ----------
function renderSettings(){
 const s=settings.stock;const z=settings.zero;
 let h=`<h3 class="sec">Bruto</h3><p class="src">${esc(settings.userStock?'Informado no simulador.':s.source)}</p><div class="field-grid">
  <label>Comprimento X (mm)<input type="number" id="sW" value="${s.w}" min="1" step="0.1"></label>
  <label>Largura Y (mm)<input type="number" id="sH" value="${s.h}" min="1" step="0.1"></label>
  <label>Espessura (mm)<input type="number" id="sT" value="${s.t}" min="0.1" step="0.01"></label></div>
  <h3 class="sec">Zero peça</h3><p class="src">Sugerido: X/Y no centro do bruto, Z no topo. Ajuste se o programa usar outra referência.</p><div class="field-grid">
  <label>Centro do bruto X (mm)<input type="number" id="sCx" value="${s.cx}" step="0.1"></label>
  <label>Centro do bruto Y (mm)<input type="number" id="sCy" value="${s.cy}" step="0.1"></label>
  <label>Topo em Z (mm)<input type="number" id="sTop" value="${z.topZ}" step="0.01"></label></div>
  <h3 class="sec">Ferramentas</h3><table class="mini"><thead><tr><th>T</th><th>Ø</th><th>Raio de ponta</th><th>Origem</th></tr></thead><tbody>`;
 for(const t of P.res.summary.tools){if(t.t<0)continue;const g=settings.tools[t.t]||{};h+=`<tr><td>T${t.t}</td><td><input type="number" data-t="${t.t}" data-k="diameter" value="${g.diameter??''}" min="0" step="0.01" placeholder="?"></td><td><input type="number" data-t="${t.t}" data-k="tipRadius" value="${g.tipRadius??''}" min="0" step="0.01" placeholder="?"></td><td><small>${esc(g.source||'não informado')}</small></td></tr>`}
 h+=`</tbody></table>
  <h3 class="sec">Programa</h3><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="sSkip" ${settings.blockSkip?'checked':''}> Pular blocos com “/” (salto de bloco ligado)</label>
  <p style="margin-top:12px"><button class="btn btn-primary" id="applySettings">Aplicar e recalcular</button></p>
  <p class="src">Máquina: FANUC Series 0i-MF Plus (3 eixos). Cursos, mesa, cone, velocidade de rápido e corretores reais não estão cadastrados; por isso limites e colisão não são verificados.</p>`;
 $('settingsBody').innerHTML=h;
 $('applySettings').onclick=applySettings;
}
function applySettings(){
 const num=id=>parseFloat($(id).value);
 const s={w:num('sW'),h:num('sH'),t:num('sT'),cx:num('sCx'),cy:num('sCy'),source:'informado no simulador'};
 if(![s.w,s.h,s.t,s.cx,s.cy].every(Number.isFinite)||s.w<=0||s.h<=0||s.t<=0){$('settingsMsg').textContent='Confira as medidas do bruto: comprimento, largura e espessura maiores que zero.';return}
 $('settingsMsg').textContent='';
 settings.stock=s;settings.userStock=true;settings.zero.topZ=Number.isFinite(num('sTop'))?num('sTop'):0;
 document.querySelectorAll('#settingsBody input[data-t]').forEach(inp=>{const t=+inp.dataset.t,k=inp.dataset.k;const v=parseFloat(inp.value);settings.tools[t]=settings.tools[t]||{source:'informado no simulador'};if(Number.isFinite(v)){if(settings.tools[t][k]!==v)settings.tools[t].source='informado no simulador';settings.tools[t][k]=v}});
 const skip=$('sSkip').checked;
 if(skip!==settings.blockSkip){settings.blockSkip=skip;const keepStock=settings.stock,keepTools=settings.tools;openProgram(cur);settings.stock=keepStock;settings.userStock=true;settings.tools=keepTools;return}
 toolShapeFor=undefined;busy('Recalculando…');post({type:'infer',tools:settings.tools});
}

// ---------- camadas, exportação ----------
$('layerPath').onchange=e=>{pathAll.visible=pathDone.visible=e.target.checked;draw()};
$('layerMaterial').onchange=e=>{materialMesh.visible=e.target.checked;stockEdges.visible=e.target.checked;draw()};
$('layerFeatures').onchange=e=>{featureGroup.visible=e.target.checked;draw()};
$('layerMachine').onchange=e=>{machineGroup.visible=e.target.checked;draw()};
$('exportGeom').onclick=()=>{
 if(!P.geom)return;const g=P.geom;
 const data={tipo:'geometria reconhecida a partir do programa CNC',aviso:'ESTIMATIVA derivada dos percursos. Não é desenho técnico; o programa não define bruto, sobremetal nem peça final.',
  programa:{arquivo:cur.name,sha256:cur.sha,linhas:P.res.lines.length},gerado:new Date().toISOString(),bruto:settings.stock,zero:settings.zero,ferramentas:settings.tools,
  envelope:g.extent,centradoNoZero:g.centered,elementos:g.features,furos:g.holes,padroes:g.patterns,observacoes:g.notes};
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.download=cur.name.replace(/\.[^.]+$/,'')+'_geometria_estimada.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
};

// ---------- abrir arquivo / arrastar / exemplos ----------
$('fileInput').onchange=e=>{if(e.target.files.length)addFiles([...e.target.files]);e.target.value=''};
let dragDepth=0;
addEventListener('dragenter',e=>{if([...e.dataTransfer.types].includes('Files')){dragDepth++;$('dropOverlay').hidden=false}});
addEventListener('dragleave',()=>{if(--dragDepth<=0){dragDepth=0;$('dropOverlay').hidden=true}});
addEventListener('dragover',e=>e.preventDefault());
addEventListener('drop',e=>{e.preventDefault();dragDepth=0;$('dropOverlay').hidden=true;if(e.dataTransfer.files.length)addFiles([...e.dataTransfer.files])});
async function loadExample(name){
 const ex=SIM_EXAMPLES.find(x=>x.name===name);if(!ex)return;
 const bytes=Uint8Array.from(atob(ex.gz),c=>c.charCodeAt(0));
 const raw=new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
 await addProgram(ex.name,raw,'exemplo OS 10-713 (original)');
}
$('exampleSelect').innerHTML+=SIM_EXAMPLES.map(x=>`<option value="${esc(x.name)}">${esc(x.name)} · ${x.lines.toLocaleString('pt-BR')} linhas</option>`).join('');
$('exampleSelect').onchange=e=>{if(e.target.value)loadExample(e.target.value);e.target.value=''};
$('quickExamples').innerHTML=['O001.TAP','O002.TAP','O003.TAP','O0011.TAP','O0020.TAP'].filter(n=>SIM_EXAMPLES.some(x=>x.name===n)).map(n=>`<button class="btn" data-ex="${n}">Exemplo ${n.replace('.TAP','')}</button>`).join('');
$('quickExamples').querySelectorAll('button').forEach(b=>b.onclick=()=>loadExample(b.dataset.ex));

window.CNCSim={get state(){return {loaded:!!P.res,geom:!!P.geom,idx:P.idx,time:P.time,total:P.total,line:P.res?P.res.points.block[P.idx]+1:null,playing,program:cur&&cur.name,sha:cur&&cur.sha,removed:P.removed,features:P.geom?P.geom.features.length:0,holes:P.geom?P.geom.holes.length:0,patterns:P.geom?P.geom.patterns:[],diagnostics:P.res?P.res.diagnostics.length:0,firstUncertainLine:P.res?P.res.firstUncertainLine:null}},loadExample,setTime:t=>setTime(t),stepBlock,play,pause};

