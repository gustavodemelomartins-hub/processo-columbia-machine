/* Registros de qualidade da demonstração (inspeções, calibrações, planos de parada), só neste navegador.
 * Chave própria: não mexe no estado da jornada (columbia-os10713-demo-v2). Não é evidência de auditoria.
 */
const QualityStore=(()=>{
 const KEY='columbia-os10713-qualidade-demo-v1';
 const empty=()=>({schema:'columbia-quality-demo/1',inspections:{},calibrations:{},plans:{}});
 let data=null;
 function load(){if(data)return data;try{const v=JSON.parse(localStorage.getItem(KEY)||'null');data=v&&typeof v==='object'?Object.assign(empty(),v):empty()}catch{data=empty()}
  for(const k of ['inspections','calibrations','plans'])if(!data[k]||typeof data[k]!=='object'||Array.isArray(data[k]))data[k]={};return data}
 function save(){try{localStorage.setItem(KEY,JSON.stringify(load()))}catch{}listeners.forEach(f=>{try{f()}catch{}})}
 const listeners=new Set();
 function get(section,id){return load()[section][String(id)]||null}
 function put(section,id,value){load()[section][String(id)]=value;save();return value}
 function update(section,id,fn){const cur=get(section,id)||{};const next=fn(structuredClone(cur))||cur;return put(section,id,next)}
 function clear(){data=empty();save()}
 return {KEY,load,save,get,put,update,clear,onChange:f=>listeners.add(f)};
})();
