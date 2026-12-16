// Rodada da apresentação ISO 9001 (11/12/2026): setup do Processo no simulador, M0 em qualquer velocidade,
// paradas planejadas, clique de cavidade no 3D, geometria original preservada, calibração da cavidade piloto,
// inspeção dimensional na sequência do Processo (conforme e não conforme), Melhoria contínua e celular.
const {chromium}=require('../../scripts/browser_runtime.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs');
const TAP_M1=['%','O9999','(PARADAS DEMO)','G90G54G17G40G80','T1M6','S1000M3','G0X0.Y0.','G0Z5.','G1Z-1.F500','G1X50.F1000','(INSPECAO OPCIONAL)','M01','G1Y50.','(MEDIR)','M0','G1X0.','G0Z50.','M30','%'].join('\r\n');
(async()=>{const b=await chromium.launch({executablePath:process.env.COLUMBIA_CHROMIUM_PATH||undefined,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});try{
 const p=await b.newPage({viewport:{width:1440,height:900},offline:true}),errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 const base='file:///'+process.cwd().replaceAll('\\','/');
 await p.goto(base+'/index.html#simulador');await p.waitForFunction(()=>window.CNCSim,null,{timeout:60000});
 const state=()=>p.evaluate(()=>CNCSim.state);
 const open=async name=>{await p.evaluate(n=>CNCSim.loadExample(n),name);await p.waitForFunction(n=>CNCSim.state.geom&&CNCSim.state.program===n,name,{timeout:90000})};
 const playAt=async speed=>p.evaluate(v=>{document.getElementById('sim-speed').value=String(v);CNCSim.play()},speed);
 // 1. Programa ↔ setup cadastrado no Processo (pelo SHA-256), sem setup genérico.
 await open('O0020.TAP');let s=await state();
 assert.equal(s.setup.kind,'mesa','O0020 na mesa (3ª operação)');assert.equal(s.setup.inside,true,'garras por dentro no O0020');
 await open('O003.TAP');s=await state();
 assert.equal(s.setup.kind,'calcos');assert.equal(s.setup.inside,false);assert.equal(s.cavTotal,12);
 assert.match(await p.locator('#sim-setupTag').textContent(),/calços/);
 assert.match(await p.locator('#sim-osLabel').textContent(),/OS 10-713/);
 assert.equal(await p.locator('#sim-kpis').isVisible(),true);
 // 2. Paradas planejadas 1–4, 5–8, 9–12: M0 só depois de cavidade inteira, programa de demonstração.
 await p.click('#cncSim .sim-tabs button[data-sim-tab=stops]');await p.fill('#sim-every','4');await p.click('#sim-everyApply');
 assert.match(await p.locator('#sim-stopsPanel').textContent(),/1–4[\s\S]*5–8[\s\S]*9–12/);
 assert.match(await p.locator('#sim-stopsPanel').textContent(),/fim de curso/i,'aviso: posição de manutenção não usa fim de curso');
 await p.click('#sim-planSim');await p.waitForFunction(()=>CNCSim.state.kind==='plan'&&CNCSim.state.geom,null,{timeout:90000});
 s=await state();assert.equal(s.program,'O003_PARADAS_DEMO.TAP');assert.equal(s.stops.length,2);assert.equal(s.cavTotal,12,'geometria completa');
 // 3. M0 a 1000×: para no bloco, mostra cavidades concluídas e espera o Continuar.
 await playAt(1000);await p.waitForFunction(()=>CNCSim.state.stopped,null,{timeout:120000});
 s=await state();assert.equal(s.playing,false);assert.equal(s.stopped.code,'M0');assert.equal(s.cavDone,4,'4 cavidades na 1ª parada');
 assert.equal(await p.locator('#sim-continue').isVisible(),true);assert.match(await p.locator('#sim-stopCard').textContent(),/Cavidades concluídas[\s\S]*Próxima cavidade/i);assert.equal(await p.locator('#sim-stopCard .sim-stop-more').evaluate(d=>d.open),false,'detalhes recolhidos');assert.ok((await p.locator('#sim-stopCard').boundingBox()).width<=340,'mensagem de parada compacta');
 const at=s.time;await p.waitForTimeout(500);assert.equal((await state()).time,at,'parado até ação do usuário');
 await p.click('#sim-continue');await p.waitForFunction(()=>CNCSim.state.stopped&&CNCSim.state.cavDone===8,null,{timeout:120000});
 assert.equal((await state()).stopped.code,'M0','2ª parada');
 await p.click('#sim-continue');await p.waitForFunction(()=>!CNCSim.state.playing,null,{timeout:120000});
 s=await state();assert.equal(s.stopped,null);assert.ok(s.time>=s.total-1e-6,'termina depois das paradas');
 // 4. Mesmas paradas a 1× e 100× (posição logo antes do M0).
 for(const v of [1,100]){
  await p.evaluate(()=>CNCSim.setTime(Math.max(0,CNCSim.state.stopTimes[0]-0.03)));
  await playAt(v);await p.waitForFunction(()=>CNCSim.state.stopped,null,{timeout:200000});
  s=await state();assert.equal(s.stopped.code,'M0',v+'×');assert.equal(s.cavDone,4,v+'× para na mesma parada');
 }
 // 5. M1 só para com "Parada opcional" ligada; M0 sempre para.
 await p.setInputFiles('#sim-fileInput',{name:'O9999.TAP',mimeType:'application/octet-stream',buffer:Buffer.from(TAP_M1,'latin1')});
 await p.waitForFunction(()=>CNCSim.state.geom&&CNCSim.state.program==='O9999.TAP',null,{timeout:60000});
 s=await state();assert.deepEqual(s.stops.map(x=>x.code),['M0'],'M1 desligado por padrão');assert.equal(s.stops[0].reason,'MEDIR');
 await playAt(1000);await p.waitForFunction(()=>CNCSim.state.stopped,null,{timeout:60000});assert.equal((await state()).stopped.code,'M0');
 await p.locator('#sim-detailsNav').evaluate(e=>e.open=true);await p.click('[data-sim-tab=sim]');await p.evaluate(()=>{CNCSim.pause();document.getElementById('sim-settings').open=true});await p.check('#sim-sM1');await p.click('#sim-applySettings');await p.waitForFunction(()=>document.getElementById('sim-busy').hidden&&CNCSim.state.geom,null,{timeout:60000});await p.waitForTimeout(300);
 s=await state();assert.deepEqual(s.stops.map(x=>x.code),['M1','M0'],'M1 ligado');
 await p.evaluate(()=>CNCSim.setTime(0));await playAt(1000);await p.waitForFunction(()=>CNCSim.state.stopped,null,{timeout:60000});
 assert.equal((await state()).stopped.code,'M1');
 // 6. Retomada visual: clique no 3D, já usinadas, só as faltantes, geometria original preservada.
 await open('O003.TAP');await p.click('#cncSim .sim-tabs button[data-sim-tab=resume]');await p.waitForTimeout(300);
 const pt=await p.evaluate(()=>CNCSim.cavityScreen(2));assert.ok(pt,'cavidade projetada');
 await p.mouse.click(pt.x,pt.y);await p.waitForTimeout(200);
 assert.deepEqual((await state()).resume.selected,[2],'cavidade clicada no 3D');
 await p.click('#sim-cavNone');for(const c of [1,2,3,4,5])await p.click(`#sim-resumePanel .cav-chip[data-cav="${c}"]`);
 await p.click('#sim-cavDoneAsk');await p.click('#sim-cavDoneYes');
 s=await state();assert.deepEqual(s.done,[1,2,3,4,5]);
 await p.click('#sim-cavMissing');assert.deepEqual((await state()).resume.selected,[6,7,8,9,10,11,12],'só as faltantes');
 await p.click('#sim-cavNone');for(const c of [6,9,12])await p.click(`#sim-resumePanel .cav-chip[data-cav="${c}"]`);
 await p.click('#sim-resumeGen');await p.waitForFunction(()=>CNCSim.state.resume.ok!==null,null,{timeout:90000});
 assert.equal((await state()).resume.ok,true,'verificação de percurso e modal preservada');
 await p.click('#sim-resumeSim');await p.waitForFunction(()=>CNCSim.state.kind==='resume'&&CNCSim.state.geom,null,{timeout:90000});
 s=await state();assert.equal(s.program,'O003_RETOMADA_C6_9_12.TAP');assert.equal(s.cavTotal,12,'as 12 cavidades desenhadas');assert.deepEqual(s.execIds,[6,9,12],'só as escolhidas executadas');
 assert.equal(s.setup.kind,'calcos','setup do original preservado');
 // 7. In-Process: só O005 (T8 Ø25) e O007 (T6), nunca O003. Programa único: piloto → M0 → demais.
 await open('O003.TAP');assert.equal((await state()).calibTab,false,'O003 sem In-Process');
 await open('O005.TAP');s=await state();assert.equal(s.calibTab,true);assert.equal(s.cavTotal,12,'O005: 12 cavidades físicas (3 passes)');
 await p.click('#cncSim .sim-tabs button[data-sim-tab=calib]');
 const calibPanel=()=>p.locator('#sim-calibPanel').textContent();
 // Sem registro dimensional no simulador (vai para o Processo).
 for(const sel of ['[data-m]','#sim-cMeasure','#sim-cCompBefore','#sim-cInstr','#sim-cBy','#sim-cValidate'])assert.equal(await p.locator(sel).count(),0,sel);
 assert.doesNotMatch(await calibPanel(),/Registro dimensional|Registrar medição|Responsável/);
 await p.selectOption('#sim-cPilotSel','3');assert.match(await calibPanel(),/Piloto 3[\s\S]*M0 · inspeção[\s\S]*11 cavidade\(s\) restante/);
 await p.click('#sim-calibGenFull');await p.waitForFunction(()=>CNCSim.state.kind==='calib'&&CNCSim.state.program==='O005_INPROCESS_PILOTO_C3_M00.TAP'&&CNCSim.state.geom,null,{timeout:120000});
 s=await state();assert.equal(s.execIds.length,12,'piloto + 11 demais, sem duplicar');assert.equal(s.cavTotal,12);
 assert.match(await calibPanel(),/Programa de teste conferido[\s\S]*Todos os passes e estratégias[\s\S]*G41\/G42\/G40[\s\S]*G43 e corretor H[\s\S]*Parada M00 para inspeção[\s\S]*Encerramento/);
 assert.equal(await p.locator('#sim-calibPanel .calib-checks li[data-ok="true"]').count(),10);assert.equal(await p.locator('#sim-exportTap').isDisabled(),false,'programa de teste conferido pode ser exportado');
 assert.equal(s.stops.length,1);assert.match(s.stops[0].reason,/CAVIDADE PILOTO 3/);
 const dl=p.waitForEvent('download');await p.click('#sim-exportTap');const file=await dl;assert.equal(file.suggestedFilename(),'O005_INPROCESS_PILOTO_C3_M00.TAP');
 const exported=fs.readFileSync(await file.path(),'latin1');assert.match(exported,/CALIBRACAO IN-PROCESS - PROGRAMA DE TESTE[\s\S]*PASSE 3 DE 3 ACABAMENTO 0,0_G41[\s\S]*PARADA PARA INSPECAO DA CAVIDADE PILOTO 3[\s\S]*M9\r?\nM5\r?\nM00[\s\S]*M30/);
 // A simulação para no M0 com a mensagem da inspeção e só continua pelo botão.
 await p.evaluate(()=>CNCSim.setTime(Math.max(0,CNCSim.state.stopTimes[0]-0.02)));await p.evaluate(()=>CNCSim.play());await p.waitForFunction(()=>CNCSim.state.stopped,null,{timeout:60000});
 assert.equal(await p.locator('#sim-stopTitle').textContent(),'Parada para inspeção da cavidade piloto');assert.match(await p.locator('#sim-stopDone').textContent(),/^1 de 12/);
 await p.click('#sim-continue');await p.waitForFunction(()=>!CNCSim.state.stopped,null,{timeout:10000});
 // Repasse só da piloto e alternativa "só as demais" continuam disponíveis.
 await p.click('#cncSim .sim-tabs button[data-sim-tab=calib]');await p.click('#sim-calibRepass');await p.waitForFunction(()=>CNCSim.state.kind==='calib'&&CNCSim.state.program==='O005_CALIB_REPASSE_C3_T2.TAP'&&CNCSim.state.geom,null,{timeout:120000});
 assert.deepEqual((await state()).execIds,[3]);
 await p.click('#cncSim .sim-tabs button[data-sim-tab=calib]');await p.locator('#sim-calibPanel details.calib-alt summary').click();await p.click('#sim-calibGenRest');await p.waitForFunction(()=>CNCSim.state.kind==='calib'&&CNCSim.state.program==='O005_CALIB_DEMAIS_C1-2_4-12.TAP'&&CNCSim.state.geom,null,{timeout:120000});
 s=await state();assert.equal(s.execIds.length,11);assert.ok(!s.execIds.includes(3),'demais cavidades sem a piloto');assert.equal(await p.locator('#sim-exportTap').isDisabled(),false);
 await open('O007.TAP');assert.equal((await state()).calibTab,true,'O007: In-Process dos raios');
 // 8. Inspeção dimensional na aba do Processo: não bloqueia o avanço; histórico acumulado; piloto do simulador sugerida.
 await p.click('.ds-sitenav a[data-site-view=processo]');await p.waitForFunction(()=>document.getElementById('cncSim').hidden);
 await p.evaluate(()=>{columbiaJourney.openOperationView();columbiaDemo.selectPhase(8);columbiaJourney.setComplete(8,true);columbiaJourney.render()});
 const action=()=>p.locator('#stageAction').textContent();
 assert.equal(await action(),'Ir para próxima etapa','inspeção nunca bloqueia o avanço');assert.equal(await p.locator('#stagePanel .sp-inspection').count(),0);
 await p.click('#stageInspect');await p.waitForFunction(()=>!document.getElementById('qualityPanel').hidden);
 assert.equal(await p.locator('#qiCav').inputValue(),'3','cavidade piloto do simulador sugerida');assert.match(await p.locator('#qualityPanel').textContent(),/105,600 a 105,800[\s\S]*243,300 a 243,500/);
 await p.fill('[data-qi="cav-b-105"]','105.95');await p.fill('[data-qi="cav-b-243"]','243.4');await p.click('#qiSave');
 await p.fill('[data-qi="cav-b-105"]','105.7');await p.fill('[data-qi="cav-b-243"]','243.45');await p.click('#qiSave');
 assert.equal(await p.locator('#qualityPanel .qi-hist tbody tr').count(),2,'medições acumulam');assert.match(await p.locator('#qualityPanel .qi-hist').textContent(),/Conforme[\s\S]*Não conforme/);
 const rec=await p.evaluate(()=>QualityStore.get('measurements',8).rounds);assert.deepEqual(rec.map(r=>[r.cavity,r.result,r.os,r.program]),[[3,'nao_conforme','OS 10-713','O005.TAP'],[3,'conforme','OS 10-713','O005.TAP']]);
 const hist=await p.evaluate(()=>document.querySelector('.qi-history')?.textContent||'');assert.match(hist,/Inspeção[\s\S]*O005\.TAP · cav\. 3/);assert.match(hist,/In-Process/);
 // O007 (raios): sem formulário nesta etapa.
 await p.evaluate(()=>{columbiaDemo.selectPhase(10);columbiaJourney.render()});await p.click('[data-tab="quality"]');assert.match(await p.locator('#qualityPanel').textContent(),/Sem inspeção dimensional prevista/);
 await p.evaluate(()=>{columbiaDemo.selectPhase(6);columbiaJourney.setComplete(6,true);columbiaJourney.render()});assert.equal(await action(),'Ir para próxima etapa');
 // 9. Melhoria contínua: sem promessa de certificação nem ganho inventado.
 await p.click('.ds-sitenav a[data-site-view=melhorias]');await p.waitForFunction(()=>!document.getElementById('melhorias').hidden);
 const ci=await p.locator('#melhorias').textContent();assert.match(ci,/não garante certificação/);assert.match(await p.locator('#ciResult').textContent(),/nenhuma economia é estimada/);
 assert.doesNotMatch(ci,/\d+\s?%\s*(de )?(economia|ganho|redução)/i);
 await p.screenshot({path:'artifacts/screens/melhorias-1440.png',fullPage:true});
 assert.deepEqual(errors,[],'sem erros no console');
 // 10. Celular: inspeção e simulador sem rolagem horizontal; play à vista.
 const m=await b.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,offline:true});const merr=[];m.on('pageerror',e=>merr.push(e.message));
 await m.goto(base+'/index.html');await m.waitForFunction(()=>window.columbiaJourney,null,{timeout:60000});
 await m.evaluate(()=>{columbiaJourney.openOperationView();columbiaDemo.selectPhase(8);columbiaJourney.setComplete(8,true);columbiaJourney.render()});
 await m.click('[data-tab="quality"]');assert.equal(await m.locator('#qiSave').isVisible(),true);assert.equal(await m.evaluate(()=>document.documentElement.scrollWidth),390);
 await m.goto(base+'/index.html#melhorias');await m.waitForTimeout(500);assert.equal(await m.evaluate(()=>document.documentElement.scrollWidth),390);
 await m.goto(base+'/index.html#simulador');await m.waitForFunction(()=>window.CNCSim,null,{timeout:60000});await m.evaluate(()=>CNCSim.loadExample('O003.TAP'));await m.waitForFunction(()=>CNCSim.state.geom,null,{timeout:90000});
 const L=await m.evaluate(()=>({play:document.getElementById('sim-play').getBoundingClientRect().bottom,h:innerHeight,w:document.documentElement.scrollWidth}));
 assert.ok(L.play<=L.h,'play visível sem rolar');assert.equal(L.w,390);
 await m.screenshot({path:'artifacts/screens/apresentacao-simulador-390.png'});
 assert.deepEqual(merr,[]);
 console.log('Apresentação ISO 9001 no navegador: ok');
}finally{await b.close()}})().catch(e=>{console.error(e);process.exit(1)});
