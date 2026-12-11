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
const api={group};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.CNCPhysical=api;
})(typeof globalThis!=='undefined'?globalThis:this);
