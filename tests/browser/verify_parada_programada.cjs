// Parada programada para troca/giro de insertos (12/12/2026): máquina Portal 2 → O003 → paradas depois das
// cavidades (a cada N e clique) em amarelo → simulação da ida à troca e da volta com M00 → exportação do TAP de teste.
// Máquina sem posição cadastrada: cadastro local possível, exportação bloqueada sem conferência.
const {chromium}=require('../../scripts/browser_runtime.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{const b=await chromium.launch({executablePath:process.env.COLUMBIA_CHROMIUM_PATH||undefined,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});try{
 const p=await b.newPage({viewport:{width:1440,height:900},offline:true,acceptDownloads:true}),errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 const base='file:///'+process.cwd().replaceAll('\\','/');
 await p.goto(base+'/index.html#simulador');await p.waitForFunction(()=>window.CNCSim,null,{timeout:60000});
 const state=()=>p.evaluate(()=>CNCSim.state);
 await p.evaluate(()=>CNCSim.loadExample('O003.TAP'));await p.waitForFunction(()=>CNCSim.state.geom&&CNCSim.state.program==='O003.TAP',null,{timeout:90000});
 await p.click('#cncSim .sim-tabs button[data-sim-tab=stops]');
 assert.match(await p.locator('#sim-stopsTab').textContent(),/Parada programada/);
 // Máquina de destino: padrão é a do Processo (Mini Portal, sem posição de troca): só a demonstração M0.
 assert.equal(await p.locator('#sim-targetMachine').inputValue(),'mini-portal');
 assert.match(await p.locator('#sim-planSim').textContent(),/\(M0\)/);
 // Portal 1 (mesmo perfil base da Portal 2): só a posição dela (14/12), sem retração Z de peça: parada por cavidade bloqueada.
 await p.selectOption('#sim-targetMachine','portal-1');assert.match(await p.locator('#sim-stopsPanel').textContent(),/PORTAL 1: posição de troca incompleta \(falta retração Z/);assert.doesNotMatch(await p.locator('#sim-stopsPanel').textContent(),/1497/);
 // Portal 2 como destino do O003 (escrito para a Mini Portal): prévia e simulação, mas exportação bloqueada pelos G53 da origem.
 await p.selectOption('#sim-targetMachine','portal-2');
 assert.match(await p.locator('#sim-targetNote').textContent(),/exportação bloqueada/);
 await p.fill('#sim-every','4');await p.click('#sim-everyApply');await p.click('#sim-planSim');
 await p.waitForFunction(()=>CNCSim.state.kind==='stopprog'&&CNCSim.state.geom,null,{timeout:120000});
 let s=await state();assert.equal(s.program,'O003_PARADA_TESTE_C4_8_PORTAL2.TAP');assert.equal(s.toolStop.exportable,false);assert.equal(await p.locator('#sim-exportTap').isDisabled(),true);
 assert.match(await p.locator('#sim-stopsPanel').textContent(),/escrito para a MINI PORTAL.*G53.*não são reaproveitadas/s);
 assert.equal(await p.locator('#sim-targetMachine').isDisabled(),true,'programa gerado fica com a máquina para a qual foi gerado');
 // Mini Portal sem posição: cadastro local sem conferência simula, mas não exporta; Portal 2 continua igual.
 await p.click('#sim-planBack');await p.waitForFunction(()=>CNCSim.state.program==='O003.TAP'&&CNCSim.state.geom&&!document.getElementById('sim-targetMachine').disabled,null,{timeout:90000});
 await p.selectOption('#sim-targetMachine','mini-portal');assert.equal(await p.locator('#sim-stopsPanel .stop-cfg').getAttribute('open'),'');
 await p.fill('#sim-cfgRetract','150');await p.fill('#sim-cfgY','-1000');await p.fill('#sim-cfgZ','-300');await p.click('#sim-cfgSave');
 assert.match(await p.locator('#sim-stopsPanel .stop-pos').textContent(),/sem conferência/);
 await p.click('#sim-planSim');await p.waitForFunction(()=>CNCSim.state.kind==='stopprog'&&CNCSim.state.geom,null,{timeout:120000});
 s=await state();assert.equal(s.toolStop.machine,'mini-portal');assert.equal(s.toolStop.exportable,false);assert.equal(await p.locator('#sim-exportTap').isDisabled(),true);
 assert.match(await p.locator('#sim-stopsPanel').textContent(),/conferência dos valores/);
 const saved=await p.evaluate(()=>JSON.parse(localStorage.getItem('columbia-sim-parada-maquinas-v1')));assert.equal(saved.local['portal-2'],undefined,'Portal 2 não recebe valores de outra máquina');
 // Programa de um processo da Portal 2 (o mesmo O003 como programa de teste local): exporta com a posição da própria Portal 2.
 const bytes=[...fs.readFileSync(path.join(process.cwd(),'data/cnc/originals/O003.TAP'))];
 await p.evaluate(b=>CNCSim.openLocal('O003.TAP',new Uint8Array(b),{machineId:'portal-2',label:'teste',setupTitle:'Processo de teste · Portal 2',fix:'fixação de teste'},'stops'),bytes);
 await p.waitForFunction(()=>CNCSim.state.program==='O003.TAP'&&CNCSim.state.kind!=='stopprog'&&CNCSim.state.geom&&document.getElementById('sim-planSim'),null,{timeout:120000});
 assert.equal(await p.locator('#sim-targetMachine').inputValue(),'portal-2');
 const pos=await p.locator('#sim-stopsPanel .stop-pos').textContent();assert.match(pos,/Y−1\.497,876/);assert.match(pos,/Z−406,281/);assert.match(pos,/X mantém/);assert.match(pos,/Z150/);
 await p.fill('#sim-every','4');await p.click('#sim-everyApply');
 assert.deepEqual(await p.locator('#sim-stopsPanel .cav-chip.stop b').allTextContents(),['4','8']);
 // Seleção manual: chip e clique no 3D.
 await p.click('[data-stopcav="6"]');assert.deepEqual(await p.locator('#sim-stopsPanel .cav-chip.stop b').allTextContents(),['4','6','8']);
 const pt=await p.evaluate(()=>CNCSim.cavityScreen(6));await p.mouse.click(pt.x,pt.y);
 await p.waitForFunction(()=>document.querySelectorAll('#sim-stopsPanel .cav-chip.stop').length===2);
 assert.equal((await state()).selectionColor,'#f2b705','paradas em amarelo no 3D');
 assert.match(await p.locator('#sim-planSim').textContent(),/parada programada/);
 await p.click('#sim-planSim');await p.waitForFunction(()=>CNCSim.state.kind==='stopprog'&&CNCSim.state.geom,null,{timeout:120000});
 s=await state();assert.equal(s.program,'O003_PARADA_TESTE_C4_8.TAP');assert.equal(s.toolStop.exportable,true);assert.deepEqual(s.toolStop.stops,[4,8]);
 assert.equal(s.toolStop.trip,2,'ida e volta das duas paradas no 3D');assert.equal(s.stops.length,2,'dois M00');assert.equal(s.cavTotal,12);
 assert.equal(await p.locator('#sim-exportTap').isDisabled(),false);
 const panel=await p.locator('#sim-stopsPanel').textContent();assert.match(panel,/Programa de TESTE/);assert.match(panel,/Parada programada validada fisicamente na PORTAL 2 \(15\/12\/2026, Gustavo\).*programa de teste/);assert.match(panel,/bloco a bloco/);
 assert.match(await p.locator('#sim-alerts').textContent(),/Programa de teste/);
 // Simulação completa: para em cada M00 já na posição de troca (fora da peça em −Y), volta e termina.
 await p.evaluate(()=>{document.getElementById('sim-speed').value='1000';CNCSim.play()});
 await p.waitForFunction(()=>CNCSim.state.stopped,null,{timeout:180000});s=await state();
 assert.equal(s.cavDone,4);assert.equal(s.stopped.code,'M0');assert.match(s.stopped.reason,/TROCAR OU GIRAR INSERTOS T3/);
 assert.ok(s.toolPos.y<s.toolStop.change[1]+1e-6&&s.toolPos.y<-200,'ferramenta na posição de troca (esquemática, −Y)');
 assert.match(await p.locator('#sim-stopCard').textContent(),/posição de troca da PORTAL 2/);
 await p.click('#sim-continue');await p.waitForFunction(()=>CNCSim.state.stopped&&CNCSim.state.cavDone===8,null,{timeout:180000});
 await p.click('#sim-continue');await p.waitForFunction(()=>!CNCSim.state.playing&&!CNCSim.state.stopped,null,{timeout:180000});
 s=await state();assert.ok(s.time>=s.total-1e-6);assert.equal(s.cavDone,12,'nenhuma cavidade pulada');
 // Exportação: cópia com todas as linhas do original + blocos da parada.
 const [dl]=await Promise.all([p.waitForEvent('download'),p.click('#sim-exportTap')]);assert.equal(dl.suggestedFilename(),'O003_PARADA_TESTE_C4_8.TAP');
 const out=fs.readFileSync(await dl.path(),'latin1').split('\r\n');const orig=fs.readFileSync(path.join(process.cwd(),'data/cnc/originals/O003.TAP'),'latin1').split('\r\n');
 let k=0;for(const l of out)if(k<orig.length&&l===orig[k])k++;assert.equal(k,orig.length,'original inteiro e em ordem');
 assert.equal(out.length-orig.length,7+2*14,'só cabeçalho (com a máquina de destino) e blocos das paradas');assert.match(out[1],/PROGRAMA DE TESTE/);
 assert.ok(out.includes('(MAQUINA DE DESTINO PORTAL 2 - COMANDO MITSUBISHI M80A)'),'máquina de destino no arquivo');
 await p.click('#sim-stopsPanel summary');assert.match(await p.locator('#sim-stopsPanel .stop-diff').first().textContent(),/\+ G53G0Y-1497\.876/);
 await p.screenshot({path:'artifacts/screens/parada-programada-1440.png'});
 assert.deepEqual(errors,[]);console.log('Parada programada: Portal 2 carregada do cadastro, paradas 4 e 8 em amarelo, ida/volta e M00 simulados, TAP de teste exportado com o original intacto e a máquina no cabeçalho, O003 da Mini Portal bloqueado para a Portal 2, Mini Portal sem conferência bloqueada: OK');
}finally{await b.close()}})().catch(e=>{console.error(e);process.exit(1)});
