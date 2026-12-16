/* Simulador CNC · motor de remoção de material (dexel) independente da velocidade de reprodução.
 * Roda no Web Worker (ou na página, se não houver Worker). Puro: sem DOM.
 *
 * Garantia: cada segmento do programa é varrido exatamente uma vez, em ordem, do início até o alvo.
 * O resultado depende só do alvo, nunca de quantos segmentos entram por quadro (1× ou 1000×),
 * porque a varredura é sequencial e os pontos de retomada (checkpoints) são cópias exatas do estado.
 */
(function(root){
'use strict';
const G=typeof module!=='undefined'&&module.exports?require('./geometry_inference.js'):root.CNCGeometry;

function create(o){
  const d=new G.Dexel(o.x0,o.y0,o.cell,o.nx,o.ny,0,0);d.top.set(o.top);d.bottom.set(o.bottom);if(o.touch)d.touch.set(o.touch); // peça anterior: já usinado
  const p=o.points,n=p.x.length,tools=o.tools||{};
  // Retomada para a linha do tempo: um estado a cada ~1/24 do programa (cópia exata).
  const every=Math.max(2000,Math.ceil(n/24));
  const snap=at=>({at,top:d.top.slice(),touch:d.touch.slice(),removed,hits:hits.slice(),swept});
  let done=0,removed=0,hits=[],swept=0;
  const cps=[snap(0)];
  const geomOf=new Map();
  function toolOf(t){let g=geomOf.get(t);if(!g){g=G.toolGeom(tools,t);geomOf.set(t,g)}return g}
  function seg(i){
    const ax=p.x[i-1],ay=p.y[i-1],az=p.z[i-1],bx=p.x[i],by=p.y[i],bz=p.z[i];
    swept++;
    if(!(Number.isFinite(ax)&&Number.isFinite(ay)&&Number.isFinite(az)&&Number.isFinite(bx)&&Number.isFinite(by)&&Number.isFinite(bz)))return;
    const g=toolOf(p.tool[i]);const k=p.kind[i];
    const r=d.sweep(ax,ay,az,bx,by,bz,g.known?g.R:0.5,g.known?g.r:0);
    if(r>0){removed+=r;if((k===0||k===3)&&r>1&&hits.length<50)hits.push(p.block[i]+1)}
  }
  function restore(c){d.top.set(c.top);d.touch.set(c.touch);done=c.at;removed=c.removed;hits=c.hits.slice();swept=c.swept;d.markDirty(0,d.nx-1,0,d.ny-1)}
  // Avança (ou volta) até o ponto `target`. budgetMs > 0 limita o tempo; devolve o ponto alcançado.
  function advanceTo(target,budgetMs){
    target=Math.max(0,Math.min(n-1,target|0));
    let best=null;for(const c of cps)if(c.at<=target&&(!best||c.at>best.at))best=c;
    if(target<done||(best&&best.at>done))restore(best);
    const t0=budgetMs>0?Date.now():0;
    for(let i=done+1;i<=target;i++){
      seg(i);done=i;
      if(i%every===0&&!cps.some(c=>c.at===i))cps.push(snap(i));
      if(budgetMs>0&&(i&127)===0&&Date.now()-t0>budgetMs)break;
    }
    return done;
  }
  // Recorte da região alterada desde a última leitura (linhas inteiras de i0..i1 em j0..j1).
  function takeDirty(){
    const r=d.dirty;d.dirty=null;if(!r)return null;const [i0,i1,j0,j1]=r;const w=i1-i0+1,h=j1-j0+1;
    const top=new Float32Array(w*h),touch=new Uint8Array(w*h);
    for(let j=0;j<h;j++){const s=(j0+j)*d.nx+i0;top.set(d.top.subarray(s,s+w),j*w);touch.set(d.touch.subarray(s,s+w),j*w)}
    return {i0,i1,j0,j1,top,touch};
  }
  // Impressão digital do material (FNV-1a sobre topo e marcação de corte) para provar igualdade.
  function hash(){
    let h=0x811c9dc5;const b=new Uint8Array(d.top.buffer,d.top.byteOffset,d.top.byteLength);
    for(let i=0;i<b.length;i++){h^=b[i];h=Math.imul(h,16777619)}
    for(let i=0;i<d.touch.length;i++){h^=d.touch[i];h=Math.imul(h,16777619)}
    return (h>>>0).toString(16).padStart(8,'0');
  }
  return {advanceTo,takeDirty,hash,get done(){return done},get removed(){return removed},get hits(){return hits},get swept(){return swept},get checkpoints(){return cps.length},dexel:d};
}

const api={create};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.CNCMaterial=api;
})(typeof self!=="undefined"?self:globalThis);
