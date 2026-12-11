const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('app/quality/quality_store.js','utf8')+'\nglobalThis.store=QualityStore;';
const key='columbia-os10713-qualidade-demo-v1',old={pilot:2,pilotSimulated:true,stopReached:true,rounds:[{values:{medida:10},by:'Demonstração'}],validated:{by:'Qualidade'},released:{at:'2026-12-11'}};
const db=new Map([[key,JSON.stringify({schema:'columbia-quality-demo/1',calibrations:{'O007.TAP|T6':old,'O005.TAP|T8':old},inspections:{},plans:{}})]]);
function boot(){const ctx={localStorage:{getItem:k=>db.get(k)||null,setItem:(k,v)=>db.set(k,v)},structuredClone};vm.runInNewContext(source,ctx);return ctx.store}
const store=boot(),r=store.get('calibrations','O007.TAP|T6');
assert.equal(r.pilot,undefined,'Reconhecimento antigo não transfere a cavidade piloto');assert.equal(r.validated,undefined);assert.equal(r.released,undefined);assert.equal(r.archivedCalibrations.length,1);assert.equal(JSON.stringify(r.archivedCalibrations[0]),JSON.stringify(old),'Histórico completo preservado');assert.equal(store.get('calibrations','O005.TAP|T8').validated.by,'Qualidade','O005 não é migrado');
store.update('calibrations','O007.TAP|T6',r=>({...r,pilot:3}));const again=boot().get('calibrations','O007.TAP|T6');assert.equal(again.pilot,3);assert.equal(again.archivedCalibrations.length,1,'Migração idempotente');assert.equal(again.validated,undefined);console.log('Calibração O007: mapeamento antigo arquivado, nova seleção exigida e O005 preservado.');
