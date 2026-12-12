/* Processos locais: guardados só neste navegador (IndexedDB), com os bytes originais dos TAPs e do desenho.
 * Nada vai para a rede nem para o repositório: desenho e programas da empresa ficam no computador de quem importou.
 * Pacote (.json) para levar o processo a outro computador: mesmos bytes, conferidos pelo SHA-256 na volta.
 * Não toca na chave da jornada (columbia-os10713-demo-v2) nem nos registros de qualidade da OS 10-713.
 */
const ProcessStore=(()=>{
 const DB='columbia-processos-v1',ST='processos';const mem=new Map();let dbp=null;
 function open(){if(dbp)return dbp;dbp=new Promise(res=>{try{const r=indexedDB.open(DB,1);r.onupgradeneeded=()=>r.result.createObjectStore(ST,{keyPath:'id'});r.onsuccess=()=>res(r.result);r.onerror=()=>res(null)}catch{res(null)}});return dbp}
 async function tx(mode,fn){const db=await open();if(!db)return fn(null);return new Promise((res,rej)=>{const t=db.transaction(ST,mode);const s=t.objectStore(ST);const out=fn(s);t.oncomplete=()=>res(out&&out.result!==undefined?out.result:out);t.onerror=()=>rej(t.error)})}
 async function list(){const db=await open();if(!db)return [...mem.values()];return new Promise(res=>{const r=db.transaction(ST).objectStore(ST).getAll();r.onsuccess=()=>res(r.result||[]);r.onerror=()=>res([])})}
 async function get(id){const db=await open();if(!db)return mem.get(id)||null;return new Promise(res=>{const r=db.transaction(ST).objectStore(ST).get(id);r.onsuccess=()=>res(r.result||null);r.onerror=()=>res(null)})}
 async function put(p){p.updatedAt=new Date().toISOString();await tx('readwrite',s=>s?s.put(p):mem.set(p.id,p));return p}
 async function remove(id){await tx('readwrite',s=>s?s.delete(id):mem.delete(id))}
 const b64=u8=>{let s='';for(let i=0;i<u8.length;i+=0x8000)s+=String.fromCharCode.apply(null,u8.subarray(i,i+0x8000));return btoa(s)};
 const unb64=s=>{const b=atob(s);const u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return u};
 // Pacote: o processo inteiro, com os arquivos em base64. Sem valores escondidos: o JSON é legível.
 function toPackage(p){
  const c=structuredClone(p);c.programs=c.programs.map(x=>Object.assign({},x,{bytes:b64(x.bytes)}));if(c.drawing)c.drawing=Object.assign({},c.drawing,{bytes:b64(c.drawing.bytes)});
  return {schema:'columbia-processo-local/1',aviso:'Contém desenho e programas da empresa: não publicar sem autorização.',exportado:new Date().toISOString(),processo:c};
 }
 function fromPackage(pkg){
  if(!pkg||pkg.schema!=='columbia-processo-local/1'||!pkg.processo)throw new Error('Arquivo não é um pacote de processo do Processo Columbia Machine.');
  const c=pkg.processo;c.programs=(c.programs||[]).map(x=>Object.assign({},x,{bytes:unb64(x.bytes)}));if(c.drawing)c.drawing=Object.assign({},c.drawing,{bytes:unb64(c.drawing.bytes)});return c;
 }
 return {list,get,put,remove,toPackage,fromPackage,b64,unb64,DB};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=ProcessStore;
