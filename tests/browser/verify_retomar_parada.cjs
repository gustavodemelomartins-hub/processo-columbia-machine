// Teste real de 15/12/2026 (O003 com paradas a cada 9 cavidades, retomado da 10 à 34): aqui com o O003.TAP do
// repositório, paradas depois das 4 e 8 na Portal 2, exportado, reaberto, retomado da 5 à 12 com a parada da 8
// mantida, exportado e reaberto de novo com a numeração original (5–12).
const {chromium}=require('../../scripts/browser_runtime.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const C=require('../../app/simulador/fanuc_interpreter.js'),R=require('../../app/simulador/cavity_resume.js'),T=require('../../app/simulador/tool_change_stop.js');
(async()=>{const b=await chromium.launch({executablePath:process.env.COLUMBIA_CHROMIUM_PATH||undefined,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});try{
 const machines=JSON.parse(fs.readFileSync('data/machines.json','utf8')).machines;
 const orig=fs.readFileSync('data/cnc/originals/O003.TAP','latin1');const res=C.interpret(orig),det=R.detect(res);
 const stopped=T.generate(res,det,[4,8],T.resolve(machines,'portal-2',null),{name:'O003.TAP',targetLine:'(MAQUINA DE DESTINO PORTAL 2 - COMANDO MITSUBISHI M80A)'});assert.ok(stopped.exportable);
 const p=await b.newPage({viewport:{width:1440,height:900},offline:true,acceptDownloads:true}),errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 await p.goto('file:///'+process.cwd().replaceAll('\\','/')+'/index.html#simulador');await p.waitForFunction(()=>window.CNCSim,null,{timeout:60000});
 const open=async(name,text)=>{await p.setInputFiles('#sim-fileInput',{name,mimeType:'application/octet-stream',buffer:Buffer.from(text,'latin1')});
  await p.waitForFunction(n=>CNCSim.state.program===n&&CNCSim.state.geom,name,{timeout:180000})};
 // 1. Programa com paradas reaberto: máquina das paradas como destino, cavidades 1–12, Retomar da 5 à 12.
 await open('O003_PARADA_TESTE_C4_8.TAP',stopped.text);
 assert.equal(await p.locator('#sim-targetMachine').inputValue(),'portal-2','destino = máquina das paradas do arquivo');
 assert.equal(await p.locator('#jobMachineName').textContent(),'Destino: PORTAL 2','topo do site mostra a máquina de destino');
 await p.click('#cncSim .sim-tabs button[data-sim-tab=resume]');
 await p.click('#sim-resumePanel [data-cav="5"]');await p.click('#sim-resumePanel [data-cav="12"]',{modifiers:['Shift']});
 const stops=p.locator('#sim-resumePanel .resume-stops');assert.match(await stops.textContent(),/paradas depois das cavidades 4, 8 \(PORTAL 2\)/);
 assert.equal(await p.locator('#sim-resumePanel [data-keep="8"]').getAttribute('aria-pressed'),'true','parada da 8 mantida por padrão');
 assert.equal(await p.locator('#sim-resumePanel [data-keep="4"]').count(),0,'a parada que já passou não aparece');
 await p.click('#sim-resumeGen');await p.waitForFunction(()=>CNCSim.state.resume&&CNCSim.state.resume.exportable!==null,null,{timeout:180000});
 let s=await p.evaluate(()=>CNCSim.state.resume);assert.equal(s.exportable,true,await p.locator('#sim-resumePanel').textContent());
 assert.equal(s.fileName,'O003_RETOMADA_C5-12_PARADA_TESTE_C8.TAP');
 assert.match(await p.locator('#sim-resumePanel .resume-card.ok').textContent(),/Programa conferido — pronto para exportar\..*Paradas depois das cavidades 8/);
 const [d1]=await Promise.all([p.waitForEvent('download'),p.click('#sim-resumeExport')]);assert.equal(d1.suggestedFilename(),'O003_RETOMADA_C5-12_PARADA_TESTE_C8.TAP');
 const t1=fs.readFileSync(await d1.path(),'latin1');assert.doesNotMatch(t1,/NaN/);assert.match(t1,/\(CAVIDADES 5-12 DE 12\)/);assert.match(t1,/APOS CAVIDADE 8 DE 12/);
 assert.equal(t1.split('\r\n').filter(l=>/^M00/.test(l)).length,1);
 // Simulação: para no M0 da parada mantida e continua por ação do usuário.
 await p.click('#sim-resumeSim');await p.waitForFunction(()=>CNCSim.state.kind==='resume'&&CNCSim.state.geom,null,{timeout:180000});
 await p.evaluate(()=>CNCSim.setTime(Math.max(0,CNCSim.state.stopTimes[0]-0.02)));await p.evaluate(()=>CNCSim.play());await p.waitForFunction(()=>CNCSim.state.stopped,null,{timeout:60000});
 await p.click('#sim-continue');await p.waitForFunction(()=>!CNCSim.state.stopped,null,{timeout:10000});await p.evaluate(()=>CNCSim.pause());
 // 2. Reimportação do programa modificado: numeração original 5–12 e parada da 8 de novo mantida.
 await p.reload();await p.waitForFunction(()=>window.CNCSim,null,{timeout:60000}); // outro dia: página nova
 await open('O003_RETOMADA_C5-12_PARADA_TESTE_C8.TAP',t1);
 assert.equal(await p.locator('#sim-targetMachine').inputValue(),'portal-2');
 await p.click('#cncSim .sim-tabs button[data-sim-tab=resume]');
 assert.deepEqual(await p.locator('#sim-resumePanel .cav-chip[data-cav] b').allTextContents(),['5','6','7','8','9','10','11','12']);
 await p.click('#sim-resumePanel [data-cav="2"]');await p.click('#sim-resumePanel [data-cav="8"]',{modifiers:['Shift']});
 assert.match(await p.locator('#sim-resumePanel .resume-sum').textContent(),/Cavidades 6–12/);
 await p.click('#sim-resumeGen');await p.waitForFunction(()=>CNCSim.state.resume&&CNCSim.state.resume.exportable!==null,null,{timeout:180000});
 s=await p.evaluate(()=>CNCSim.state.resume);assert.equal(s.exportable,true);assert.equal(s.fileName,'O003_RETOMADA_C6-12_PARADA_TESTE_C8.TAP');
 // 3. Arquivo alterado depois de exportado: não confere com a geração → bloqueia com descrição curta e detalhes recolhidos.
 await open('ALTERADO.TAP',stopped.text.replace('G53G0Z-406.281','G53G0Z-400.000'));
 await p.click('#cncSim .sim-tabs button[data-sim-tab=resume]');
 await p.click('#sim-resumePanel [data-cav="5"]');await p.click('#sim-resumePanel [data-cav="12"]',{modifiers:['Shift']});
 await p.click('#sim-resumeGen');await p.waitForFunction(()=>CNCSim.state.resume&&CNCSim.state.resume.exportable!==null,null,{timeout:180000});
 assert.equal(await p.evaluate(()=>CNCSim.state.resume.exportable),false);
 const bad=p.locator('#sim-resumePanel .resume-card.bad');assert.match(await bad.textContent(),/^Exportação bloqueada\./);assert.equal(await bad.locator('details').getAttribute('open'),null,'detalhes técnicos recolhidos');
 assert.equal(await p.locator('#sim-exportTap').isDisabled(),true);
 await p.goto('file:///'+process.cwd().replaceAll('\\','/')+'/index.html#processo');await p.waitForFunction(()=>window.columbiaJourney,null,{timeout:60000});assert.equal(await p.locator('#jobMachineName').textContent(),'MINI PORTAL','fora do simulador: máquina da OS');
 assert.deepEqual(errors,[]);console.log('Retomar sobre programa com parada programada: reaberto, 5–12 com a parada da 8 mantida, simulação no M0, exportação, reimportação com numeração original, retomada de retomada e bloqueio de arquivo alterado: OK');
}finally{await b.close()}})().catch(e=>{console.error(e);process.exit(1)});
