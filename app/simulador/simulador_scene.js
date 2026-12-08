/* Simulador CNC · cena 3D: mesa ilustrativa, material (dexel), percurso, ferramenta e geometria reconhecida.
 * Fragmento concatenado com simulador_ui.js pelo build (mesmo escopo).
 */
// ---------- 3D ----------
let scene,camera,renderer,view,root3d,pathAll,pathDone,toolObj,materialMesh,featureGroup,machineGroup,stockEdges,axesGroup;
const tmp=new THREE.Vector3();
function mat(color,metal=.2,rough=.6,extra={}){return new THREE.MeshStandardMaterial(Object.assign({color,metalness:metal,roughness:rough},extra))}
function init3d(){
 scene=new THREE.Scene();scene.background=new THREE.Color('#e6edf2');
 camera=new THREE.PerspectiveCamera(38,1,1,20000);
 renderer=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.outputColorSpace=THREE.SRGBColorSpace;
 $('stage').prepend(renderer.domElement);
 scene.add(new THREE.HemisphereLight(0xf8fcff,0x849cad,2.4));const key=new THREE.DirectionalLight(0xffffff,2.2);key.position.set(700,1900,1100);scene.add(key);
 const fill=new THREE.DirectionalLight(0xffffff,.7);fill.position.set(-900,600,-700);scene.add(fill);
 root3d=new THREE.Group();scene.add(root3d);
 view={radius:1600,yaw:.75,pitch:.62,target:new THREE.Vector3(0,-40,0)};
 installThreeInteraction(renderer.domElement,view,draw);
 $('viewReset').onclick=()=>{frame();draw()};
 new ResizeObserver(resize).observe($('stage'));resize();
}
function resize(){if(!renderer)return;const s=$('stage');const w=s.clientWidth,h=s.clientHeight;renderer.setSize(w,h,false);camera.aspect=w/Math.max(1,h);camera.updateProjectionMatrix();draw()}
let drawQueued=false;
function draw(){if(drawQueued)return;drawQueued=true;requestAnimationFrame(()=>{drawQueued=false;render()})}
function render(){
 const {radius,yaw,pitch,target}=view;
 camera.position.set(target.x+radius*Math.cos(pitch)*Math.sin(yaw),target.y+radius*Math.sin(pitch),target.z+radius*Math.cos(pitch)*Math.cos(yaw));
 camera.lookAt(target);renderer.render(scene,camera);
}
function frame(){
 const s=settings.stock;if(!s)return;
 const span=Math.max(s.w,s.h,200);view.radius=span*1.45;view.target.set(s.cx+settings.zero.dx*0,-s.t/2,-s.cy);view.yaw=.75;view.pitch=.62;
}
function disposeObj(o){if(!o)return;o.parent&&o.parent.remove(o);o.traverse(c=>{c.geometry&&c.geometry.dispose();if(c.material){(Array.isArray(c.material)?c.material:[c.material]).forEach(m=>m.dispose())}})}

// Mesa e pórtico ilustrativos do 3D da jornada (Mini Portal); dimensões físicas não cadastradas.
function buildMachine(){
 disposeObj(machineGroup);machineGroup=new THREE.Group();machineGroup.name='mini-portal-ilustrativa';
 const s=settings.stock;const metal=mat(0x8094a3,.55,.5),steel=mat(0x526878,.65,.4),dark=mat(0x455661,.55,.5),caseMat=mat(0xe5e9e8,.05,.7);
 const tw=Math.max(1840,s.w+400),td=Math.max(1060,s.h+300);const top=-s.t; // mesa sob o bruto (calços não cadastrados)
 const box=(w,h,d,x,y,z,m)=>{const b=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),m);b.position.set(x,y,z);machineGroup.add(b);return b};
 box(tw,85,td,0,top-42.5,0,metal);box(tw*.9,130,td*.87,0,top-85-65,0,dark);
 for(let z=-td/2+100;z<=td/2-100;z+=108)box(tw,2,10,0,top+1,z,steel);
 const back=-td/2-120;box(180,1130,230,-tw/2-40,top+380,back,caseMat);box(180,1130,230,tw/2+40,top+380,back,caseMat);box(tw+260,210,230,0,top+880,back,caseMat);
 machineGroup.visible=$('layerMachine').checked;root3d.add(machineGroup);
}

