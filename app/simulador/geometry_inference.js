/* Simulador CNC · reconstrução geométrica estimada a partir dos percursos interpretados
 * e remoção de material por mapa de alturas (dexel de um intervalo por célula: topo e fundo).
 * Puro: sem DOM. Tudo aqui é ESTIMATIVA derivada do programa; nunca desenho técnico.
 *
 * Por que um intervalo por célula basta na fresadora de 3 eixos: a ferramenta vertical só remove
 * material "de cima para baixo" no setup atual. Ao tombar a peça, topo e fundo trocam de papel
 * (flip), então cada célula continua sendo um único intervalo [fundo, topo]. Não representa
 * rebaixos negativos (ferramenta T, rasgo de chaveta), que um 3 eixos vertical não faz por cima.
 */
(function(root){
'use strict';

// Altura da ponta da ferramenta à distância d do eixo (perfil: raio R, raio de ponta r).
// Devolve deslocamento acima da ponta (0 no centro para topo reto) ou Infinity fora do raio.
function profileLift(d,R,r){
  if(d>R)return Infinity;
  if(r<=0)return 0;
  const flat=R-r;
  if(d<=flat)return 0;
  const u=(d-flat)/r;return r*(1-Math.sqrt(Math.max(0,1-u*u)));
}

class Dexel{
  // Grade em XY no referencial de trabalho (mm). top/bottom em Z de trabalho.
  constructor(x0,y0,cell,nx,ny,top,bottom){
    Object.assign(this,{x0,y0,cell,nx,ny});
    this.top=new Float32Array(nx*ny).fill(top);
    this.bottom=new Float32Array(nx*ny).fill(bottom);
    this.touch=new Uint8Array(nx*ny); // 1 = célula cortada por alguma ferramenta
    this.dirty=null;
  }
  clone(){const d=new Dexel(this.x0,this.y0,this.cell,this.nx,this.ny,0,0);d.top.set(this.top);d.bottom.set(this.bottom);d.touch.set(this.touch);return d}
  markDirty(i0,i1,j0,j1){if(!this.dirty)this.dirty=[i0,i1,j0,j1];else{const d=this.dirty;d[0]=Math.min(d[0],i0);d[1]=Math.max(d[1],i1);d[2]=Math.min(d[2],j0);d[3]=Math.max(d[3],j1)}}
  // Varre um segmento de ponta (ax,ay,az)->(bx,by,bz) com ferramenta R, r.
  // Devolve o volume aproximado removido (mm³).
  sweep(ax,ay,az,bx,by,bz,R,r){
    const c=this.cell;const Re=Math.max(R,c*0.5);
    const i0=Math.max(0,Math.floor((Math.min(ax,bx)-Re-this.x0)/c)),i1=Math.min(this.nx-1,Math.floor((Math.max(ax,bx)+Re-this.x0)/c));
    const j0=Math.max(0,Math.floor((Math.min(ay,by)-Re-this.y0)/c)),j1=Math.min(this.ny-1,Math.floor((Math.max(ay,by)+Re-this.y0)/c));
    if(i0>i1||j0>j1)return 0;
    const dx=bx-ax,dy=by-ay,dz=bz-az,L2=dx*dx+dy*dy;let removed=0;const area=c*c;let any=false;
    for(let j=j0;j<=j1;j++){
      const py=this.y0+(j+0.5)*c;
      for(let i=i0;i<=i1;i++){
        const px=this.x0+(i+0.5)*c;
        let t=L2>0?((px-ax)*dx+(py-ay)*dy)/L2:0;if(t<0)t=0;else if(t>1)t=1;
        const qx=ax+dx*t-px,qy=ay+dy*t-py;const d=Math.sqrt(qx*qx+qy*qy);
        // Em descida inclinada o ponto mais baixo sob a célula é o de menor z dentro do raio:
        // aproximação pelo ponto mais próximo + extremo inferior quando a rampa passa no raio.
        let lift=profileLift(d,Re,Math.min(r,Re));if(lift===Infinity)continue;
        let z=az+dz*t+lift;
        if(dz!==0){const zEnd=(dz<0?bz:az);const ex=(dz<0?bx:ax)-px,ey=(dz<0?by:ay)-py;const de=Math.sqrt(ex*ex+ey*ey);const le=profileLift(de,Re,Math.min(r,Re));if(le!==Infinity&&zEnd+le<z)z=zEnd+le}
        const k=j*this.nx+i;
        if(z<this.top[k]-1e-3){ // tolerância: arredondamento float32 não conta como corte
          const nb=Math.max(z,this.bottom[k]);removed+=(this.top[k]-nb)*area;this.top[k]=nb;any=true;
        }
        this.touch[k]=1;
      }
    }
    if(any)this.markDirty(i0,i1,j0,j1);
    return removed;
  }
  // Tombar a peça em torno do eixo X (Y -> -Y) ou Y (X -> -X): topo vira fundo.
  flip(axis,thickness){
    const {nx,ny}=this;const top=new Float32Array(nx*ny),bottom=new Float32Array(nx*ny),touch=new Uint8Array(nx*ny);
    for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
      const s=j*nx+i;const ti=axis==='X'?i:nx-1-i,tj=axis==='X'?ny-1-j:j;const d=tj*nx+ti;
      // z' = -thickness - z  (topo em 0 após virar, peça de espessura constante)
      top[d]=-thickness-this.bottom[s];bottom[d]=-thickness-this.top[s];touch[d]=this.touch[s];
    }
    this.top=top;this.bottom=bottom;this.touch=touch;this.dirty=[0,nx-1,0,ny-1];
  }
}

const CUT_KINDS=new Set([1,2,4]);
const finite=(...v)=>v.every(Number.isFinite);

function toolGeom(tools,t){
  const g=tools&&tools[t];
  if(g&&Number.isFinite(g.diameter)&&g.diameter>0)return {R:g.diameter/2,r:Number.isFinite(g.tipRadius)?Math.min(g.tipRadius,g.diameter/2):0,known:true};
  return {R:0,r:0,known:false};
}

function round(v,d=2){const f=10**d;return Math.round(v*f)/f}

// ---------- reconstrução ----------
function infer(res,options={}){
  const p=res.points;const n=p.x.length;
  const tools=options.tools||{};
  const topZ=options.topZ??0;
  const notes=[];
  // 1. Envelope das passadas de corte (centro da ferramenta ± R).
  let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity,minZ=Infinity,maxZ=-Infinity,maxR=0,cutCount=0,abovePts=0;
  const unknownTools=new Set();
  for(let i=1;i<n;i++){
    if(!CUT_KINDS.has(p.kind[i]))continue;
    if(!finite(p.x[i-1],p.y[i-1],p.z[i-1],p.x[i],p.y[i],p.z[i]))continue;
    const g=toolGeom(tools,p.tool[i]);if(!g.known)unknownTools.add(p.tool[i]);
    maxR=Math.max(maxR,g.R);cutCount++;
    for(const [x,y,z] of [[p.x[i-1],p.y[i-1],p.z[i-1]],[p.x[i],p.y[i],p.z[i]]]){
      if(x-g.R<minX)minX=x-g.R;if(x+g.R>maxX)maxX=x+g.R;if(y-g.R<minY)minY=y-g.R;if(y+g.R>maxY)maxY=y+g.R;
      if(z<minZ)minZ=z;if(z>maxZ)maxZ=z;if(z>topZ+0.01&&p.kind[i]!==4)abovePts++;
    }
  }
  if(!cutCount)return {empty:true,features:[],holes:[],patterns:[],notes:['Nenhum movimento de corte com posição conhecida.']};
  if(unknownTools.size)notes.push('Diâmetro desconhecido para '+[...unknownTools].map(t=>t<0?'ferramenta sem T':'T'+t).join(', ')+': dimensões dessas passadas pelo centro da ferramenta.');
  const zTopCompatible=abovePts/(2*cutCount)<0.02;
  if(!zTopCompatible)notes.push('Há corte acima de Z0 (até Z+'+round(maxZ,3).toLocaleString('pt-BR')+'). Em faceamento é o sobremetal sobre a face final; nos demais casos confira se Z0 é mesmo o topo.');
  const ext={minX,maxX,minY,maxY,w:maxX-minX,h:maxY-minY,cx:(minX+maxX)/2,cy:(minY+maxY)/2};
  const centered=Math.abs(ext.cx)<=0.05*ext.w+1&&Math.abs(ext.cy)<=0.05*ext.h+1;

  // 2. Grade de profundidade (somente fresamento; furos de ciclo à parte).
  const span=Math.max(ext.w,ext.h);const cell=options.cell||Math.max(0.5,span/900);
  const pad=2*cell;const x0=minX-pad,y0=minY-pad;
  const nx=Math.ceil((ext.w+2*pad)/cell)+1,ny=Math.ceil((ext.h+2*pad)/cell)+1;
  const dex=new Dexel(x0,y0,cell,nx,ny,Infinity,-Infinity);
  const segOwner=[];// [i, cellIndex]
  const holes=[];
  for(let i=1;i<n;i++){
    const k=p.kind[i];if(!CUT_KINDS.has(k))continue;
    const ax=p.x[i-1],ay=p.y[i-1],az=p.z[i-1],bx=p.x[i],by=p.y[i],bz=p.z[i];
    if(!finite(ax,ay,az,bx,by,bz))continue;
    if(k===4){ if(bz<az&&Math.abs(ax-bx)<1e-6&&Math.abs(ay-by)<1e-6){holes.push({x:bx,y:by,z:bz,tool:p.tool[i],line:p.block[i]+1})} continue;}
    const g=toolGeom(tools,p.tool[i]);dex.sweep(ax,ay,az,bx,by,bz,g.R,g.r);
    const mx=(ax+bx)/2,my=(ay+by)/2;segOwner.push(i,Math.floor((my-y0)/cell)*nx+Math.floor((mx-x0)/cell));
  }
  // Furos: o mais fundo por posição/ferramenta.
  const holeMap=new Map();for(const h of holes){const key=h.tool+':'+h.x.toFixed(3)+':'+h.y.toFixed(3);const o=holeMap.get(key);if(!o||h.z<o.z)holeMap.set(key,h)}
  const holeList=[...holeMap.values()].map(h=>{const g=toolGeom(tools,h.tool);return {type:'Furo',x:round(h.x,3),y:round(h.y,3),zMin:round(h.z,3),diameter:g.known?round(2*g.R,3):null,tool:h.tool,line:h.line}});

  // 3. Componentes conectados das células cortadas.
  const N=nx*ny;const label=new Int32Array(N).fill(-1);const comps=[];const stack=new Int32Array(N);
  for(let s=0;s<N;s++){
    if(!dex.touch[s]||label[s]>=0)continue;
    const id=comps.length;let sp=0;stack[sp++]=s;label[s]=id;
    const c={id,cells:0,i0:Infinity,i1:-Infinity,j0:Infinity,j1:-Infinity,zMin:Infinity,zMax:-Infinity};
    while(sp){const q=stack[--sp];const i=q%nx,j=(q-i)/nx;c.cells++;if(i<c.i0)c.i0=i;if(i>c.i1)c.i1=i;if(j<c.j0)c.j0=j;if(j>c.j1)c.j1=j;const z=dex.top[q];if(z<c.zMin)c.zMin=z;if(z>c.zMax)c.zMax=z;
      if(i>0){const r=q-1;if(dex.touch[r]&&label[r]<0){label[r]=id;stack[sp++]=r}}
      if(i<nx-1){const r=q+1;if(dex.touch[r]&&label[r]<0){label[r]=id;stack[sp++]=r}}
      if(j>0){const r=q-nx;if(dex.touch[r]&&label[r]<0){label[r]=id;stack[sp++]=r}}
      if(j<ny-1){const r=q+nx;if(dex.touch[r]&&label[r]<0){label[r]=id;stack[sp++]=r}}}
    comps.push(c);
  }
  // 4. Regiões não cortadas fechadas (vazio do laser, ilha ou interior da peça).
  const outside=new Uint8Array(N);{let sp=0;for(let i=0;i<nx;i++){for(const j of [0,ny-1]){const q=j*nx+i;if(!dex.touch[q]&&!outside[q]){outside[q]=1;stack[sp++]=q}}}for(let j=0;j<ny;j++){for(const i of [0,nx-1]){const q=j*nx+i;if(!dex.touch[q]&&!outside[q]){outside[q]=1;stack[sp++]=q}}}
    while(sp){const q=stack[--sp];const i=q%nx,j=(q-i)/nx;for(const r of [i>0?q-1:-1,i<nx-1?q+1:-1,j>0?q-nx:-1,j<ny-1?q+nx:-1]){if(r>=0&&!dex.touch[r]&&!outside[r]){outside[r]=1;stack[sp++]=r}}}}
  const islandLabel=new Int32Array(N).fill(-1);const islands=[];
  for(let s=0;s<N;s++){
    if(dex.touch[s]||outside[s]||islandLabel[s]>=0)continue;
    const id=islands.length;let sp=0;stack[sp++]=s;islandLabel[s]=id;const isl={cells:0,i0:Infinity,i1:-Infinity,j0:Infinity,j1:-Infinity,border:new Map()};
    while(sp){const q=stack[--sp];const i=q%nx,j=(q-i)/nx;isl.cells++;if(i<isl.i0)isl.i0=i;if(i>isl.i1)isl.i1=i;if(j<isl.j0)isl.j0=j;if(j>isl.j1)isl.j1=j;
      for(const r of [i>0?q-1:-1,i<nx-1?q+1:-1,j>0?q-nx:-1,j<ny-1?q+nx:-1]){if(r<0)continue;if(dex.touch[r]){const l=label[r];isl.border.set(l,(isl.border.get(l)||0)+1)}else if(islandLabel[r]<0){islandLabel[r]=id;stack[sp++]=r}}}
    islands.push(isl);
  }
  // 5. Medidas precisas pelo centro das passadas ± R, por componente.
  const segs=comps.map(()=>({minX:Infinity,maxX:-Infinity,minY:Infinity,maxY:-Infinity,tools:new Set(),lines:[Infinity,-Infinity],len:0}));
  for(let s=0;s<segOwner.length;s+=2){
    const i=segOwner[s];const l=label[segOwner[s+1]];if(l<0)continue;const g=toolGeom(tools,p.tool[i]);const m=segs[l];
    for(const q of [i-1,i]){const x=p.x[q],y=p.y[q];if(x-g.R<m.minX)m.minX=x-g.R;if(x+g.R>m.maxX)m.maxX=x+g.R;if(y-g.R<m.minY)m.minY=y-g.R;if(y+g.R>m.maxY)m.maxY=y+g.R}
    m.tools.add(p.tool[i]);const ln=p.block[i]+1;if(ln<m.lines[0])m.lines[0]=ln;if(ln>m.lines[1])m.lines[1]=ln;
    m.len+=Math.hypot(p.x[i]-p.x[i-1],p.y[i]-p.y[i-1]);
  }
  const area=cell*cell;const extArea=ext.w*ext.h;
  const features=comps.map((c,idx)=>{
    const m=segs[idx];const w=m.maxX-m.minX,h=m.maxY-m.minY;const bboxArea=Math.max(w*h,area);
    const filled=c.cells*area/bboxArea;
    const inner=islands.filter(isl=>isl.border.has(idx)&&isl.border.size===1);
    const innerOpen=inner.length?inner.reduce((a,b)=>a.cells>b.cells?a:b):null;
    let type;
    const big=w>=0.9*ext.w&&h>=0.9*ext.h;
    if(c.cells*area>=0.6*extArea&&c.zMin>=topZ-3)type='Faceamento';
    else if(big&&innerOpen)type='Contorno externo';
    else if(innerOpen)type='Cavidade (contorno)';
    else if(filled>=0.8)type='Bolsão / rebaixo';
    else type='Percurso aberto';
    const f={_comp:idx,id:idx+1,type,center:[round((m.minX+m.maxX)/2,3),round((m.minY+m.maxY)/2,3)],envelope:[round(w,2),round(h,2)],
      zMin:round(c.zMin,3),zMax:round(c.zMax,3),areaMm2:round(c.cells*area,0),tools:[...m.tools].sort((a,b)=>a-b),lines:m.lines,
      bbox:[round(m.minX,3),round(m.minY,3),round(m.maxX,3),round(m.maxY,3)]};
    if(innerOpen){f.innerOpening=[round((innerOpen.i1-innerOpen.i0+1)*cell,1),round((innerOpen.j1-innerOpen.j0+1)*cell,1)];f.innerNote='Região interna não usinada pelo programa: pode ser o vazio já aberto no laser ou uma ilha. O TAP não decide.'}
    return f;
  }).filter(f=>f.areaMm2>=4*area||f.type!=='Percurso aberto');
  features.sort((a,b)=>a.type.localeCompare(b.type)||b.center[1]-a.center[1]||a.center[0]-b.center[0]);
  features.forEach((f,i)=>f.id=i+1);
  // Máscara das regiões internas não usinadas de cada elemento (para tratar como vazio do laser, se o usuário quiser).
  const compToFeature=new Map();features.forEach(f=>compToFeature.set(f._comp,f.id));
  const islandOwner=new Int16Array(N);
  islands.forEach((isl,k)=>{if(isl.border.size!==1)return;const fid=compToFeature.get([...isl.border.keys()][0]);if(!fid)return;isl.owner=fid});
  for(let q=0;q<N;q++){const k=islandLabel[q];if(k>=0&&islands[k].owner)islandOwner[q]=islands[k].owner}
  features.forEach(f=>delete f._comp);
  holeList.forEach((h,i)=>h.id=features.length+i+1);
  const patterns=findPatterns(features.filter(f=>f.type!=='Faceamento'&&f.type!=='Contorno externo'),'envelope').concat(findPatterns(holeList.map(h=>({...h,center:[h.x,h.y],envelope:[h.diameter??0,h.diameter??0]})),'envelope'));
  return {empty:false,cell,extent:{...ext,minZ:round(minZ,3),maxZ:round(maxZ,3)},centered,zTopCompatible,features,holes:holeList,patterns,notes,
    grid:{x0,y0,cell,nx,ny},depth:dex.top,touch:dex.touch,islandOwner};
}

function cluster(values,tol){const s=[...values].sort((a,b)=>a-b);const out=[];for(const v of s){const last=out[out.length-1];if(last&&Math.abs(v-last.mean)<=tol){last.vals.push(v);last.mean=last.vals.reduce((a,b)=>a+b)/last.vals.length}else out.push({mean:v,vals:[v]})}return out.map(c=>c.mean)}
function findPatterns(items,key){
  const groups=[];
  for(const f of items){const g=groups.find(g=>g.type===f.type&&Math.abs(g.ref[key][0]-f[key][0])<=0.5&&Math.abs(g.ref[key][1]-f[key][1])<=0.5&&Math.abs((g.ref.zMin??0)-(f.zMin??0))<=0.2);if(g)g.items.push(f);else groups.push({type:f.type,ref:f,items:[f]})}
  return groups.filter(g=>g.items.length>=2).map(g=>{
    const xs=cluster(g.items.map(f=>f.center[0]),0.5),ys=cluster(g.items.map(f=>f.center[1]),0.5);
    const full=xs.length*ys.length===g.items.length;
    const pitch=v=>{if(v.length<2)return null;const d=v.slice(1).map((x,i)=>x-v[i]);const m=d.reduce((a,b)=>a+b)/d.length;return d.every(x=>Math.abs(x-m)<=0.5)?round(m,2):null};
    return {type:g.type,count:g.items.length,grid:full?[ys.length,xs.length]:null,centersX:xs.map(v=>round(v,2)),centersY:ys.map(v=>round(v,2)).reverse(),pitchX:pitch(xs),pitchY:pitch(ys),
      envelope:g.ref[key],zMin:g.ref.zMin,ids:g.items.map(f=>f.id)};
  });
}

const api={infer,Dexel,profileLift,toolGeom};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.CNCGeometry=api;
})(typeof self!=='undefined'?self:globalThis);
