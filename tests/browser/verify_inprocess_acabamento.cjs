// Teste real de 16/12/2026 (O005 de 34 cavidades com G05, Portal 1): aqui a variante sintética do O005 do repositório com
// G05 P10000, aberta como TAP avulso (fora do plano da OS). Fluxo In-Process de acabamento: botão ao lado de Retomar e
// Parada programada, seleção da cavidade no 3D, todos os passes, conferência (com G05), simulação que não marca nada como
// usinado, exportação, "Usinada na máquina", medição, aprovação, programa das restantes e repasse. Também: aviso de rápido
// no material com o bruto estimado e a peça anterior (O003, desbaste) carregada.
const {chromium}=require('../../scripts/browser_runtime.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs');
const {o005G05}=require('../fixtures/simulador/o005_g05.cjs');
(async()=>{const b=await chromium.launch({executablePath:process.env.COLUMBIA_CHROMIUM_PATH||undefined,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});try{
 const p=await b.newPage({viewport:{width:1440,height:900},offline:true,acceptDownloads:true}),errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 await p.goto('file:///'+process.cwd().replaceAll('\\','/')+'/index.html#simulador');await p.waitForFunction(()=>window.CNCSim,null,{timeout:60000});
 const text=o005G05({where:'g43'});
 await p.setInputFiles('#sim-fileInput',{name:'O005.TAP',mimeType:'application/octet-stream',buffer:Buffer.from(text,'latin1')});
 await p.waitForFunction(()=>CNCSim.state.program==='O005.TAP'&&CNCSim.state.geom,null,{timeout:180000});
 // Botão In-Process ao lado de Retomar e Parada programada.
 const tabs=await p.locator('#sim-actions > button[data-sim-tab]:not([hidden])').evaluateAll(n=>n.map(x=>x.textContent.trim()));
 assert.deepEqual(tabs.slice(0,3),['Retomar','Parada programada','In-Process']);
 await p.click('#sim-calibTab');
 const panel=p.locator('#sim-calibPanel');
 assert.equal(await p.locator('#sim-panelTitle').textContent(),'In-Process · acabamento');assert.match(await panel.locator('.calib-head').textContent(),/O005\.TAP · T8 · Ø25 · 3 passe\(s\): ACABAMENTO 0,3_G41 · ACABAMENTO 0,1_G41 · ACABAMENTO 0,0_G41/);
 assert.equal(await panel.locator('[data-ip-cav]').count(),12);
 // 1. Cavidade 11 pelo 3D.
 const pt=await p.evaluate(()=>CNCSim.cavityScreen(11));await p.mouse.click(pt.x,pt.y);
 assert.equal(await panel.locator('[data-ip-cav="11"]').getAttribute('aria-pressed'),'true');
 assert.match(await panel.locator('.ip-sum').textContent(),/Cavidade\(s\) 11 · todos os 3 passes$/);
 // 2–3. Gera e confere (G05 incluído).
 await p.click('#sim-ipGen');await p.waitForFunction(()=>CNCSim.state.kind==='calib'&&CNCSim.state.geom,null,{timeout:180000});
 assert.equal(await p.evaluate(()=>CNCSim.state.program),'O005_INPROCESS_C11.TAP');
 const card=panel.locator('.calib-check.ok');assert.match(await card.textContent(),/Programa de teste conferido/);
 assert.match(await card.textContent(),/G05 \(alta velocidade\/alta precisão\).*mesmo G05 do original em todos os cortes/);
 assert.equal(await panel.locator('.calib-checks li[data-ok=false]').count(),0);
 // 4. Simular até o fim não marca nada como usinado.
 await p.evaluate(()=>CNCSim.setTime(CNCSim.state.total));await p.evaluate(()=>CNCSim.materialIdle());
 assert.equal(await panel.locator('[data-ip-machined]').count(),0,'sem exportação, não há "Usinada"');
 assert.equal(await panel.locator('[data-ip-cav="11"] small').textContent(),'gerada');
 // Aviso de rápido no material: com o laser desligado, a descida copiada do original cai no bruto estimado.
 await p.evaluate(()=>{document.querySelector('#sim-detailsNav').open=true});await p.click('#sim-detailsNav button[data-sim-tab=geom]');
 await p.uncheck('#sim-laserOpen');await p.evaluate(()=>CNCSim.setTime(CNCSim.state.total));await p.evaluate(()=>CNCSim.materialIdle());
 await p.waitForFunction(()=>/Rápido dentro do material/.test(document.getElementById('sim-alerts').textContent),null,{timeout:30000});
 assert.match(await p.locator('#sim-alerts').textContent(),/bloco N1969 copiado do original O005\.TAP: o original faz o mesmo movimento\. O material simulado é o bruto estimado/);
 const [fc]=await Promise.all([p.waitForEvent('filechooser'),p.click('#sim-alerts [data-prior-open]')]);await fc.setFiles('data/cnc/originals/O003.TAP');
 await p.waitForFunction(()=>/depois de O003\.TAP/.test(document.getElementById('sim-modes').textContent),null,{timeout:60000});
 await p.evaluate(()=>CNCSim.setTime(0));await p.evaluate(()=>CNCSim.setTime(CNCSim.state.total));await p.evaluate(()=>CNCSim.materialIdle());await p.waitForTimeout(300);
 assert.doesNotMatch(await p.locator('#sim-alerts').textContent(),/Rápido dentro do material/,'com o desbaste anterior, a descida cai no vazio');
 await p.click('#sim-calibTab');
 // 5. Exportar: TAP com G05 do original.
 const [d1]=await Promise.all([p.waitForEvent('download'),p.click('#sim-exportTap')]);assert.equal(d1.suggestedFilename(),'O005_INPROCESS_C11.TAP');
 const t1=fs.readFileSync(await d1.path(),'latin1');assert.match(t1,/G05P10000/);assert.match(t1,/PROGRAMA DE TESTE/);assert.doesNotMatch(t1,/NaN/);
 // 6–8. Usinada (ação do operador), medição, aprovação.
 await panel.locator('[data-ip-machined="11"]').click();
 assert.equal(await panel.locator('[data-ip-approve="11"]').isDisabled(),true,'aprovar exige medição');
 assert.equal(await p.locator('#sim-ipRest').isDisabled(),true);
 const form=panel.locator('[data-ip-form="11"]');await form.locator('[data-f=label]').fill('105,7');await form.locator('[data-f=value]').fill('105.68');await form.locator('[data-f=correction]').fill('D8 desgaste -0,01');
 await panel.locator('[data-ip-measure="11"]').click();
 assert.match(await panel.locator('[data-ip-row="11"] .ip-rounds').textContent(),/105,7: 105,68 mm · correção: D8 desgaste -0,01/);
 await panel.locator('[data-ip-approve="11"]').click();
 assert.equal(await panel.locator('[data-ip-cav="11"] small').textContent(),'aprovada');
 // 9. Restantes: as 11 sem usinagem.
 assert.match(await panel.locator('.ip-step').last().textContent(),/11 de 12 sem usinagem registrada: 1–10, 12/);
 await p.click('#sim-ipRest');await p.waitForFunction(()=>CNCSim.state.program==='O005_INPROCESS_RESTANTES_C1-10_12.TAP'&&CNCSim.state.geom,null,{timeout:180000});
 assert.equal(await panel.locator('.calib-checks li[data-ok=false]').count(),0);
 const [d2]=await Promise.all([p.waitForEvent('download'),p.click('#sim-exportTap')]);assert.equal(d2.suggestedFilename(),'O005_INPROCESS_RESTANTES_C1-10_12.TAP');
 // Repasse: a mesma cavidade de novo vira tentativa 2.
 // (o programa das restantes está aberto: gerar volta ao original sozinho)
 await panel.locator('[data-ip-cav="11"]').click();assert.match(await panel.locator('.ip-sum').textContent(),/repasse \(tentativa 2\)/);
 await p.click('#sim-ipGen');await p.waitForFunction(()=>CNCSim.state.program==='O005_INPROCESS_C11_T2.TAP'&&CNCSim.state.geom,null,{timeout:180000});
 assert.equal(await panel.locator('.calib-checks li[data-ok=false]').count(),0);
 await p.screenshot({path:'/tmp/inprocess-acabamento.png'});
 assert.deepEqual(errors,[]);console.log('In-Process de acabamento (TAP avulso com G05): seleção no 3D, todos os passes, conferência com G05, simulação sem marcar usinada, rápido no material com bruto e peça anterior, exportação, usinada, medição, aprovação, restantes e repasse: OK');
}finally{await b.close()}})().catch(e=>{console.error(e);process.exit(1)});
