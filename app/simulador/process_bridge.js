/* Reusa a mesma instância do simulador dentro do Processo; sem cópia de renderer ou registros. */
let embedded=false,requestedProcessTab=null;
const simHome=document.createComment('simulador-origem');SIM.before(simHome);
async function openInProcess(name,tab='sim'){
 if(location.hash!=='#processo')location.hash='#processo';
 if(typeof stopAnimation==='function')stopAnimation();pause();embedded=true;
 document.body.classList.remove('sim-mode');document.body.classList.add('process-cnc-open');SIM.classList.add('sim-embedded');
 document.getElementById('processCncMount').append(SIM);document.getElementById('processCncWorkspace').hidden=false;measureProcessTop();
 document.getElementById('view3DPanel').hidden=true;document.getElementById('drawingPanel').hidden=true;SIM.hidden=false;requestedProcessTab=tab;
 document.querySelectorAll('[data-site-view]').forEach(n=>{if(n.dataset.siteView==='processo')n.setAttribute('aria-current','page');else n.removeAttribute('aria-current')});
 if(cur&&cur.name===name&&P.geom){selectTab(tab,true);requestedProcessTab=null;resize()}else await loadExample(name);
 document.getElementById('processCncWorkspace').scrollIntoView({block:'start'});
}
// Altura do simulador no Processo: a tela menos a barra fixa da OS; tela cheia ocupa a janela toda.
function measureProcessTop(){const bar=document.querySelector('.ds-osbar');document.documentElement.style.setProperty('--pc-top',(bar?bar.offsetHeight:0)+'px')}
function setProcessFull(on){document.body.classList.toggle('sim-fullscreen',on);const b=document.getElementById('processCncFull');b.setAttribute('aria-pressed',String(on));b.textContent=on?'Sair da tela cheia':'Tela cheia';requestAnimationFrame(()=>resize())}
document.getElementById('processCncFull').onclick=()=>setProcessFull(!document.body.classList.contains('sim-fullscreen'));
addEventListener('keydown',e=>{if(e.key==='Escape'&&document.body.classList.contains('sim-fullscreen')&&$('stopCard').hidden)setProcessFull(false)});
addEventListener('resize',()=>{if(embedded)measureProcessTop()});
function closeInProcess(){setTimeout(syncOsBarTarget,0);
 if(!embedded)return;setProcessFull(false);pause();cancelMaintenanceDemo();embedded=false;requestedProcessTab=null;SIM.hidden=true;SIM.classList.remove('sim-embedded');simHome.after(SIM);
 document.getElementById('processCncWorkspace').hidden=true;document.body.classList.remove('process-cnc-open');document.getElementById('view3D').click();
}
document.getElementById('processCncClose').onclick=closeInProcess;
function syncProcessPhase(name){if(embedded&&cur&&(cur.parent||cur).name!==name)closeInProcess()}
function toggleNumbers(on){$('layerNumbers').checked=on;$('toggleNumbers').setAttribute('aria-pressed',String(on));buildCavityMarks(true)}
$('layerNumbers').onchange=e=>toggleNumbers(e.target.checked);$('toggleNumbers').onclick=()=>toggleNumbers(!$('layerNumbers').checked);

// Somente transformação visual da ferramenta: nunca altera P.time, toolPos, material ou bytes do TAP.
let maintenanceDemo=null;
function cancelMaintenanceDemo(){if(!maintenanceDemo)return;setToolShape(maintenanceDemo.tool);toolObj.position.copy(maintenanceDemo.original);toolObj.visible=maintenanceDemo.visible;maintenanceDemo=null;$('maintenanceTag').hidden=true;$('maintenanceDemo').textContent='Animar manutenção';draw()}
function startMaintenanceDemo(){
 if(!toolObj||!P.res)return;pause();const original=toolObj.position.clone(),visible=toolObj.visible,anchor=original.clone(),tool=toolShapeFor;
 if(!visible){const p=P.res.points;const i=p.x.findIndex((x,i)=>Number.isFinite(x)&&Number.isFinite(p.y[i])&&Number.isFinite(p.z[i]));if(i<0)return;W(p.x[i],p.y[i],p.z[i],anchor);setToolShape(p.tool[P.idx]>=0?p.tool[P.idx]:p.tool[i])}
 maintenanceDemo={phase:'subindo',start:performance.now(),original,visible,anchor,tool,offset:[0,0,0],lift:Math.max(settings.stock.t,settings.stock.h*.25),front:settings.stock.h*.4,callback:null};
 toolObj.visible=true;$('maintenanceTag').hidden=false;$('maintenanceDemo').textContent='Voltar da manutenção';requestRender();
}
function returnMaintenanceDemo(callback){if(!maintenanceDemo){if(callback)callback();return}maintenanceDemo.phase='retornando';maintenanceDemo.start=performance.now();maintenanceDemo.from=maintenanceDemo.offset.slice();maintenanceDemo.callback=callback||null;requestRender()}
function animateMaintenance(ts){
 const d=maintenanceDemo;if(!d)return;const t=Math.max(0,(ts-d.start)/1100),smooth=v=>{v=Math.min(1,Math.max(0,v));return v*v*(3-2*v)};
 if(d.phase==='retornando'){
  const f=smooth(t);d.offset=[0,d.from[1],d.from[2]*(1-f)];if(t>=1)d.offset=[0,d.from[1]*(1-smooth(t-1)),0];
  if(t>=2){const callback=d.callback;cancelMaintenanceDemo();if(callback)callback();return}
 }else if(d.phase!=='acesso'){d.offset=[0,d.lift*smooth(t),d.front*smooth(t-1)];d.phase=t>=2?'acesso':t>=1?'avancando':'subindo'}
 toolObj.position.copy(d.anchor);toolObj.position.y+=d.offset[1];toolObj.position.z+=d.offset[2];
}
$('maintenanceDemo').onclick=()=>maintenanceDemo?returnMaintenanceDemo():startMaintenanceDemo();
const continueProgram=$('continue').onclick;$('continue').onclick=()=>maintenanceDemo?returnMaintenanceDemo(continueProgram):continueProgram();
Object.assign(window.CNCSim,{openInProcess,closeInProcess,syncProcessPhase,openLocal,syncOsBar:syncOsBarTarget});
const stateDescriptor=Object.getOwnPropertyDescriptor(window.CNCSim,'state');Object.defineProperty(window.CNCSim,'state',{get(){return {...stateDescriptor.get(),embedded,geometrySource:P.processReference?'processo':'percursos',selectionColor:cavityGroup&&cavityGroup.children.some(n=>n.isMesh)?'#'+cavityGroup.children.find(n=>n.isMesh).material.color.getHexString():null,numberMarks:cavityGroup?cavityGroup.children.filter(n=>n.isSprite).length:0,visualTool:toolShapeFor,maintenanceDemo:maintenanceDemo?maintenanceDemo.phase:null,visualToolOffset:maintenanceDemo?maintenanceDemo.offset:[0,0,0]}}});
