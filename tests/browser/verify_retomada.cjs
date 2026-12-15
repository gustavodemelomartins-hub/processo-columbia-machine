// Retomar usinagem no Simulador CNC (index.html#simulador, aba "Retomar"): escolher cavidades, gerar o candidato,
// ver o código, simular o TAP gerado (não a simulação original filtrada) e exportar só o que foi conferido.
// Usa o O003 que o site já carrega e o programa SINTÉTICO de 12 cavidades (cavidade 6 em N11335, 8 em N16003),
// com X/Y no encerramento como no programa real relatado.
const {chromium}=require('../../scripts/browser_runtime.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs');
const {sinteticoRetomada}=require('../fixtures/simulador/sintetico_retomada.cjs');
(async()=>{const b=await chromium.launch({executablePath:process.env.COLUMBIA_CHROMIUM_PATH||undefined,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});try{
 const p=await b.newPage({viewport:{width:1440,height:900},offline:true,acceptDownloads:true}),errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 const base='file:///'+process.cwd().replaceAll('\\','/');
 await p.goto(base+'/index.html#simulador');await p.waitForFunction(()=>window.CNCSim,null,{timeout:60000});
 const state=()=>p.evaluate(()=>CNCSim.state);
 // 1. Programa sintético aberto do "disco": 12 cavidades na ordem de execução, cavidade 6 em N11335.
 await p.setInputFiles('#sim-fileInput',{name:'O003_SINTETICO.TAP',mimeType:'application/octet-stream',buffer:Buffer.from(sinteticoRetomada({footer:'xyDepois'}),'latin1')});
 await p.waitForFunction(()=>CNCSim.state.geom&&CNCSim.state.program==='O003_SINTETICO.TAP',null,{timeout:60000});
 await p.click('#cncSim .sim-tabs button[data-sim-tab=resume]');
 assert.equal(await p.locator('#sim-resumePanel .cav-chip').count(),12);
 assert.equal(await p.locator('#sim-resumePanel .cav-chip[data-cav="6"] small').textContent(),'N11335');
 assert.equal(await p.locator('#sim-resumeGen').isDisabled(),true,'sem seleção não gera');
 // 2. Seleção: cavidade 6 e "da 6 até a 12".
 await p.click('#sim-resumePanel .cav-chip[data-cav="6"]');await p.click('#sim-cavFrom');
 let s=await state();assert.deepEqual(s.resume.selected,[6,7,8,9,10,11,12]);
 assert.match(await p.locator('#sim-resumePanel .resume-sum').textContent(),/Cavidades 6–12 · 7 de 12 · início no bloco N11335/);
 // Destaque 3D: números das 12 cavidades e percurso das 7 escolhidas.
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),1440,'sem rolagem horizontal com a aba a mais');
 await p.screenshot({path:'artifacts/screens/retomada-selecao-1440.png'});
 // 3. Gerar: equivalência conferida.
 await p.click('#sim-resumeGen');await p.waitForFunction(()=>CNCSim.state.resume.ok!==null,null,{timeout:60000});
 s=await state();assert.equal(s.resume.ok,true);assert.equal(s.resume.fileName,'O003_SINTETICO_RETOMADA_C6-12.TAP');
 assert.match(await p.locator('#sim-resumePanel .resume-card.ok').textContent(),/^Programa conferido — pronto para exportar\./);assert.match(await p.locator('#sim-resumePanel').textContent(),/Equivalência conferida/);
 // 4. Exportar: arquivo novo, com N11335 e sem as cavidades 1–5.
 const [dl]=await Promise.all([p.waitForEvent('download'),p.click('#sim-resumeExport')]);
 assert.equal(dl.suggestedFilename(),'O003_SINTETICO_RETOMADA_C6-12.TAP');
 const out=fs.readFileSync(await dl.path(),'latin1');assert.match(out,/\r\nN11335G0X-87\.65Y22\.35\r\nG43G0Z10\.H3D3\r\nM8\r\nN11336G0Z1\.1\r\n/);assert.ok(!/\r\nN2283G/.test(out),'cavidade 2 fora');
 // 5. Simular o TAP gerado: ele vira o programa aberto, interpretado do zero.
 await p.click('#sim-resumeSim');await p.waitForFunction(()=>CNCSim.state.program==='O003_SINTETICO_RETOMADA_C6-12.TAP'&&CNCSim.state.geom,null,{timeout:60000});
 assert.equal(await p.locator('#sim-side').isVisible(),false,'simulação do gerado com 3D livre');
 s=await state();assert.equal(s.resume.generated,true);assert.equal(s.resume.cavities,7);assert.deepEqual(s.resume.selected,[1,2,3,4,5,6,7],'todas em destaque');assert.equal(s.firstUncertainLine,null);
 assert.match(await p.locator('#sim-programTitle').textContent(),/gerado no simulador: retomada de O003_SINTETICO\.TAP/);
 await p.click('#cncSim .sim-tabs button[data-sim-tab=resume]');assert.match(await p.locator('#sim-resumePanel').textContent(),/Programa conferido — pronto para exportar\.O003_SINTETICO\.TAP · cavidades 6–12 de 12/);
 assert.match(await p.locator('#sim-resumePanel').textContent(),/Encerramento: o do programa original/);
 await p.evaluate(()=>CNCSim.setTime(CNCSim.state.total*.5));await p.evaluate(()=>CNCSim.materialIdle());
 await p.screenshot({path:'artifacts/screens/retomada-gerado-1440.png'});
 // Play rápido do gerado: o material acompanha (mesma regra do simulador).
 const fast=await p.evaluate(async()=>{CNCSim.setTime(0);await CNCSim.materialIdle();document.getElementById('sim-speed').value='1000';CNCSim.play();const t=performance.now();while(CNCSim.state.playing&&performance.now()-t<120000)await new Promise(r=>setTimeout(r,250));return CNCSim.materialHash()});
 assert.equal(fast.swept,await p.evaluate(()=>CNCSim.state.idx),'nenhum movimento pulado a 1000×');
 // 6. Voltar ao original.
 await p.click('#sim-resumeBack');await p.waitForFunction(()=>CNCSim.state.program==='O003_SINTETICO.TAP'&&CNCSim.state.geom,null,{timeout:60000});
 // 7. Cavidades independentes (2, 5, 9) com Shift no meio: 2, depois 5, depois 9.
 await p.click('#cncSim .sim-tabs button[data-sim-tab=resume]');
 for(const c of [2,5,9])await p.click(`#sim-resumePanel .cav-chip[data-cav="${c}"]`);
 await p.click('#sim-resumeGen');await p.waitForFunction(()=>CNCSim.state.resume.ok!==null,null,{timeout:60000});
 s=await state();assert.equal(s.resume.ok,true);assert.equal(s.resume.fileName,'O003_SINTETICO_RETOMADA_C2_5_9.TAP');
 assert.match(await p.locator('#sim-resumePanel').textContent(),/Antes da cavidade 5.*Sobe em Z de máquina com o bloco do próprio programa \(N\d+G53G0Z0H0\)/);
 // Caso da fábrica: 8 até 12 com X/Y no encerramento original → liberado, encerramento original copiado.
 await p.click('#sim-cavNone');await p.click('#sim-resumePanel .cav-chip[data-cav="8"]');await p.click('#sim-cavFrom');
 assert.match(await p.locator('#sim-resumePanel .resume-sum').textContent(),/início no bloco N16003/);
 await p.click('#sim-resumeGen');await p.waitForFunction(()=>CNCSim.state.resume.ok!==null,null,{timeout:60000});
 s=await state();assert.equal(s.resume.exportable,true);assert.equal(s.resume.exit,'original');
 // Só a 8: saída reconstruída e liberada.
 await p.click('#sim-cavNone');await p.click('#sim-resumePanel .cav-chip[data-cav="8"]');await p.click('#sim-resumeGen');await p.waitForFunction(()=>CNCSim.state.resume.ok!==null,null,{timeout:60000});
 s=await state();assert.equal(s.resume.exportable,true);assert.equal(s.resume.exit,'reconstruida');assert.match(await p.locator('#sim-resumePanel').textContent(),/Encerramento: reconstruído/);
 // Intervalo com Shift: 3 a 4.
 await p.click('#sim-cavNone');await p.click('#sim-resumePanel .cav-chip[data-cav="3"]');await p.click('#sim-resumePanel .cav-chip[data-cav="4"]',{modifiers:['Shift']});
 assert.deepEqual((await state()).resume.selected,[3,4]);
 // 8. O003 do site (histórico): 12 cavidades; retomar da 6 libera; bloqueio aparece quando há código não interpretado.
 await p.evaluate(()=>CNCSim.loadExample('O003.TAP'));await p.waitForFunction(()=>CNCSim.state.geom&&CNCSim.state.program==='O003.TAP',null,{timeout:90000});
 await p.click('#cncSim .sim-tabs button[data-sim-tab=resume]');assert.equal(await p.locator('#sim-resumePanel .cav-chip').count(),12);
 assert.equal(await p.locator('#sim-resumePanel .cav-chip[data-cav="6"] small').textContent(),'N53517');
 await p.click('#sim-resumePanel .cav-chip[data-cav="6"]');await p.click('#sim-cavFrom');await p.click('#sim-resumeGen');
 await p.waitForFunction(()=>CNCSim.state.resume.ok!==null,null,{timeout:90000});assert.equal((await state()).resume.ok,true);
 await p.evaluate(()=>CNCSim.loadExample('O001.TAP'));await p.waitForFunction(()=>CNCSim.state.geom&&CNCSim.state.program==='O001.TAP',null,{timeout:60000});
 await p.click('#cncSim .sim-tabs button[data-sim-tab=resume]');
 const o1=await p.locator('#sim-resumePanel .cav-chip').count();
 if(o1){await p.click('#sim-cavAll');await p.click('#sim-resumeGen');await p.waitForFunction(()=>CNCSim.state.resume.ok!==null,null,{timeout:60000});
  assert.equal((await state()).resume.ok,false,'O001 tem M32: exportação bloqueada');assert.match(await p.locator('#sim-resumePanel .resume-card.bad').textContent(),/Código não interpretado/);
  assert.equal(await p.locator('#sim-resumeExport').count(),0,'sem botão de exportar quando bloqueado')}
 // 9. Encerramento com movimento lateral sem retração: candidato visível e simulável, linha marcada, sem exportar.
 await p.setInputFiles('#sim-fileInput',{name:'LATERAL.TAP',mimeType:'application/octet-stream',buffer:Buffer.from(sinteticoRetomada({footer:'lateral'}),'latin1')});
 await p.waitForFunction(()=>CNCSim.state.geom&&CNCSim.state.program==='LATERAL.TAP',null,{timeout:60000});
 await p.click('#cncSim .sim-tabs button[data-sim-tab=resume]');await p.click('#sim-resumePanel .cav-chip[data-cav="8"]');await p.click('#sim-resumeGen');
 await p.waitForFunction(()=>CNCSim.state.resume.ok!==null,null,{timeout:60000});s=await state();
 assert.equal(s.resume.candidate,true);assert.equal(s.resume.exportable,false);
 assert.match(await p.locator('#sim-resumePanel .resume-card.bad').textContent(),/Exportação bloqueada\..*Encerramento: movimento lateral sem retração verificável na linha \d+ do candidato: N27014G0X0\.Y0\.Z50\./s);
 assert.equal(await p.locator('#sim-resumeExport').count(),0,'sem exportar');
 await p.click('#sim-resumeSim');await p.waitForFunction(()=>CNCSim.state.program==='LATERAL_RETOMADA_C8.TAP'&&CNCSim.state.geom,null,{timeout:60000});
 s=await state();assert.equal(s.resume.generatedExportable,false);assert.equal(await p.locator('#sim-resumeExport').count(),0);
 await p.click('#sim-resumePanel .resume-card.bad details > summary');await p.click('#sim-resumePanel [data-issue-line]');
 assert.equal(await p.locator('#cncSim .code-row.bad').filter({hasText:'N27014G0X0.Y0.Z50.'}).count(),1,'linha problemática marcada no código');
 await p.screenshot({path:'artifacts/screens/retomada-pendencia-1440.png'});
 // 10. Celular (retrato): aba e cavidades utilizáveis.
 const m=await b.newPage({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true,offline:true});m.on('pageerror',e=>errors.push(e.message));
 await m.goto(base+'/index.html#simulador');await m.waitForFunction(()=>window.CNCSim,null,{timeout:60000});
 await m.setInputFiles('#sim-fileInput',{name:'O003_SINTETICO.TAP',mimeType:'application/octet-stream',buffer:Buffer.from(sinteticoRetomada(),'latin1')});
 await m.waitForFunction(()=>CNCSim.state.geom,null,{timeout:60000});
 await m.locator('#cncSim .sim-tabs button[data-sim-tab=resume]').tap();await m.locator('#sim-resumePanel .cav-chip[data-cav="6"]').scrollIntoViewIfNeeded();await m.locator('#sim-resumePanel .cav-chip[data-cav="6"]').tap();
 const box=await m.locator('#sim-resumePanel .cav-chip[data-cav="6"]').boundingBox();assert.ok(box.height>=44&&box.width>=44,'alvo de toque ≥ 44 px');
 assert.deepEqual((await m.evaluate(()=>CNCSim.state)).resume.selected,[6]);
 await m.screenshot({path:'artifacts/screens/retomada-celular.png'});
 assert.deepEqual(errors,[],errors.join('\n'));
 console.log('Retomar usinagem no navegador: ok');
}finally{await b.close()}})().catch(e=>{console.error(e);process.exit(1)});
