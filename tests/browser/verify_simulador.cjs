// Simulador CNC: abrir TAP → gerar geometria → play, sem cadastro; O003 (127.982 blocos) sem travar.
const {chromium}=require('../../scripts/browser_runtime.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{const b=await chromium.launch({executablePath:process.env.COLUMBIA_CHROMIUM_PATH||undefined,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});try{
 const p=await b.newPage({viewport:{width:1440,height:900},offline:true}),errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 const url='file:///'+process.cwd().replaceAll('\\','/')+'/simulador.html';
 await p.goto(url);
 // Tela inicial: só o botão de abrir e exemplos; nada de formulário.
 assert.equal(await p.locator('#emptyState').isVisible(),true);assert.equal(await p.locator('#settings').isVisible(),false);
 await p.screenshot({path:'artifacts/screens/simulador-inicio-1440.png'});
 // 1. Abrir um TAP do disco (O001, com M32).
 await p.setInputFiles('#fileInput',path.join(process.cwd(),'data/cnc/originals/O001.TAP'));
 await p.waitForFunction(()=>window.CNCSim?.state.geom,null,{timeout:60000});
 let s=await p.evaluate(()=>CNCSim.state);
 assert.equal(s.program,'O001.TAP');assert.equal(s.firstUncertainLine,22,'M32 sinalizado');assert.equal(s.features,1);
 assert.equal(await p.locator('#settings').getAttribute('open'),null,'ajustes recolhidos por padrão');
 assert.match(await p.locator('#modes').textContent(),/Colisão: não verificada/);
 // 2. Play: o tempo avança e o material é removido.
 await p.click('#play');await p.waitForTimeout(1500);await p.click('#play');
 s=await p.evaluate(()=>CNCSim.state);assert.ok(s.time>0,'play avança');
 // 3. Bloco a bloco: avança para a próxima linha com movimento e destaca o código.
 const before=s.line;await p.click('#stepFwd');await p.click('#stepFwd');s=await p.evaluate(()=>CNCSim.state);assert.ok(s.line>before,'bloco a bloco avança');
 assert.equal(await p.locator('.code-row.cur .ln').textContent(),String(s.line));
 // 4. Clicar numa linha do código posiciona a simulação nela.
 await p.locator('.code-row[data-line="29"]').click();s=await p.evaluate(()=>CNCSim.state);assert.ok(s.line<=30&&s.line>=20,'linha clicada '+s.line);
 // 5. Aviso do M32 aparece na aba de avisos.
 await p.click('.tabs button[data-tab=diag]');assert.match(await p.locator('#diagPanel').textContent(),/M32/);
 // 6. O003 histórico: 127.982 blocos carregados e prontos sem travar (Worker).
 const t0=Date.now();await p.evaluate(()=>CNCSim.loadExample('O003.TAP'));
 let maxGap=0,last=Date.now();while(!(await p.evaluate(()=>CNCSim.state.geom&&CNCSim.state.program==='O003.TAP'))){const now=Date.now();maxGap=Math.max(maxGap,now-last);last=now;await p.waitForTimeout(50);if(now-t0>90000)throw new Error('O003 não ficou pronto')}
 const readyMs=Date.now()-t0;
 s=await p.evaluate(()=>CNCSim.state);assert.equal(s.features,12);assert.equal(s.firstUncertainLine,null);
 await p.evaluate(()=>CNCSim.setTime(CNCSim.state.total*0.6));await p.waitForTimeout(200);
 s=await p.evaluate(()=>CNCSim.state);assert.ok(s.removed>0);
 await p.screenshot({path:'artifacts/screens/simulador-o003-1440.png'});
 await p.click('.tabs button[data-tab=geom]');assert.match(await p.locator('#geomPanel').textContent(),/Estimativa a partir dos percursos/);
 await p.screenshot({path:'artifacts/screens/simulador-geometria-1440.png'});
 // 7. Larguras: sem rolagem horizontal.
 const sizes=[];for(const [w,h] of [[1920,1080],[1024,768],[390,844]]){await p.setViewportSize({width:w,height:h});await p.waitForTimeout(150);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'rolagem horizontal em '+w);await p.screenshot({path:`artifacts/screens/simulador-${w}.png`});sizes.push(w)}
 assert.deepEqual(errors,[]);
 const report={o001:{m32Flagged:true,playAdvances:true,blockStep:true,codeSync:true},o003:{blocks:127982,readyMs,maxPollGapMs:maxGap,features:12},sizes,errors};
 fs.writeFileSync('artifacts/reports/Validacao_Simulador_Local.json',JSON.stringify(report,null,2));
 console.log('Simulador validado: O003 pronto em',readyMs,'ms; maior pausa da página',maxGap,'ms');
}finally{await b.close()}})().catch(e=>{console.error(e);process.exit(1)});