// ---------- material (dexel) ----------
let dex=null,dexDone=0,matGeo=null,matColors=null;
const C_RAW=new THREE.Color('#8e9ba5'),C_CUT=new THREE.Color('#c9d6df'),C_THRU=new THREE.Color('#3c4a55');
function buildMaterial(){
 disposeObj(materialMesh);disposeObj(stockEdges);
 const s=settings.stock;const span=Math.max(s.w,s.h);const cell=Math.max(1,span/600);
 const nx=Math.max(2,Math.ceil(s.w/cell)),ny=Math.max(2,Math.ceil(s.h/cell));
 const x0=s.cx-nx*cell/2,y0=s.cy-ny*cell/2; // células quadradas; a grade cobre o bruto (sobra < 1 célula)
 dex=new CNCGeometry.Dexel(x0,y0,cell,nx,ny,settings.zero.topZ,settings.zero.topZ-s.t);
 const nv=nx*ny;const pos=new Float32Array((nv+4*(nx+ny))*3*2);
 // superfície do topo
 const idx=[];for(let j=0;j<ny-1;j++)for(let i=0;i<nx-1;i++){const a=j*nx+i,b=a+1,c=a+nx,d=c+1;idx.push(a,c,b,b,c,d)}
 // paredes: anel de vértices do contorno (topo e fundo)
 const ring=[];for(let i=0;i<nx;i++)ring.push(i);for(let j=1;j<ny;j++)ring.push(j*nx+nx-1);for(let i=nx-2;i>=0;i--)ring.push((ny-1)*nx+i);for(let j=ny-2;j>0;j--)ring.push(j*nx);
 const wallBase=nv;for(let k=0;k<ring.length;k++){const a=wallBase+2*k,b=wallBase+2*((k+1)%ring.length);idx.push(a,a+1,b,b,a+1,b+1)}
 matGeo=new THREE.BufferGeometry();
 const positions=new Float32Array((nv+2*ring.length)*3);matColors=new Float32Array((nv+2*ring.length)*3);
 matGeo.setAttribute('position',new THREE.BufferAttribute(positions,3));matGeo.setAttribute('color',new THREE.BufferAttribute(matColors,3));matGeo.setIndex(idx);
 matGeo.userData={nx,ny,ring,wallBase};
 for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){const k=j*nx+i;W(x0+(i+.5)*dex.cell,y0+(j+.5)*dex.cell,dex.top[k],tmp);positions.set([tmp.x,tmp.y,tmp.z],k*3);C_RAW.toArray(matColors,k*3)}
 ring.forEach((k,r)=>{const i=k%nx,j=(k-i)/nx;W(x0+(i+.5)*dex.cell,y0+(j+.5)*dex.cell,dex.top[k],tmp);positions.set([tmp.x,tmp.y,tmp.z],(wallBase+2*r)*3);W(x0+(i+.5)*dex.cell,y0+(j+.5)*dex.cell,dex.bottom[k],tmp);positions.set([tmp.x,tmp.y,tmp.z],(wallBase+2*r+1)*3);C_RAW.toArray(matColors,(wallBase+2*r)*3);C_RAW.toArray(matColors,(wallBase+2*r+1)*3)});
 matGeo.computeVertexNormals();
 materialMesh=new THREE.Mesh(matGeo,mat(0xffffff,.35,.45,{vertexColors:true,side:THREE.DoubleSide,flatShading:false}));materialMesh.name='material-estimado';
 materialMesh.visible=$('layerMaterial').checked;root3d.add(materialMesh);
 const eg=new THREE.BoxGeometry(s.w,s.t,s.h);stockEdges=new THREE.LineSegments(new THREE.EdgesGeometry(eg),new THREE.LineBasicMaterial({color:0x526571}));eg.dispose();
 stockEdges.position.set(s.cx,settings.zero.topZ-s.t/2,-s.cy);root3d.add(stockEdges);
 carveLaser();dex.dirty=[0,nx-1,0,ny-1];updateMaterialMesh();
 dexDone=0;P.removed=0;
}
function sweepSeg(i){
 const p=P.res.points;const ax=p.x[i-1],ay=p.y[i-1],az=p.z[i-1],bx=p.x[i],by=p.y[i],bz=p.z[i];
 if(!(Number.isFinite(ax)&&Number.isFinite(ay)&&Number.isFinite(az)&&Number.isFinite(bx)&&Number.isFinite(by)&&Number.isFinite(bz)))return;
 const g=CNCGeometry.toolGeom(settings.tools,p.tool[i]);
 const k=p.kind[i];
 const removed=dex.sweep(ax,ay,az,bx,by,bz,g.known?g.R:0.5,g.known?g.r:0);
 if(removed>0){P.removed+=removed;if((k===0||k===3)&&removed>1){if(P.rapidHits.length<50)P.rapidHits.push(p.block[i]+1)}}
}
function stampTo(target){
 if(!dex)return;
 if(target<dexDone){buildMaterialFresh();}
 for(let i=Math.max(1,dexDone+1);i<=target;i++)sweepSeg(i);
 dexDone=Math.max(dexDone,target);
 updateMaterialMesh();
}
function buildMaterialFresh(){const d=dex;d.top.fill(settings.zero.topZ);d.bottom.fill(settings.zero.topZ-settings.stock.t);d.touch.fill(0);carveLaser();d.dirty=[0,d.nx-1,0,d.ny-1];dexDone=0;P.removed=0;P.rapidHits=[]}
// Vazio interno das cavidades em contorno: tratado como já aberto no laser (processo usual informado), editável.
function carveLaser(){
 const g=P.geom;if(!settings.laserOpen||!g||!g.islandOwner||!dex)return;const G=g.grid;const ids=new Set(g.features.filter(f=>f.type==='Cavidade (contorno)').map(f=>f.id));if(!ids.size)return;
 for(let j=0;j<dex.ny;j++)for(let i=0;i<dex.nx;i++){const x=dex.x0+(i+.5)*dex.cell,y=dex.y0+(j+.5)*dex.cell;const gi=Math.floor((x-G.x0)/G.cell),gj=Math.floor((y-G.y0)/G.cell);if(gi<0||gj<0||gi>=G.nx||gj>=G.ny)continue;const o=g.islandOwner[gj*G.nx+gi];if(o&&ids.has(o)){const k=j*dex.nx+i;dex.top[k]=dex.bottom[k]}}
}
function updateMaterialMesh(){
 if(!dex||!dex.dirty||!matGeo)return;
 const [i0,i1,j0,j1]=dex.dirty;dex.dirty=null;const pos=matGeo.attributes.position.array,col=matColors;const {nx,ring,wallBase}=matGeo.userData;
 for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){const k=j*nx+i;const z=dex.top[k];pos[k*3+1]=z;const thru=z<=dex.bottom[k]+0.01;(thru?C_THRU:dex.touch[k]?C_CUT:C_RAW).toArray(col,k*3)}
 ring.forEach((k,r)=>{pos[(wallBase+2*r)*3+1]=dex.top[k]});
 matGeo.attributes.position.needsUpdate=true;matGeo.attributes.color.needsUpdate=true;matGeo.computeVertexNormals();
}

