/* Simulador CNC · cena 3D: mesa ilustrativa, material (dexel), percurso, ferramenta e geometria reconhecida.
 * Fragmento concatenado com simulador_ui.js pelo build (mesmo escopo).
 */
// ---------- 3D ----------
let processPartMesh=null;
let scene,camera,renderer,view,root3d,pathAll,pathDone,toolObj,materialMesh,featureGroup,machineGroup,stockEdges,axesGroup;
const tmp=new THREE.Vector3();
function mat(color,metal=.2,rough=.6,extra={}){return new THREE.MeshStandardMaterial(Object.assign({color,metalness:metal,roughness:rough},extra))}
function init3d(){
 scene=new THREE.Scene();scene.background=new THREE.Color('#eef3f7');
 camera=new THREE.PerspectiveCamera(38,1,1,20000);
 // Tela de toque com alta densidade: sem MSAA (a própria densidade suaviza) e no máximo 1,5× de pixels.
 renderer=new THREE.WebGLRenderer({antialias:!(TOUCH&&devicePixelRatio>=2)});renderer.setPixelRatio(PR_MAX);renderer.outputColorSpace=THREE.SRGBColorSpace;
 $('stage').prepend(renderer.domElement);
 scene.add(new THREE.HemisphereLight(0xf8fcff,0x849cad,2.4));const key=new THREE.DirectionalLight(0xffffff,2.2);key.position.set(700,1900,1100);scene.add(key);
 const fill=new THREE.DirectionalLight(0xffffff,.7);fill.position.set(-900,600,-700);scene.add(fill);
 root3d=new THREE.Group();scene.add(root3d);
 view={radius:1600,yaw:.75,pitch:.62,target:new THREE.Vector3(0,-40,0)};
 installThreeInteraction(renderer.domElement,view,draw,{zoomIn:'sim-zoom3DIn',zoomOut:'sim-zoom3DOut'});
 $('viewReset').onclick=()=>{frame();draw()};
 new ResizeObserver(resize).observe($('stage'));resize();
}
function resize(){if(!renderer)return;const s=$('stage');const w=s.clientWidth,h=s.clientHeight;renderer.setSize(w,h,false);camera.aspect=w/Math.max(1,h);camera.updateProjectionMatrix();draw()}
// Um único laço de quadros: relógio, material e desenho no mesmo requestAnimationFrame.
// A câmera (installThreeInteraction) só pede um quadro; nunca abre outro laço.
let frameQueued=false;
function requestRender(){if(frameQueued)return;frameQueued=true;requestAnimationFrame(frameLoop)}
const draw=requestRender;
// Resolução adaptativa (só visual): durante o play, se o quadro passar de ~33 ms, reduz a densidade
// de pixels; parado, volta à nitidez total. Nada muda na geometria nem no material.
const TOUCH=matchMedia('(pointer:coarse)').matches;
const PR_MAX=Math.min(devicePixelRatio||1,TOUCH?1.5:2),PR_MIN=Math.min(PR_MAX,.6);let pr=PR_MAX,frameEma=16,lastFrameTs=0,sharpTimer=0;
function setPixelRatio(v){v=Math.max(PR_MIN,Math.min(PR_MAX,v));if(Math.abs(v-pr)<.01)return;pr=v;renderer.setPixelRatio(pr);const s=$('stage');renderer.setSize(s.clientWidth,s.clientHeight,false)}
function frameLoop(ts){
 frameQueued=false;
 const dtMs=lastFrameTs?ts-lastFrameTs:16;lastFrameTs=ts;
 if(playing){
  frameEma=frameEma*.85+Math.min(dtMs,250)*.15;
  if(frameEma>33){if(pr>PR_MIN)setPixelRatio(pr*.8);else setLod(true);frameEma=24}else if(frameEma<18&&pr<PR_MAX)setPixelRatio(pr*1.1);
  advanceClock(ts);
 }else if(pr<PR_MAX||lodOn){clearTimeout(sharpTimer);sharpTimer=setTimeout(()=>{setPixelRatio(PR_MAX);setLod(false);requestRender()},250)}
 if(maintenanceDemo)animateMaintenance(ts);
 flushTiles();render();
 if(MEASURE)measure(ts,dtMs);
 if(playing||maintenanceDemo&&maintenanceDemo.phase!=='acesso')requestRender();else lastFrameTs=0;
}
// Medição no próprio computador (index.html?medir#simulador): quadros por segundo e tempo de quadro.
const MEASURE=/[?&]medir\b/.test(location.search);let measureBox=null,measureFrames=[],measureAt=0;
function measure(ts,dtMs){
 if(!playing)return;measureFrames.push(dtMs);if(ts-measureAt<1000)return;measureAt=ts;
 const f=measureFrames.splice(0).sort((a,b)=>a-b);if(f.length<2)return;const avg=f.reduce((a,b)=>a+b,0)/f.length;
 if(!measureBox){measureBox=document.createElement('output');measureBox.className='sim-measure';$('stage').append(measureBox)}
 measureBox.textContent=Math.round(1000/avg)+' quadros/s · quadro p95 '+Math.round(f[Math.floor(f.length*.95)])+' ms · resolução '+Math.round(pr*100)+'%'+(lodOn?' · detalhe leve':'');
}
function updateCameraView(){
 const {radius,yaw,pitch,target}=view;
 camera.position.set(target.x+radius*Math.cos(pitch)*Math.sin(yaw),target.y+radius*Math.sin(pitch),target.z+radius*Math.cos(pitch)*Math.cos(yaw));
 camera.lookAt(target);camera.updateMatrixWorld(true);
}
function render(){updateCameraView();renderer.render(scene,camera)}
function frame(){
 const s=settings.stock,stage=$('stage');if(!s||!stage.clientWidth||!stage.clientHeight)return;
 const span=Math.max(s.w,s.h,200);view.radius=span*(cur&&(cur.setup||cur.parent&&cur.parent.setup)?1.6:1.45);view.target.set(s.cx,settings.zero.topZ-s.t/2,-s.cy);view.yaw=.75;view.pitch=.62;
 camera.aspect=stage.clientWidth/stage.clientHeight;camera.updateProjectionMatrix();
 const ref=processGeometryReference()?PROCESS_CONFIG.simulation.outline_mm:null,w=ref?ref.width:s.w,h=ref?ref.depth:s.h;
 // Ajusta o enquadramento por projeção dos limites visuais, independentemente da orientação da tela.
 const corners=[];for(const x of [-w/2,w/2])for(const y of [-s.t,0])for(const z of [-h/2,h/2])corners.push(new THREE.Vector3(s.cx+x,settings.zero.topZ+y,-s.cy+z));
 for(let n=0;n<8;n++){updateCameraView();let extent=0;for(const corner of corners){const q=corner.clone().project(camera);extent=Math.max(extent,Math.abs(q.x),Math.abs(q.y))}if(extent<=.9)break;view.radius*=extent/.9}
 updateCameraView();
}

