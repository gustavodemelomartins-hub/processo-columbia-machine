/* Cavidades físicas cadastradas: classifica trechos de acabamento pelo contorno do Processo.
 * Puro, sem DOM ou movimentos novos. O chamador só usa este vínculo para um TAP reconhecido por SHA.
 */
(function(root){
'use strict';
const CUT=k=>k===1||k===2||k===4;
function distance(x,y,poly){
 let inside=false,best=Infinity;
 for(let i=0,j=poly.length-1;i<poly.length;j=i++){
  const [ax,ay]=poly[j],[bx,by]=poly[i],dx=bx-ax,dy=by-ay,L=dx*dx+dy*dy;
  const t=L?Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/L)):0;
  best=Math.min(best,Math.hypot(ax+t*dx-x,ay+t*dy-y));
  if((ay>y)!==(by>y)&&x<(bx-ax)*(y-ay)/(by-ay)+ax)inside=!inside;
 }
 return inside?0:best;
}
function nearest(x,y,contours){
 const ds=contours.map((poly,i)=>({id:i+1,d:distance(x,y,poly)})).sort((a,b)=>a.d-b.d);
 return ds.length&&Number.isFinite(ds[0].d)&&(ds.length===1||ds[1].d-ds[0].d>1e-7)?ds[0].id:null;
}
function group(res,regions,contours,toolId){
 const p=res.points,byContour=new Map(),ambiguous=[];
 let cycleExcluded=0,otherExcluded=0,regionsMapped=0;
 for(const c of regions){
  if(c.cycle){cycleExcluded++;continue}
  if(c.tool!==toolId){otherExcluded++;continue}
  let owner=null,uncertain=false,cutMin=0;
  for(let i=Math.max(1,c.points[0]);i<=c.points[1];i++){
   if(!CUT(p.kind[i]))continue;
   const x=p.x[i],y=p.y[i],z=p.z[i];
   if(Number.isFinite(x)&&Number.isFinite(y)&&Number.isFinite(z)&&z<0){
    const id=nearest(x,y,contours);
    if(id===null||owner!==null&&owner!==id)uncertain=true;
    else owner=id;
   }
   if(p.feed[i]>0){const len=Math.hypot(x-p.x[i-1],y-p.y[i-1],z-p.z[i-1]);if(Number.isFinite(len))cutMin+=len/p.feed[i]}
  }
  if(owner===null||uncertain){ambiguous.push(c.id);continue}
  let g=byContour.get(owner);
  if(!g){
   const outline=contours[owner-1].map(q=>q.slice()),xs=outline.map(q=>q[0]),ys=outline.map(q=>q[1]);
   const bbox=[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
   g={id:byContour.size+1,contourId:owner,outline,bbox,center:[(bbox[0]+bbox[2])/2,(bbox[1]+bbox[3])/2],regions:[],zMax:-Infinity,zMin:Infinity,cutMin:0,endPt:0,tool:toolId,n:Object.assign({},c.n),lines:Object.assign({},c.lines),points:c.points.slice()};
   byContour.set(owner,g);
  }
  regionsMapped++;g.regions.push(c.id);g.zMax=Math.max(g.zMax,c.zMax);g.zMin=Math.min(g.zMin,c.zMin);g.cutMin+=cutMin;
  g.endPt=Math.max(g.endPt,c.points[1]);g.points[1]=Math.max(g.points[1],c.points[1]);g.lines.end=c.lines.end;g.n.end=c.n.end;
 }
 return {cavities:[...byContour.values()],stats:{regionsMapped,cycleExcluded,otherExcluded,ambiguous:ambiguous.length},ambiguous};
}
// Sem contornos cadastrados (TAP aberto fora da OS): mesma regra da seleção no 3D (simulador): trechos da ferramenta
// cujo centro cai no envelope (com o raio da ferramenta) de uma cavidade, e vice-versa, são a mesma cavidade física.
// Numeração = ordem da primeira passagem. Prova: o centro de cada trecho cai no envelope de uma única cavidade.
function groupOverlap(res,regions,toolId,radius){
 const p=res.points,R=Number.isFinite(radius)&&radius>0?radius:0,items=[];let cycleExcluded=0,otherExcluded=0;
 for(const c of regions){
  if(c.cycle){cycleExcluded++;continue}
  if(c.tool!==toolId){otherExcluded++;continue}
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity,cutMin=0;
  for(let i=Math.max(1,c.points[0]);i<=c.points[1];i++){
   if(!CUT(p.kind[i]))continue;const x=p.x[i],y=p.y[i];
   if(Number.isFinite(x)&&Number.isFinite(y)){x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y)}
   if(p.feed[i]>0){const len=Math.hypot(x-p.x[i-1],y-p.y[i-1],p.z[i]-p.z[i-1]);if(Number.isFinite(len))cutMin+=len/p.feed[i]}
  }
  if(!Number.isFinite(x0))continue;
  items.push({c,bbox:[x0-R,y0-R,x1+R,y1+R],center:[(x0+x1)/2,(y0+y1)/2],cutMin});
 }
 const inside=(pt,b)=>pt[0]>=b[0]&&pt[0]<=b[2]&&pt[1]>=b[1]&&pt[1]<=b[3];
 const groups=[];
 for(const it of items){
  let g=groups.find(f=>inside(it.center,f.bbox)&&inside(f.center,it.bbox));
  const c=it.c;
  if(!g){g={id:groups.length+1,contourId:groups.length+1,bbox:it.bbox.slice(),center:it.center.slice(),regions:[],zMax:-Infinity,zMin:Infinity,cutMin:0,endPt:0,tool:toolId,n:Object.assign({},c.n),lines:Object.assign({},c.lines),points:c.points.slice()};groups.push(g)}
  else{g.bbox=[Math.min(g.bbox[0],it.bbox[0]),Math.min(g.bbox[1],it.bbox[1]),Math.max(g.bbox[2],it.bbox[2]),Math.max(g.bbox[3],it.bbox[3])];g.n.end=c.n.end;g.lines.end=c.lines.end;g.points[1]=Math.max(g.points[1],c.points[1])}
  g.regions.push(c.id);g.cutMin+=it.cutMin;g.endPt=Math.max(g.endPt,c.points[1]);g.zMax=Math.max(g.zMax,c.zMax);g.zMin=Math.min(g.zMin,c.zMin);
 }
 const ambiguous=items.filter(it=>groups.filter(g=>inside(it.center,g.bbox)).length!==1).map(it=>it.c.id);
 return {cavities:groups,stats:{regionsMapped:items.length-ambiguous.length,cycleExcluded,otherExcluded,ambiguous:ambiguous.length},ambiguous};
}
// Sem contornos cadastrados, por passe: cada trecho do 1º percurso de acabamento é um lugar (cavidade ou canto). Um trecho de
// outro percurso pertence aos lugares cujo centro cai no seu envelope (com o raio da ferramenta); se cair em mais de um, esses
// lugares viram um só (o trecho nunca é dividido). Sem nenhum, vale o lugar mais próximo, desde que o trecho caia no envelope
// dele e o 2º mais próximo esteja ao menos ao dobro da distância; senão o trecho é ambíguo (o chamador bloqueia).
// stratOf(região) → índice do percurso. Numeração = ordem da primeira passagem.
function groupByPasses(res,regions,toolId,radius,stratOf){
 const p=res.points,R=Number.isFinite(radius)&&radius>0?radius:0,items=[];let cycleExcluded=0,otherExcluded=0;
 for(const c of regions){
  if(c.cycle){cycleExcluded++;continue}
  if(c.tool!==toolId){otherExcluded++;continue}
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity,cutMin=0;
  for(let i=Math.max(1,c.points[0]);i<=c.points[1];i++){
   if(!CUT(p.kind[i]))continue;const x=p.x[i],y=p.y[i];
   if(Number.isFinite(x)&&Number.isFinite(y)){x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y)}
   if(p.feed[i]>0){const len=Math.hypot(x-p.x[i-1],y-p.y[i-1],p.z[i]-p.z[i-1]);if(Number.isFinite(len))cutMin+=len/p.feed[i]}
  }
  if(!Number.isFinite(x0))continue;
  items.push({c,k:stratOf(c),bbox:[x0-R,y0-R,x1+R,y1+R],center:[(x0+x1)/2,(y0+y1)/2],cutMin});
 }
 const empty={cavities:[],stats:{regionsMapped:0,cycleExcluded,otherExcluded,ambiguous:0},ambiguous:[]};
 if(!items.length)return empty;
 const k0=Math.min(...items.map(it=>it.k));
 const first=items.filter(it=>it.k===k0);
 const parent=first.map((_,i)=>i);const find=i=>{while(parent[i]!==i)i=parent[i]=parent[parent[i]];return i};const join=(a,b)=>{a=find(a);b=find(b);if(a!==b)parent[Math.max(a,b)]=Math.min(a,b)};
 const inside=(pt,b)=>pt[0]>=b[0]&&pt[0]<=b[2]&&pt[1]>=b[1]&&pt[1]<=b[3];
 const ambiguous=[];const owner=new Map();first.forEach((it,i)=>owner.set(it,i));
 for(const it of items){
  if(it.k===k0)continue;
  const hit=first.map((u,i)=>inside(u.center,it.bbox)?i:-1).filter(i=>i>=0);
  if(hit.length){hit.forEach(i=>join(hit[0],i));owner.set(it,hit[0]);continue}
  const ds=first.map((u,i)=>({i,d:Math.hypot(u.center[0]-it.center[0],u.center[1]-it.center[1])})).sort((a,b)=>a.d-b.d);
  if(inside(it.center,first[ds[0].i].bbox)&&(ds.length===1||ds[1].d>=2*ds[0].d))owner.set(it,ds[0].i);else ambiguous.push(it.c.id);
 }
 const units=new Map();
 for(const it of items){
  if(!owner.has(it))continue;const root=find(owner.get(it)),c=it.c;let g=units.get(root);
  if(!g){g={id:0,contourId:0,bbox:it.bbox.slice(),center:first[root].center.slice(),regions:[],zMax:-Infinity,zMin:Infinity,cutMin:0,endPt:0,tool:toolId,n:Object.assign({},c.n),lines:Object.assign({},c.lines),points:c.points.slice(),places:0};units.set(root,g)}
  else{g.bbox=[Math.min(g.bbox[0],it.bbox[0]),Math.min(g.bbox[1],it.bbox[1]),Math.max(g.bbox[2],it.bbox[2]),Math.max(g.bbox[3],it.bbox[3])];g.n.end=c.n.end;g.lines.end=c.lines.end;g.points[1]=Math.max(g.points[1],c.points[1])}
  if(it.k===k0)g.places++;
  g.regions.push(c.id);g.cutMin+=it.cutMin;g.endPt=Math.max(g.endPt,c.points[1]);g.zMax=Math.max(g.zMax,c.zMax);g.zMin=Math.min(g.zMin,c.zMin);
 }
 const cavities=[...units.values()].sort((a,b)=>a.points[0]-b.points[0]);
 cavities.forEach((u,i)=>{u.id=u.contourId=i+1;u.regions.sort((a,b)=>a-b);u.center=[(u.bbox[0]+u.bbox[2])/2,(u.bbox[1]+u.bbox[3])/2]});
 return {cavities,stats:{regionsMapped:items.length-ambiguous.length,cycleExcluded,otherExcluded,ambiguous:ambiguous.length},ambiguous};
}
const api={group,groupOverlap,groupByPasses};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.CNCPhysical=api;
})(typeof globalThis!=='undefined'?globalThis:this);
