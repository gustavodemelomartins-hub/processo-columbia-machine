// Processos (12/12/2026): engenharia cria um processo novo, anexa desenho, escolhe a Portal 2, importa os TAPs de uma vez,
// recupera setups da OS 10-713 por tipo/ferramenta/Ø, mostra programa faltante e divergência, ordena, abre no Simulador CNC
// com o bruto do processo e a parada programada da máquina do processo; o operador vê a sequência e a inspeção.
// O processo de referência e seus registros não mudam. Só programas sintéticos.
const {chromium}=require('../../scripts/browser_runtime.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {desbaste,furacao}=require('../fixtures/processos/sinteticos.cjs');
(async()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'columbia-proc-'));
 const files={'O001.TAP':desbaste(),'O004.TAP':furacao('O004')};for(const [n,t] of Object.entries(files))fs.writeFileSync(path.join(dir,n),t,'latin1');
 fs.writeFileSync(path.join(dir,'desenho.pdf'),'%PDF-1.4\n% desenho sintetico de teste\n%%EOF\n');
 const b=await chromium.launch({executablePath:process.env.COLUMBIA_CHROMIUM_PATH||undefined,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});try{
 const p=await b.newPage({viewport:{width:1366,height:900},offline:true}),errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 const base='file:///'+process.cwd().replaceAll('\\','/');
 await p.goto(base+'/index.html#processo');await p.waitForFunction(()=>window.CNCSim&&window.columbiaDemo,null,{timeout:60000});
 const journeyBefore=await p.evaluate(()=>localStorage.getItem('columbia-os10713-demo-v2'));
 await p.click('[data-site-view="processos"]');await p.waitForSelector('#peNew');
 assert.match(await p.locator('.pe-card').first().textContent(),/OS 10-713/);assert.equal(await p.isVisible('#operations'),false,'jornada oculta na vista Processos');
 await p.click('#peNew');await p.waitForSelector('[data-pe-part="name"]');
 const fill=async(k,v)=>{await p.fill(`[data-pe-part="${k}"]`,v);await p.dispatchEvent(`[data-pe-part="${k}"]`,'change')};
 await fill('name','Peça sintética');await fill('raw.x','800');await fill('raw.y','500');await fill('raw.z','90');await fill('engineer','Teste');
 await p.selectOption('[data-pe-part="machineId"]','portal-2');
 await p.click('[data-pe-step="desenho"]');await p.setInputFiles('#peDrawingInput',path.join(dir,'desenho.pdf'));await p.waitForSelector('.pe-file');
 await p.click('[data-pe-step="programas"]');await p.setInputFiles('#peTapInput',Object.keys(files).map(n=>path.join(dir,n)));await p.waitForSelector('.pe-progs');
 const rows=await p.locator('.pe-progs tbody tr').allTextContents();
 assert.equal(rows.length,4,'2 programas + O002 e O003 faltantes');assert.match(rows[0],/Desbaste/);assert.match(rows[0],/Setup da referência/);assert.match(rows[0],/41min00s/);
 assert.match(rows[1],/O002/);assert.match(rows[1],/Não recebido/);assert.match(rows[2],/O003/);assert.match(rows[3],/Divergência/);assert.match(rows[3],/F80/);
 assert.match(await p.locator('.pe-sum').textContent(),/44min30s/);
 // Detalhe: setup reaproveitado, conferências e divergência (o TAP não é alterado).
 await p.click('[data-pe-open="1"]');assert.match(await p.locator('.pe-div').textContent(),/FUROS 20MM.*Ø16/);
 await p.click('[data-pe-open="0"]');assert.match(await p.locator('.pe-det-ref').textContent(),/OS 10-713 · O003\.TAP · Desbaste/);
 await p.check('[data-pe-check="fixacao"]');await p.waitForSelector('[data-pe-check="fixacao"]:checked');
 // Ordem: sobe o O004.
 await p.click('[data-pe-move="1:-1"]');await p.waitForFunction(()=>/O004/.test(document.querySelector('.pe-progs tbody tr').textContent));
 // Simular: mesmo simulador, bruto e máquina do processo, sem setup da OS.
 await p.click('[data-pe-step="paradas"]');assert.match(await p.locator('.pe-machine').textContent(),/PORTAL 2.*Z150.*Y-1\.497,876/s);
 await p.click('[data-pe-stops]');await p.waitForFunction(()=>CNCSim.state.geom&&CNCSim.state.program==='O001.TAP',null,{timeout:120000});
 let s=await p.evaluate(()=>CNCSim.state);assert.equal(s.setup,null);assert.equal(s.cavTotal,12);
 assert.match(await p.locator('#sim-osLabel').textContent(),/Peça sintética · O001 · Desbaste/);assert.match(await p.locator('#sim-setupTag').textContent(),/OS 10-713 · O003\.TAP/);
 assert.equal(await p.locator('#sim-stopMachine').inputValue(),'portal-2');assert.equal(await p.locator('#sim-stopMachine').isDisabled(),true);
 await p.click('#sim-stopsPanel [data-stopcav="6"]');
 const plans=await p.evaluate(()=>QualityStore.load().plans);const key=Object.keys(plans).find(k=>k.startsWith('proc:'));
 assert.ok(key&&key.endsWith(':O001.TAP'),'plano do processo local em chave própria');assert.deepEqual(plans[key].stops.map(x=>x.after),[6]);assert.equal(plans['O001.TAP'],undefined,'plano da OS intacto');
 // Operador: sequência, montagem, parada e inspeção pendente de confirmação.
 await p.click('[data-site-view="processos"]');await p.waitForSelector('.pe-card');await p.click('.pe-card a[href$="/operador"]');await p.waitForSelector('.pe-op');
 assert.match(await p.locator('.pe-banner').textContent(),/Prévia/);await p.click('[data-pe-op="1"]');
 assert.match(await p.locator('.pe-step').textContent(),/Parada programada.*cavidades 6/s);assert.match(await p.locator('.pe-sum').textContent(),/O002, O003 não recebido/);
 // Sem pendência não há liberação.
 await p.click('[data-pe-mode="eng"]');await p.click('[data-pe-step="liberacao"]');assert.equal(await p.locator('#peRelease').isDisabled(),true);
 // Processo de referência intacto e alcançável.
 await p.click('[data-site-view="processo"]');await p.waitForSelector('#operations',{state:'visible'});
 assert.equal(await p.evaluate(()=>localStorage.getItem('columbia-os10713-demo-v2')),journeyBefore);
 assert.deepEqual(errors,[]);console.log('Processos: engenharia, simulador e operador conferidos.');
 }finally{await b.close();fs.rmSync(dir,{recursive:true,force:true})}})().catch(e=>{console.error(e);process.exit(1)});