function disposeObj(o){if(!o)return;o.parent&&o.parent.remove(o);o.traverse(c=>{c.geometry&&c.geometry.dispose();if(c.material){(Array.isArray(c.material)?c.material:[c.material]).forEach(m=>m.dispose())}})}

// Programa da OS: a mesma montagem da vista 3D do Processo (MiniPortalSetup), na etapa que o cadastro liga ao programa.
// Cena do Processo: peça com fundo em y=plateBottom; aqui o topo da peça é o Z0 do programa.
function buildProcessSetup(setup){
 const cfg=PROCESS_CONFIG;const g=new THREE.Group();g.name='setup-do-processo';
 const S=MiniPortalSetup.build(g,cfg,{shadows:false});
 const onCalcos=setup.kind==='calcos',inside=setup.inside;const plateBottom=onCalcos?cfg.simulation.support_top_y:cfg.simulation.table_top_y;const top=plateBottom+cfg.simulation.part_mm.thickness;
 S.supports.visible=onCalcos;S.clamps.visible=!onCalcos&&!inside;S.strapClamps.visible=onCalcos&&!inside;S.innerClamps.visible=inside;
 const studLength=top+40-cfg.simulation.table_top_y;S.innerClamps.children.forEach(c=>{c.position.y=top;const stud=c.getObjectByName('inner-stud');stud.scale.y=studLength;stud.position.y=40-studLength/2});
 // Cabeçote e carro fixos da ilustração saem: aqui o cabeçote acompanha a ferramenta.
 S.machine.children.filter(m=>m.name==='machine-head'||m.name==='machine-carriage').forEach(m=>m.visible=false);
 g.position.y=settings.zero.topZ-top;g.userData={setup,plateBottom,top};return g;
}
// Sem programa da OS: mesa e pórtico ilustrativos (Mini Portal); dimensões físicas não cadastradas.
function buildMachine(){
 disposeObj(machineGroup);
 const setup=cur&&(cur.setup||(cur.parent&&cur.parent.setup));
 // Máquina de destino diferente da origem: mesa do cadastro dela (quando houver), nunca o setup da outra máquina.
 const tgt=typeof targetMachine==='function'?targetMachine():null,org=typeof tmOriginId==='function'?tmOriginId(tmRoot()):null,other=!!(tgt&&org&&tgt.id!==org),tb=other?tmTable(tgt):null;
 if(setup&&!other&&typeof MiniPortalSetup!=='undefined'){machineGroup=buildProcessSetup(setup);machineGroup.visible=$('layerMachine').checked;root3d.add(machineGroup);return}
 machineGroup=new THREE.Group();machineGroup.name=other?'maquina-'+tgt.id+(tb?'':'-ilustrativa'):'mini-portal-ilustrativa';
 const s=settings.stock;const metal=mat(0x8094a3,.55,.5),steel=mat(0x526878,.65,.4),dark=mat(0x455661,.55,.5),caseMat=mat(0xe5e9e8,.05,.7);
 const tw=Math.max(tb?tb.x:1840,s.w+400),td=Math.max(tb?tb.y:1060,s.h+300);const top=-s.t; // mesa sob o bruto (calços não cadastrados)
 const box=(w,h,d,x,y,z,m)=>{const b=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),m);b.position.set(x,y,z);machineGroup.add(b);return b};
 box(tw,85,td,0,top-42.5,0,metal);box(tw*.9,130,td*.87,0,top-85-65,0,dark);
 for(let z=-td/2+100;z<=td/2-100;z+=108)box(tw,2,10,0,top+1,z,steel);
 const back=-td/2-120;box(180,1130,230,-tw/2-40,top+380,back,caseMat);box(180,1130,230,tw/2+40,top+380,back,caseMat);box(tw+260,210,230,0,top+880,back,caseMat);
 // 1 mm abaixo do fundo do bruto: evita cintilação onde o corte atravessa a peça (fundo = mesa).
 machineGroup.position.y=-1;machineGroup.visible=$('layerMachine').checked;root3d.add(machineGroup);
}

