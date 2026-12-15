// Simulador dentro do Processo (14/12/2026): largura total, controles visíveis, painel sem corte, tela cheia,
// 3D redimensiona com o painel; faceamento com último passe de acabamento (desbaste × acabamento, M0 "Virar insertos
// para o acabamento", exportação com a máquina de destino) e troca da máquina de destino sem mudar a OS.
const {chromium}=require('../../scripts/browser_runtime.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{const b=await chromium.launch({executablePath:process.env.COLUMBIA_CHROMIUM_PATH||undefined,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});try{
 const p=await b.newPage({viewport:{width:1440,height:900},offline:true,acceptDownloads:true}),errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 await p.goto('file:///'+process.cwd().replaceAll('\\','/')+'/index.html');await p.waitForFunction(()=>window.columbiaJourney&&window.columbiaDemo&&window.CNCSim,null,{timeout:60000});await p.evaluate(()=>columbiaDemo.cncReady);
 const state=()=>p.evaluate(()=>CNCSim.state),rect=s=>p.evaluate(s=>{const r=document.querySelector(s).getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height,b:r.bottom,r:r.right}},s);
 await p.fill('#receivedThickness','98');await p.click('#receivingAction');await p.click('#receivingAction');
 const stageBefore=await p.evaluate(()=>columbiaJourney.state().currentStage);
 // Botão da etapa abre o faceamento dentro do Processo.
 await p.click('[data-process-cnc="facing"]');await p.waitForSelector('#sim-fcGen',{timeout:120000});
 // Layout: o simulador ocupa a largura do conteúdo, sem coluna vazia; o reprodutor fica na tela.
 const main=await rect('.pc-shell .main'),ws=await rect('#processCncWorkspace'),sim=await rect('#cncSim'),player=await rect('#sim-player');
 assert.ok(Math.abs(ws.w-main.w)<=2,'simulador na largura do conteúdo ('+ws.w+' de '+main.w+')');assert.ok(Math.abs(sim.w-ws.w)<=2);
 assert.ok(player.b<=900+1,'controles de reprodução visíveis ('+player.b+')');assert.equal(await p.locator('.side-col').isVisible(),false);
 // Painel: todos os campos alcançáveis na rolagem do próprio painel, sem rolagem horizontal.
 assert.equal(await p.evaluate(()=>{const s=document.getElementById('sim-side');return s.scrollWidth<=s.clientWidth+1}),true);
 // 3D acompanha a abertura e o fechamento do painel.
 const withPanel=(await rect('#sim-stage')).w;await p.click('#sim-closePanel');await p.waitForTimeout(300);const noPanel=(await rect('#sim-stage')).w;
 assert.ok(noPanel>withPanel+200,'3D ocupa o espaço do painel fechado');
 assert.equal(await p.evaluate(()=>{const c=document.querySelector('#sim-stage canvas');return Math.abs(c.getBoundingClientRect().width-document.getElementById('sim-stage').clientWidth)<=2}),true,'canvas redimensionado');
 await p.click('#sim-facingTab');await p.waitForSelector('#sim-fcGen');
 // Tela cheia e volta (Esc).
 await p.click('#processCncFull');await p.waitForTimeout(300);let full=await rect('#processCncWorkspace');
 assert.ok(full.x===0&&full.y===0&&Math.abs(full.w-1440)<=1&&Math.abs(full.h-900)<=1,'tela cheia');assert.ok((await rect('#sim-player')).b<=901);
 await p.keyboard.press('Escape');await p.waitForTimeout(200);assert.equal(await p.locator('#processCncFull').getAttribute('aria-pressed'),'false');
 // Máquina de destino: padrão é a do processo.
 assert.equal(await p.locator('#sim-targetMachine').inputValue(),'mini-portal');
 // Último passe de acabamento: campos só aparecem quando ativado.
 assert.equal(await p.locator('#sim-fcFinishBox').count(),0);
 await p.fill('#sim-fcZ1','-2.05');await p.locator('#sim-fcZ1').press('Tab');await p.click('[data-fc-step="0.5"]');
 await p.check('#sim-fcFinish');await p.waitForSelector('#sim-fcFinishBox');
 assert.equal(await p.locator('#sim-fcFinStock').inputValue(),'0.2');assert.equal(await p.locator('#sim-fcFinRpm').inputValue(),'900');
 assert.equal(await p.locator('[data-fc-feed="60"]').getAttribute('aria-pressed'),'true');assert.equal(await p.locator('#sim-fcFinStop').isChecked(),true);
 const list=await p.locator('#sim-facingPanel .fc-list li').allTextContents();assert.equal(list.length,5);assert.match(list[3],/Z-1,85/);assert.match(list[3],/virar insertos para o acabamento/);assert.match(list[4],/Z-2,05.*acabamento S900.*F600 \(60%\)/);
 await p.click('[data-fc-feed="50"]');assert.match((await p.locator('#sim-facingPanel .fc-list li').allTextContents())[4],/F500 \(50%\)/);await p.click('[data-fc-feed="60"]');
 const stBefore=await rect('#sim-stage'),plBefore=await rect('#sim-player'),scBefore=await p.evaluate(()=>scrollY);
 await p.click('#sim-fcGen');await p.waitForFunction(()=>CNCSim.state.kind==='facing'&&CNCSim.state.geom,null,{timeout:120000});await p.waitForTimeout(300);
 // Gerar o multipasse não redimensiona a tela: 3D, reprodutor e rolagem da página ficam onde estavam.
 {const st=await rect('#sim-stage'),pl=await rect('#sim-player');assert.ok(Math.abs(st.y-stBefore.y)<=1&&Math.abs(st.h-stBefore.h)<=1,'3D estável ao gerar ('+JSON.stringify([stBefore,st])+')');
  assert.ok(Math.abs(pl.y-plBefore.y)<=1,'reprodutor estável');assert.equal(await p.evaluate(()=>scrollY),scBefore,'página não pula')}
 let s=await state();assert.equal(s.program,'O001_MULTIPASSE_5P_Z-2_05_ACAB.TAP');assert.equal(s.facing.exportable,true,String(s.facing.blocked));
 assert.deepEqual(s.facing.passes.map(x=>x.finish),[false,false,false,false,true]);assert.deepEqual(s.facing.stops,[4]);assert.equal(s.facing.target,'mini-portal');
 const panel=await p.locator('#sim-facingPanel').textContent();assert.match(panel,/Último passe de acabamento/);assert.match(panel,/S900 · F600 \(60% de F1000\)/);
 // Simulação para no M0 antes do acabamento com a mensagem pedida.
 await p.evaluate(()=>CNCSim.setTime(Math.max(0,CNCSim.state.stopTimes[0]-0.02)));await p.evaluate(()=>CNCSim.play());await p.waitForFunction(()=>CNCSim.state.stopped,null,{timeout:60000});
 assert.equal(await p.locator('#sim-stopTitle').textContent(),'Virar insertos para o acabamento');assert.match(await p.locator('#sim-stopNext').textContent(),/Passe 5 · Z-2,05 · acabamento/);
 await p.click('#sim-continue');await p.waitForFunction(()=>!CNCSim.state.stopped,null,{timeout:10000});await p.evaluate(()=>CNCSim.pause());
 const [dl]=await Promise.all([p.waitForEvent('download'),p.click('#sim-exportTap')]);assert.equal(dl.suggestedFilename(),'O001_MULTIPASSE_5P_Z-2_05_ACAB.TAP');
 const txt=fs.readFileSync(await dl.path(),'latin1');assert.match(txt,/\(MAQUINA DE DESTINO MINI PORTAL - COMANDO NAO LEVANTADO\)/);assert.match(txt,/M00\(VIRAR INSERTOS PARA O ACABAMENTO/);assert.match(txt,/N19G1X557\.45F600/);
 // Outra máquina de destino: prévia e simulação, exportação bloqueada (G53 da Mini Portal); a OS continua na Mini Portal.
 await p.click('#sim-facingBack');await p.waitForFunction(()=>CNCSim.state.program==='O001.TAP'&&CNCSim.state.geom&&CNCSim.state.tab==='facing'&&!document.getElementById('sim-side').hidden,null,{timeout:90000});
 await p.selectOption('#sim-targetMachine','portal-2');assert.match(await p.locator('#sim-targetNote').textContent(),/Mitsubishi M80A.*exportação bloqueada/);
 // Cabeçalho coerente (15/12): o simulador mostra a máquina de destino; a barra da OS mantém a máquina da OS e mostra o destino.
 assert.match(await p.locator('#sim-osLabel').textContent(),/Máquina de destino: PORTAL 2$/);assert.doesNotMatch(await p.locator('#sim-osLabel').textContent(),/· MINI PORTAL ·/);
 assert.equal(await p.locator('#osBar .osbar-target').textContent(),'Simulador: destino PORTAL 2');
 assert.match(await p.locator('#sim-facingPanel').textContent(),/PORTAL 2:.*exportação bloqueada/s);assert.match(await p.locator('#sim-facingPanel').textContent(),/posição de troca da PORTAL 2/);
 assert.equal(await p.evaluate(()=>document.querySelector('#sim-stage canvas')&&CNCSim.state.target),'portal-2');
await p.click('#sim-fcGen');await p.waitForFunction(()=>CNCSim.state.kind==='facing'&&CNCSim.state.geom,null,{timeout:120000});
 s=await state();assert.equal(s.program,'O001_MULTIPASSE_5P_Z-2_05_ACAB_PORTAL2.TAP');assert.equal(s.facing.exportable,false);assert.match(s.facing.blocked[0],/escrito para a MINI PORTAL.*G53/);
 assert.equal(await p.locator('#sim-exportTap').isDisabled(),true);assert.match(await p.locator('#osBar').textContent(),/MINI PORTAL/);
 assert.equal(await p.evaluate(()=>OPERATOR_CONFIG.machine_id),'mini-portal','máquina da OS não muda');
 // Volta ao Processo na mesma etapa, com o Como fazer.
 await p.click('#processCncClose');await p.waitForTimeout(50);assert.equal(await p.locator('#osBar .osbar-target').count(),0,'destino some ao fechar o simulador');assert.equal(await p.evaluate(()=>columbiaJourney.state().currentStage),stageBefore);assert.equal(await p.locator('#stageHow').isVisible(),true);
 await p.screenshot({path:'artifacts/screens/simulador-integrado-1440.png'});
 // M32 (linha 22 do O001): sinalizado e explicado no painel, sem bloquear a geração.
 await p.evaluate(()=>CNCSim.openInProcess('O001.TAP','facing'));await p.waitForFunction(()=>CNCSim.state.program==='O001.TAP'&&document.getElementById('sim-fcGen'),null,{timeout:90000});
 assert.match(await p.locator('#sim-facingPanel .fc-m32').textContent(),/Linha 22 · M32: código que o simulador não interpreta/);
 // In-Process e Retomar seguem a mesma máquina de destino: outra máquina gera prévia, mas não exporta.
 await p.click('[data-step="8"]').catch(()=>{});await p.evaluate(()=>CNCSim.openInProcess('O005.TAP','calib'));await p.waitForFunction(()=>CNCSim.state.program==='O005.TAP'&&CNCSim.state.geom&&document.getElementById('sim-calibGenFull'),null,{timeout:120000});
 await p.selectOption('#sim-targetMachine','portal-1');await p.click('#sim-calibPanel [data-pilot="2"]');await p.click('#sim-calibGenFull');
 await p.waitForFunction(()=>CNCSim.state.kind==='calib'&&CNCSim.state.geom,null,{timeout:120000});s=await state();
 assert.match(s.program,/_PORTAL1\.TAP$/);assert.equal(await p.locator('#sim-exportTap').isDisabled(),true);assert.match(await p.locator('#sim-calibPanel').textContent(),/Bloqueia:.*MINI PORTAL/s);
 await p.evaluate(()=>CNCSim.loadExample('O003.TAP'));await p.waitForFunction(()=>CNCSim.state.program==='O003.TAP'&&CNCSim.state.geom,null,{timeout:120000});
 await p.selectOption('#sim-targetMachine','portal-1');await p.click('#cncSim .sim-tabs button[data-sim-tab=resume]');await p.click('#sim-resumePanel [data-cav="5"]');
 await p.click('#sim-resumeGen');await p.waitForFunction(()=>CNCSim.state.resume&&CNCSim.state.resume.candidate!==null,null,{timeout:120000});
 assert.equal(await p.locator('#sim-exportTap').isDisabled(),true,'retomada para outra máquina não exporta');assert.match(await p.locator('#sim-resumePanel').textContent(),/MINI PORTAL.*G53/s);
 // Portal 1 (14/12/2026): TAP de processo da Portal 1, paradas a cada 2 passes e antes do acabamento na posição G53
 // cadastrada (X/Y e depois Z), simulação para no M0 com Continuar, exportação liberada com a máquina no cabeçalho.
 {const bytes=fs.readFileSync('data/cnc/originals/O001.TAP');
  await p.evaluate(b=>CNCSim.openLocal('O001.TAP',new Uint8Array(b),{machineId:'portal-1',label:'teste',setupTitle:'Processo de teste · Portal 1',fix:'fixação de teste'},'facing'),[...bytes]);
  await p.waitForFunction(()=>CNCSim.state.program==='O001.TAP'&&CNCSim.state.geom&&document.getElementById('sim-fcGen'),null,{timeout:120000});
  assert.equal(await p.locator('#sim-targetMachine').inputValue(),'portal-1');
  await p.fill('#sim-fcZ0','-1');await p.locator('#sim-fcZ0').press('Tab');await p.fill('#sim-fcZ1','-2');await p.locator('#sim-fcZ1').press('Tab');await p.click('[data-fc-step="0.2"]');
  await p.selectOption('#sim-fcStop','2');if(!(await p.locator('#sim-fcFinish').isChecked()))await p.check('#sim-fcFinish');await p.waitForSelector('#sim-fcFinishBox');
  assert.equal(await p.locator('#sim-fcFinRpm').inputValue(),'900');assert.equal(await p.locator('[data-fc-feed="60"]').getAttribute('aria-pressed'),'true');
  assert.match(await p.locator('#sim-facingPanel').textContent(),/posição de troca da PORTAL 1/);
  await p.click('#sim-fcGen');await p.waitForFunction(()=>CNCSim.state.kind==='facing'&&CNCSim.state.geom,null,{timeout:120000});
  s=await state();assert.equal(s.facing.exportable,true,String(s.facing.blocked));assert.equal(s.facing.target,'portal-1');assert.ok(s.facing.stops.length>=2);
  assert.match(await p.locator('#sim-facingPanel').textContent(),/Ida e volta da posição de troca/);
  await p.evaluate(()=>CNCSim.setTime(Math.max(0,CNCSim.state.stopTimes[0]-0.02)));await p.evaluate(()=>CNCSim.play());await p.waitForFunction(()=>CNCSim.state.stopped,null,{timeout:60000});
  assert.match(await p.locator('#sim-stopNote').textContent(),/PORTAL 1 \(G53G0X-74\.277Y-1696\.939 · G53G0Z-457\.692\)/);
  await p.click('#sim-continue');await p.waitForFunction(()=>!CNCSim.state.stopped,null,{timeout:10000});await p.evaluate(()=>CNCSim.pause());
  const [d1]=await Promise.all([p.waitForEvent('download'),p.click('#sim-exportTap')]);assert.doesNotMatch(d1.suggestedFilename(),/PORTAL/);
  const t1=fs.readFileSync(await d1.path(),'latin1');assert.match(t1,/\(MAQUINA DE DESTINO PORTAL 1 - COMANDO MITSUBISHI M80A\)/);
  assert.match(t1,/G53G0X-74\.277Y-1696\.939\r\nG53G0Z-457\.692\r\nM00\(VIRAR/);assert.doesNotMatch(t1,/1497\.876|406\.281/);
  assert.doesNotMatch(t1.split(/\r\n/).filter(l=>/^G53G0/.test(l)).join(' '),/X[^ ]*Y[^ ]*Z/,'nunca X, Y e Z no mesmo bloco')}
 assert.deepEqual(errors,[]);console.log('Simulador integrado: largura total, reprodutor visível, painel e 3D redimensionados, tela cheia, acabamento (desbaste × acabamento, M0, F só no corte, exportação com máquina), máquina de destino sem mudar a OS (faceamento, In-Process e Retomar) M32 explicado, tela estável ao gerar e Portal 1 com parada G53 cadastrada: OK');
}finally{await b.close()}})().catch(e=>{console.error(e);process.exit(1)});