// ---------- percurso ----------
function buildPath(){
 disposeObj(pathAll);disposeObj(pathDone);
 const p=P.res.points;const n=p.x.length;const pos=[],col=[];P.segOfPoint=new Int32Array(n);let s=0;
 const cCut=new THREE.Color('#225faa'),cRapid=new THREE.Color('#d29138'),cArc=new THREE.Color('#1f7a4d');
 for(let i=1;i<n;i++){
  P.segOfPoint[i]=s;
  if(!(Number.isFinite(p.x[i-1])&&Number.isFinite(p.y[i-1])&&Number.isFinite(p.z[i-1])&&Number.isFinite(p.x[i])&&Number.isFinite(p.y[i])&&Number.isFinite(p.z[i])))continue;
  W(p.x[i-1],p.y[i-1],p.z[i-1],tmp);pos.push(tmp.x,tmp.y,tmp.z);W(p.x[i],p.y[i],p.z[i],tmp);pos.push(tmp.x,tmp.y,tmp.z);
  const k=p.kind[i];const c=k===0||k===3?cRapid:k===2?cArc:cCut;col.push(c.r,c.g,c.b,c.r,c.g,c.b);s++;
  P.segOfPoint[i]=s;
 }
 const mk=(opacity)=>{const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));const l=new THREE.LineSegments(g,new THREE.LineBasicMaterial({vertexColors:true,transparent:opacity<1,opacity,depthWrite:opacity>=1}));l.frustumCulled=false;return l};
 pathAll=mk(.18);pathDone=mk(.85);pathDone.renderOrder=2;pathDone.geometry.setDrawRange(0,0);
 pathAll.visible=pathDone.visible=$('layerPath').checked;root3d.add(pathAll,pathDone);
}
function buildTool(){
 disposeObj(toolObj);toolObj=new THREE.Group();toolObj.name='ferramenta';
 root3d.add(toolObj);setToolShape(null);
}
let toolShapeFor=undefined;
function setToolShape(t){
 if(toolShapeFor===t)return;toolShapeFor=t;
 while(toolObj.children.length)disposeObj(toolObj.children[0]);
 const g=CNCGeometry.toolGeom(settings.tools,t);
 const zMin=P.res?.summary.tools.find(x=>x.t===t)?.zMin;
 // Comprimento exposto mostrado = descida programada + 10 mm (regra usual de montagem; sugestão, não medida).
 const L=Math.max(30,(Number.isFinite(zMin)?Math.abs(Math.min(0,zMin)):20)+10);
 if(g.known){
  const cutter=new THREE.Mesh(new THREE.CylinderGeometry(g.R,g.R,L,40),mat(0xd8a24a,.7,.35));cutter.position.y=L/2;toolObj.add(cutter);
  const holder=new THREE.Mesh(new THREE.CylinderGeometry(Math.max(g.R*1.3,25),Math.max(g.R*1.3,25),60,32),mat(0x5d6e7b,.6,.4,{transparent:true,opacity:.75}));holder.position.y=L+30;toolObj.add(holder);
 }else{
  const cone=new THREE.Mesh(new THREE.ConeGeometry(6,30,20),mat(0xd8a24a,.4,.5));cone.rotation.x=Math.PI;cone.position.y=15;toolObj.add(cone);
 }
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