// ---------- material (dexel) ----------
// O dexel vive no Worker (material_engine.js); aqui fica só o espelho para desenhar.
// A malha é dividida em blocos de TILE×TILE células: cada atualização recalcula posição, normal
// e cor só nos blocos alterados e envia à GPU só esses blocos.
const TILE=64;
const M={gen:0,ready:false,done:0,want:0,inflight:false,tiles:[],dirtyTiles:new Set(),walls:null,removed:0,hits:[]};
const C_RAW=new THREE.Color('#4a86c5'),C_CUT=new THREE.Color('#c3cfd8'),C_THRU=new THREE.Color('#33414c'); // peça azul como no Processo; usinado em aço claro
let matMaterial=null;
function buildMaterial(){
 disposeObj(materialMesh);disposeObj(stockEdges);
 const s=settings.stock;const span=Math.max(s.w,s.h);const cell=Math.max(1,span/600);
 const nx=Math.max(2,Math.ceil(s.w/cell)),ny=Math.max(2,Math.ceil(s.h/cell));
 const x0=s.cx-nx*cell/2,y0=s.cy-ny*cell/2; // células quadradas; a grade cobre o bruto (sobra < 1 célula)
 Object.assign(M,{gen:M.gen+1,ready:false,done:0,want:0,inflight:false,x0,y0,cell,nx,ny,removed:0,hits:[],
  top:new Float32Array(nx*ny).fill(settings.zero.topZ),bottom:new Float32Array(nx*ny).fill(settings.zero.topZ-s.t),touch:new Uint8Array(nx*ny)});
 carveLaser();
 materialMesh=new THREE.Group();materialMesh.name='material-estimado';
 matMaterial=mat(0xffffff,0,.72,{vertexColors:true,side:THREE.DoubleSide});
 M.tiles=[];M.dirtyTiles.clear();lodOn=false;
 const tx=Math.ceil((nx-1)/TILE),ty=Math.ceil((ny-1)/TILE);M.tx=tx;M.ty=ty;
 for(let b=0;b<ty;b++)for(let a=0;a<tx;a++){
  const i0=a*TILE,j0=b*TILE,i1=Math.min(nx-1,i0+TILE),j1=Math.min(ny-1,j0+TILE);const w=i1-i0+1,h=j1-j0+1;
  const g=new THREE.BufferGeometry();const pos=new Float32Array(w*h*3);
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){const v=(j*w+i)*3;pos[v]=x0+(i0+i+.5)*cell;pos[v+2]=-(y0+(j0+j+.5)*cell)}
  g.setAttribute('position',new THREE.BufferAttribute(pos,3));g.setAttribute('normal',new THREE.BufferAttribute(new Float32Array(w*h*3),3));g.setAttribute('color',new THREE.BufferAttribute(new Float32Array(w*h*3),3));
  const idx=new (w*h>65535?Uint32Array:Uint16Array)((w-1)*(h-1)*6);let q=0;
  for(let j=0;j<h-1;j++)for(let i=0;i<w-1;i++){const p0=j*w+i,p1=p0+1,p2=p0+w,p3=p2+1;idx[q++]=p0;idx[q++]=p1;idx[q++]=p2;idx[q++]=p1;idx[q++]=p3;idx[q++]=p2} // frente para cima (antes a face de cima era desenhada de costas e escurecia)
  const full=new THREE.BufferAttribute(idx,1);g.setIndex(full);
  // nível de detalhe só visual (play pesado): uma célula a cada duas, bordas do bloco mantidas
  const cols=[],rows=[];for(let i=0;i<w;i+=2)cols.push(i);if(cols[cols.length-1]!==w-1)cols.push(w-1);for(let j=0;j<h;j+=2)rows.push(j);if(rows[rows.length-1]!==h-1)rows.push(h-1);
  const li=new (w*h>65535?Uint32Array:Uint16Array)((cols.length-1)*(rows.length-1)*6);q=0;
  for(let b2=0;b2<rows.length-1;b2++)for(let a2=0;a2<cols.length-1;a2++){const p0=rows[b2]*w+cols[a2],p1=rows[b2]*w+cols[a2+1],p2=rows[b2+1]*w+cols[a2],p3=rows[b2+1]*w+cols[a2+1];li[q++]=p0;li[q++]=p1;li[q++]=p2;li[q++]=p1;li[q++]=p3;li[q++]=p2}
  const m=new THREE.Mesh(g,matMaterial);m.userData={i0,j0,w,h,full,lod:new THREE.BufferAttribute(li,1)};materialMesh.add(m);M.tiles.push(m);M.dirtyTiles.add(M.tiles.length-1);
 }
 // paredes laterais: anel do contorno (topo e fundo)
 const ring=[];for(let i=0;i<nx;i++)ring.push(i);for(let j=1;j<ny;j++)ring.push(j*nx+nx-1);for(let i=nx-2;i>=0;i--)ring.push((ny-1)*nx+i);for(let j=ny-2;j>0;j--)ring.push(j*nx);
 const wg=new THREE.BufferGeometry();const wp=new Float32Array(ring.length*6),wc=new Float32Array(ring.length*6);
 ring.forEach((k,r)=>{const i=k%nx,j=(k-i)/nx;const x=x0+(i+.5)*cell,z=-(y0+(j+.5)*cell);wp.set([x,M.top[k],z,x,M.bottom[k],z],r*6);C_RAW.toArray(wc,r*6);C_RAW.toArray(wc,r*6+3)});
 const wi=[];for(let r=0;r<ring.length;r++){const a=2*r,b=2*((r+1)%ring.length);wi.push(a,a+1,b,b,a+1,b+1)}
 wg.setAttribute('position',new THREE.BufferAttribute(wp,3));wg.setAttribute('color',new THREE.BufferAttribute(wc,3));wg.setIndex(wi);wg.computeVertexNormals();
 M.walls=new THREE.Mesh(wg,matMaterial);M.walls.userData={ring,dirty:false};materialMesh.add(M.walls);
 materialMesh.visible=$('layerMaterial').checked;root3d.add(materialMesh);
 const eg=new THREE.BoxGeometry(s.w,s.t,s.h);stockEdges=new THREE.LineSegments(new THREE.EdgesGeometry(eg),new THREE.LineBasicMaterial({color:0x526571}));eg.dispose();
 stockEdges.position.set(s.cx,settings.zero.topZ-s.t/2,-s.cy);stockEdges.visible=$('layerMaterial').checked;root3d.add(stockEdges);
 flushTiles();
 buildProcessPart();
 M.prior=null;const prior=priorOf();
 post({type:'mat-init',gen:M.gen,grid:{x0,y0,cell,nx,ny},top:M.top.slice(),bottom:M.bottom.slice(),tools:settings.tools,prior:prior.map(x=>({key:x.sha||x.name+':'+x.bytes.length,name:x.name,bytes:x.bytes.slice().buffer}))});
}
// O007 representa os cantos de uma peça já aberta. Reutiliza os mesmos contornos do Processo;
// o dexel e a interpretação continuam disponíveis, separados da referência visual cadastrada.
function processGeometryReference(){const setup=cur&&(cur.setup||cur.parent&&cur.parent.setup);return !!(setup&&setup.program==='O007.TAP'&&typeof DATA!=='undefined'&&DATA.contours.length===12)}
function buildProcessPart(){
 disposeObj(processPartMesh);processPartMesh=null;P.processReference=processGeometryReference();
 if(P.processReference){
  const shape=new THREE.Shape(),o=PROCESS_CONFIG.simulation.outline_mm,w=o.width/2,h=o.depth/2;
  shape.moveTo(-w,-h);shape.lineTo(w,-h);shape.lineTo(w,h);shape.lineTo(-w,h);shape.closePath();
  for(const points of DATA.contours){const hole=new THREE.Path();points.forEach((p,i)=>i?hole.lineTo(p[0],p[1]):hole.moveTo(p[0],p[1]));hole.closePath();shape.holes.push(hole)}
  const geometry=new THREE.ExtrudeGeometry(shape,{depth:PROCESS_CONFIG.simulation.part_mm.thickness,bevelEnabled:false,curveSegments:8});
  processPartMesh=new THREE.Mesh(geometry,mat(0x3978b4,0,.72));processPartMesh.rotation.x=-Math.PI/2;processPartMesh.position.y=settings.zero.topZ-PROCESS_CONFIG.simulation.part_mm.thickness;processPartMesh.name='peca-do-processo';processPartMesh.userData.cavities=shape.holes.length;root3d.add(processPartMesh);
 }
 syncMaterialVisibility();
}
function syncMaterialVisibility(){const visible=$('layerMaterial').checked;if(materialMesh)materialMesh.visible=visible&&!P.processReference;if(stockEdges)stockEdges.visible=visible&&!P.processReference;if(processPartMesh)processPartMesh.visible=visible}
// Vazio interno das cavidades em contorno: tratado como já aberto no laser (processo usual informado), editável.
function carveLaser(){
 const g=P.geom;if(!settings.laserOpen||!g||!g.islandOwner)return;const G=g.grid;const ids=new Set(g.features.filter(f=>f.type==='Cavidade (contorno)').map(f=>f.id));if(!ids.size)return;
 for(let j=0;j<M.ny;j++)for(let i=0;i<M.nx;i++){const x=M.x0+(i+.5)*M.cell,y=M.y0+(j+.5)*M.cell;const gi=Math.floor((x-G.x0)/G.cell),gj=Math.floor((y-G.y0)/G.cell);if(gi<0||gj<0||gi>=G.nx||gj>=G.ny)continue;const o=g.islandOwner[gj*G.nx+gi];if(o&&ids.has(o)){const k=j*M.nx+i;M.top[k]=M.bottom[k]}}
}
// Pede ao Worker o material até o ponto `target`. Só um pedido em voo; o mais recente vence.
function requestMaterial(target,budget){
 M.want=target;M.budget=budget||0;if(M.inflight||!M.ready)return;if(M.want!==M.done)sendMaterial();
}
function sendMaterial(){M.inflight=true;post({type:'mat-to',gen:M.gen,target:M.want,budget:M.budget})}
function onMaterial(m){
 if(m.gen!==M.gen)return;
 if(m.type==='mat-prior'){M.top.set(m.top);M.touch.set(m.touch);M.prior=m.info;for(let k=0;k<M.tiles.length;k++)M.dirtyTiles.add(k);if(M.walls)M.walls.userData.dirty=true;flushTiles();requestRender();updateModes();return}
 if(m.type==='mat-ready'){M.ready=true;if(M.want!==M.done)sendMaterial();else resolveIdle();return}
 const hitsChanged=(M.hits||[]).length!==m.hits.length||M.hits[0]!==m.hits[0];
 M.inflight=false;M.done=m.done;M.removed=m.removed;M.hits=m.hits;M.swept=m.swept;if(hitsChanged&&P.res)updateModes(); // aviso de rápido no material acompanha o material
 if(m.region)applyRegion(m.region);
 if(M.done!==M.want)sendMaterial();else resolveIdle();
 requestRender();
}
let lodOn=false;
// No nível leve também some o percurso futuro (tênue); o executado e o material continuam.
function setLod(on){if(on===lodOn)return;lodOn=on;for(const m of M.tiles)m.geometry.setIndex(on?m.userData.lod:m.userData.full);if(pathAll)pathAll.visible=!on&&$('layerPath').checked}
function materialIdle(){return M.ready&&!M.inflight&&M.done===M.want}
function resolveIdle(){if(materialIdle()&&M.idle){const f=M.idle;M.idle=null;f.forEach(x=>x())}}
function whenMaterialIdle(){return new Promise(r=>{if(materialIdle())r();else(M.idle=M.idle||[]).push(r)})}
function applyRegion(r){
 const {i0,i1,j0,j1}=r;const w=i1-i0+1;
 for(let j=j0;j<=j1;j++){const s=j*M.nx+i0;M.top.set(r.top.subarray((j-j0)*w,(j-j0+1)*w),s);M.touch.set(r.touch.subarray((j-j0)*w,(j-j0+1)*w),s)}
 // vizinhos entram porque a normal usa as células ao lado
 const a0=Math.max(0,Math.floor((i0-1)/TILE)),a1=Math.min(M.tx-1,Math.floor((i1+1)/TILE)),b0=Math.max(0,Math.floor((j0-1)/TILE)),b1=Math.min(M.ty-1,Math.floor((j1+1)/TILE));
 for(let b=b0;b<=b1;b++)for(let a=a0;a<=a1;a++)M.dirtyTiles.add(b*M.tx+a);
 if(i0===0||j0===0||i1===M.nx-1||j1===M.ny-1)M.walls.userData.dirty=true;
}
// Atualiza só os blocos alterados: altura, normal analítica (diferenças centrais) e cor.
function flushTiles(){
 if(!M.dirtyTiles.size&&!(M.walls&&M.walls.userData.dirty))return;
 const {nx,ny,cell,top,bottom,touch}=M;
 for(const t of M.dirtyTiles){
  const m=M.tiles[t];const {i0,j0,w,h}=m.userData;const g=m.geometry;const pos=g.attributes.position.array,nor=g.attributes.normal.array,col=g.attributes.color.array;
  for(let j=0;j<h;j++){const gj=j0+j;const jd=gj>0?gj-1:gj,ju=gj<ny-1?gj+1:gj;
   for(let i=0;i<w;i++){const gi=i0+i;const k=gj*nx+gi;const v=(j*w+i)*3;const z=top[k];pos[v+1]=z;
    const il=gi>0?gi-1:gi,ir=gi<nx-1?gi+1:gi;
    const hx=(top[gj*nx+ir]-top[gj*nx+il])/((ir-il)*cell||1),hy=(top[ju*nx+gi]-top[jd*nx+gi])/((ju-jd)*cell||1);
    const L=1/Math.sqrt(hx*hx+hy*hy+1);nor[v]=-hx*L;nor[v+1]=L;nor[v+2]=hy*L;
    const c=z<=bottom[k]+0.01?C_THRU:touch[k]?C_CUT:C_RAW;col[v]=c.r;col[v+1]=c.g;col[v+2]=c.b}}
  g.attributes.position.needsUpdate=g.attributes.normal.needsUpdate=g.attributes.color.needsUpdate=true;g.computeBoundingSphere();
 }
 M.dirtyTiles.clear();
 const W_=M.walls;if(W_&&W_.userData.dirty){W_.userData.dirty=false;const wp=W_.geometry.attributes.position.array;W_.userData.ring.forEach((k,r)=>{wp[r*6+1]=top[k]});W_.geometry.attributes.position.needsUpdate=true;W_.geometry.computeVertexNormals()}
}

// ---------- percurso ----------
function buildPath(){
 disposeObj(pathAll);disposeObj(pathDone);
 const p=P.res.points;const n=p.x.length;const pos=[],col=[];P.segOfPoint=new Int32Array(n);let s=0;
 const cCut=new THREE.Color('#225faa'),cRapid=new THREE.Color('#d29138'),cArc=new THREE.Color('#1f7a4d'),cFin=new THREE.Color('#0d9488');
 // Faceamento com acabamento: cortes do último passe em verde-água (desbaste fica no azul de corte).
 let finLine=-1;if(cur&&cur.facing&&cur.facing.finish){const L=new TextDecoder('latin1').decode(cur.bytes).split(/\r\n|\r|\n/);finLine=L.findIndex(l=>/^\(PASSE \d+ DE \d+ .*ACABAMENTO/.test(l))}
 for(let i=1;i<n;i++){
  P.segOfPoint[i]=s;
  if(!(Number.isFinite(p.x[i-1])&&Number.isFinite(p.y[i-1])&&Number.isFinite(p.z[i-1])&&Number.isFinite(p.x[i])&&Number.isFinite(p.y[i])&&Number.isFinite(p.z[i])))continue;
  W(p.x[i-1],p.y[i-1],p.z[i-1],tmp);pos.push(tmp.x,tmp.y,tmp.z);W(p.x[i],p.y[i],p.z[i],tmp);pos.push(tmp.x,tmp.y,tmp.z);
  const k=p.kind[i];const c=k===0||k===3?cRapid:finLine>=0&&p.block[i]>=finLine?cFin:k===2?cArc:cCut;col.push(c.r,c.g,c.b,c.r,c.g,c.b);s++;
  P.segOfPoint[i]=s;
 }
 // Executado e futuro usam o mesmo buffer: cada segmento é desenhado uma única vez (faixas complementares).
 const posA=new THREE.Float32BufferAttribute(pos,3),colA=new THREE.Float32BufferAttribute(col,3);P.pathVerts=pos.length/3;
 const mk=(opacity)=>{const g=new THREE.BufferGeometry();g.setAttribute('position',posA);g.setAttribute('color',colA);const l=new THREE.LineSegments(g,new THREE.LineBasicMaterial({vertexColors:true,transparent:opacity<1,opacity,depthWrite:opacity>=1}));l.frustumCulled=false;return l};
 pathAll=mk(.18);pathDone=mk(.85);pathDone.renderOrder=2;pathDone.geometry.setDrawRange(0,0);
 pathAll.visible=pathDone.visible=$('layerPath').checked;root3d.add(pathAll,pathDone);
}
function buildTool(){
 disposeObj(toolObj);toolObj=new THREE.Group();toolObj.name='ferramenta';
 root3d.add(toolObj);setToolShape(null);
}
let toolShapeFor=undefined,toolSpin=null;
// Insertos cadastrados no Processo (ex.: T3 = cabeçote Ø32 R3 com 3 insertos, Gustavo 11/12/2026).
function toolInserts(t){const c=typeof PROCESS_CONFIG!=='undefined'&&PROCESS_CONFIG.tool_inserts;return c&&c[t]?c[t]:null}
function setToolShape(t){
 if(toolShapeFor===t)return;toolShapeFor=t;
 while(toolObj.children.length)disposeObj(toolObj.children[0]);
 const g=CNCGeometry.toolGeom(settings.tools,t);
 const zMin=P.res?.summary.tools.find(x=>x.t===t)?.zMin;
 // Comprimento exposto mostrado = descida programada + 10 mm (regra usual de montagem; sugestão, não medida).
 const L=Math.max(30,(Number.isFinite(zMin)?Math.abs(Math.min(0,zMin)):20)+10);
 const steel=mat(0x8796a1,.7,.32),dark=mat(0x34424d,.6,.4),gold=mat(0xd6a24c,.7,.32),carbide=mat(0x23292e,.35,.45),housing=mat(0xe8ecef,.08,.6),blueTrim=mat(0x0066b3,.3,.5);
 toolSpin=new THREE.Group();toolSpin.name='corpo-da-ferramenta';toolObj.add(toolSpin);
 const add=(geo,m,y,parent=toolObj)=>{const o=new THREE.Mesh(geo,m);o.position.y=y;parent.add(o);return o};
 const ins=toolInserts(t);let R=6;
 if(g.known){
  R=g.R;
  if(ins&&ins.inserts){
   // Cabeçote de insertos: corpo de aço e os insertos na ponta (quantidade cadastrada; forma ilustrativa).
   add(new THREE.CylinderGeometry(R*.8,R*.8,L,36),steel,L/2,toolSpin);
   for(let k=0;k<ins.inserts;k++){const a=k/ins.inserts*Math.PI*2;const pl=new THREE.Mesh(new THREE.BoxGeometry(R*.42,Math.max(4,R*.28),Math.max(2.5,R*.16)),carbide);
    pl.position.set(Math.cos(a)*R*.72,Math.max(2,R*.14),Math.sin(a)*R*.72);pl.rotation.y=-a+Math.PI/2;toolSpin.add(pl)}
  }else{
   // Fresa: região de corte dourada e haste de aço (corte útil não cadastrado: altura só ilustrativa).
   const cut=Math.min(L,Math.max(R*2.5,20));add(new THREE.CylinderGeometry(R,R,cut,32),gold,cut/2,toolSpin);
   if(L>cut)add(new THREE.CylinderGeometry(R*.92,R*.92,L-cut,32),steel,cut+(L-cut)/2,toolSpin);
   for(let f=0;f<3;f++){const pts=[];for(let i=0;i<=24;i++){const an=f*Math.PI*2/3+i/24*Math.PI*1.2;pts.push(new THREE.Vector3(Math.cos(an)*(R+.2),i/24*cut,Math.sin(an)*(R+.2)))}toolSpin.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),new THREE.LineBasicMaterial({color:0x6c532e})))}
  }
 }else{
  const cone=new THREE.Mesh(new THREE.ConeGeometry(6,30,20),gold);cone.rotation.x=Math.PI;cone.position.y=15;toolObj.add(cone);
 }
 // Porta-ferramenta, nariz do eixo e cabeçote: ilustrativos (dimensões da máquina não cadastradas).
 const hr=Math.max(R*1.15,24);
 add(new THREE.CylinderGeometry(hr,hr,26,32),dark,L+13);
 add(new THREE.CylinderGeometry(34,hr,46,32),dark,L+26+23);
 add(new THREE.CylinderGeometry(46,46,12,32),blueTrim,L+72+6);
 add(new THREE.CylinderGeometry(62,62,90,40),steel,L+84+45);
 housing.transparent=true;housing.opacity=.82;housing.depthWrite=false;
 const head=new THREE.Mesh(new THREE.BoxGeometry(170,240,190),housing);head.position.y=L+174+120;head.renderOrder=1;toolObj.add(head);
 const edge=new THREE.LineSegments(new THREE.EdgesGeometry(head.geometry),new THREE.LineBasicMaterial({color:0xb4c0c9}));edge.position.copy(head.position);toolObj.add(edge);
}

// ---------- geometria reconhecida ----------
let selectedFeature=null;
function buildFeatures(){
 disposeObj(featureGroup);featureGroup=new THREE.Group();featureGroup.name='geometria-reconhecida';
 const g=P.geom;if(!g||g.empty){root3d.add(featureGroup);return}
 const top=settings.zero.topZ+0.6;
 for(const f of g.features){
  const [x0,y0,x1,y1]=f.bbox;const pts=[[x0,y0],[x1,y0],[x1,y1],[x0,y1],[x0,y0]].map(([x,y])=>W(x,y,top,new THREE.Vector3()));
  const sel=selectedFeature===f.id;
  const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),new THREE.LineBasicMaterial({color:sel?0xd97b10:0x00aeef,transparent:!sel,opacity:sel?1:.35,depthTest:sel?false:true}));line.renderOrder=3;featureGroup.add(line);
  if(sel){const d=new THREE.Line(new THREE.BufferGeometry().setFromPoints([[x0,y0],[x1,y0],[x1,y1],[x0,y1],[x0,y0]].map(([x,y])=>W(x,y,f.zMin,new THREE.Vector3()))),new THREE.LineBasicMaterial({color:0xd97b10,depthTest:false}));d.renderOrder=3;featureGroup.add(d)}
 }
 for(const h of g.holes){
  const r=(h.diameter||4)/2;const pts=[];for(let a=0;a<=32;a++){const t=a/32*Math.PI*2;pts.push(W(h.x+r*Math.cos(t),h.y+r*Math.sin(t),top,new THREE.Vector3()))}
  const l=new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),new THREE.LineBasicMaterial({color:selectedFeature===h.id?0xd97b10:0x00aeef,depthTest:false}));l.renderOrder=3;featureGroup.add(l);
 }
 featureGroup.visible=$('layerFeatures').checked;root3d.add(featureGroup);
}
function buildAxes(){
 disposeObj(axesGroup);axesGroup=new THREE.Group();const L=Math.max(60,Math.min(160,settings.stock.w*.08));
 [[1,0,0,0xc0392b],[0,1,0,0x1f7a4d],[0,0,1,0x1d5fbf]].forEach(([x,y,z,c])=>{const a=new THREE.Vector3(),b=new THREE.Vector3();W(0,0,settings.zero.topZ+.5,a);W(x*L,y*L,settings.zero.topZ+.5+z*L,b);const l=new THREE.Line(new THREE.BufferGeometry().setFromPoints([a,b]),new THREE.LineBasicMaterial({color:c,depthTest:false}));l.renderOrder=4;axesGroup.add(l)});
 root3d.add(axesGroup);
}

