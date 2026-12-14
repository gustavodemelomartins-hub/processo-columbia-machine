// Simulador CNC dentro do site do Processo (index.html#simulador): abrir TAP → geometria → play,
// jornada intacta ao trocar de vista, "Simular programa" na etapa, material igual em qualquer velocidade.
const {chromium}=require('../../scripts/browser_runtime.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{const b=await chromium.launch({executablePath:process.env.COLUMBIA_CHROMIUM_PATH||undefined,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});try{
 const p=await b.newPage({viewport:{width:1440,height:900},offline:true}),errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 const base='file:///'+process.cwd().replaceAll('\\','/');
 // 0. O endereço antigo continua valendo: simulador.html leva à vista Simulador do mesmo site.
 await p.goto(base+'/simulador.html');await p.waitForFunction(()=>window.CNCSim&&location.hash==='#simulador',null,{timeout:60000});
 assert.match(p.url(),/index\.html#simulador$/);
 assert.equal(await p.locator('#cncSim').isVisible(),true);assert.equal(await p.locator('#operations').isVisible(),false,'jornada oculta na vista Simulador');
 assert.equal(await p.locator('.ds-sitenav a[aria-current=page]').textContent(),'Simulador CNC');
 // Tela inicial: só abrir e programas; nada de formulário.
 assert.equal(await p.locator('#sim-emptyState').isVisible(),true);assert.equal(await p.locator('#sim-settings').isVisible(),false);
 await p.screenshot({path:'artifacts/screens/simulador-inicio-1440.png'});
 // 1. Abrir um TAP do disco (O001, com M32).
 await p.setInputFiles('#sim-fileInput',path.join(process.cwd(),'data/cnc/originals/O001.TAP'));
 await p.waitForFunction(()=>window.CNCSim?.state.geom,null,{timeout:60000});
 let s=await p.evaluate(()=>CNCSim.state);
 assert.equal(s.program,'O001.TAP');assert.equal(s.firstUncertainLine,22,'M32 sinalizado');assert.equal(s.features,1);
 assert.equal(await p.locator('#sim-settings').getAttribute('open'),null,'ajustes recolhidos por padrão');
 assert.match(await p.locator('#sim-modes').textContent(),/Colisão: não verificada/);
 // 2. Play, pausa e retomada: o tempo avança e o material é removido.
 await p.click('#sim-play');await p.waitForTimeout(1200);await p.click('#sim-play');
 s=await p.evaluate(()=>CNCSim.state);assert.ok(s.time>0,'play avança');const paused=s.time;
 await p.waitForTimeout(400);assert.equal((await p.evaluate(()=>CNCSim.state)).time,paused,'pausa congela o relógio');
 await p.click('#sim-play');await p.waitForTimeout(600);await p.click('#sim-play');assert.ok((await p.evaluate(()=>CNCSim.state)).time>paused,'retoma de onde parou');
 // 3. Bloco a bloco: avança para a próxima linha com movimento e destaca o código.
 await p.locator('#sim-detailsNav').evaluate(e=>e.open=true);await p.click('#cncSim .sim-tabs button[data-sim-tab=code]'); // código CNC fica em Detalhes desde o redesenho de 11/12/2026
 const before=(await p.evaluate(()=>CNCSim.state)).line;await p.click('#sim-stepFwd');await p.click('#sim-stepFwd');s=await p.evaluate(()=>CNCSim.state);assert.ok(s.line>before,'bloco a bloco avança');
 assert.equal(await p.locator('#cncSim .code-row.cur .ln').textContent(),String(s.line));
 // 4. Clicar numa linha do código posiciona a simulação nela.
 await p.locator('#cncSim .code-row[data-line="29"]').click();s=await p.evaluate(()=>CNCSim.state);assert.ok(s.line<=30&&s.line>=20,'linha clicada '+s.line);
 // 5. Aviso do M32 aparece na aba de avisos.
 await p.locator('#sim-detailsNav').evaluate(e=>e.open=true);await p.click('#cncSim .sim-tabs button[data-sim-tab=diag]');assert.match(await p.locator('#sim-diagPanel').textContent(),/M32/);
 // 6. O003 histórico: 127.982 blocos prontos sem travar (Worker); texto do site conferido pelo SHA-256 do original.
 const t0=Date.now();await p.evaluate(()=>{CNCSim.loadExample('O003.TAP')});
 let maxGap=0,last=Date.now();while(!(await p.evaluate(()=>CNCSim.state.geom&&CNCSim.state.program==='O003.TAP'))){const now=Date.now();maxGap=Math.max(maxGap,now-last);last=now;await p.waitForTimeout(50);if(now-t0>90000)throw new Error('O003 não ficou pronto')}
 const readyMs=Date.now()-t0;
 s=await p.evaluate(()=>CNCSim.state);assert.equal(s.features,12);assert.equal(s.firstUncertainLine,null);
 const sha=JSON.parse(fs.readFileSync('data/cnc/originals/SHA256.json','utf8'))['O003.TAP'];assert.equal(s.sha,sha,'bytes remontados = original');
 assert.match(await p.locator('#sim-programTitle').textContent(),/SHA-256 conferido/);
 // 7. Material independente da velocidade: direto ao fim = voltar e avançar = play a 1000× do início.
 const direct=await p.evaluate(async()=>{CNCSim.setTime(CNCSim.state.total);return CNCSim.materialHash()});
 const seek=await p.evaluate(async()=>{const T=CNCSim.state.total;CNCSim.setTime(T*.3);await CNCSim.materialIdle();CNCSim.setTime(T*.1);await CNCSim.materialIdle();CNCSim.setTime(T);return CNCSim.materialHash()});
 const fast=await p.evaluate(async()=>{CNCSim.setTime(0);await CNCSim.materialIdle();const sel=document.getElementById('sim-speed');sel.value='1000';CNCSim.play();const t=performance.now();while(CNCSim.state.playing&&performance.now()-t<240000)await new Promise(r=>setTimeout(r,250));return CNCSim.materialHash()});
 const points=await p.evaluate(()=>CNCSim.state.idx);
 assert.equal(direct.done,points,'material chegou ao último ponto');assert.equal(direct.swept,points,'cada segmento varrido uma vez');
 assert.equal(seek.hash,direct.hash,'voltar e avançar dá o mesmo material');assert.equal(fast.hash,direct.hash,'1000× dá o mesmo material');assert.equal(fast.swept,points,'nenhum movimento pulado a 1000×');
 await p.evaluate(()=>CNCSim.setTime(CNCSim.state.total*0.6));await p.evaluate(()=>CNCSim.materialIdle());
 s=await p.evaluate(()=>CNCSim.state);assert.ok(s.removed>0);
 await p.screenshot({path:'artifacts/screens/simulador-o003-1440.png'});
 await p.locator('#sim-detailsNav').evaluate(e=>e.open=true);await p.click('#cncSim .sim-tabs button[data-sim-tab=geom]');assert.match(await p.locator('#sim-geomPanel').textContent(),/Estimativa a partir dos percursos/);
 await p.screenshot({path:'artifacts/screens/simulador-geometria-1440.png'});
 // 8. Jornada intacta: escolher uma etapa, ir ao simulador e voltar mantém operação e etapa.
 await p.click('.ds-sitenav a[data-site-view=processo]');await p.waitForFunction(()=>location.hash==='#processo'&&document.getElementById('cncSim').hidden);
 assert.equal(await p.locator('#cncSim').isVisible(),false);assert.equal(await p.locator('#operations').isVisible(),true);
 const {target,op}=await p.evaluate(()=>{const d=window.columbiaDemo;const i=d.phases.findIndex(ph=>ph.program!==null&&d.DATA.programs[ph.program].file==='O002.TAP');return {target:i,op:d.processOperations.findIndex(o=>o.phases&&o.phases.includes(i))}});
 await p.click(`[data-operation="${op}"]`);await p.click(`[data-step="${target}"]`);
 await p.waitForTimeout(300);const journey=await p.evaluate(()=>({phase:columbiaDemo.state.phase,operation:columbiaDemo.state.operation,stored:localStorage.getItem('columbia-os10713-demo-v2')}));
 assert.equal(journey.phase,target);
 // 9. "Simular programa" na etapa abre o TAP dela no simulador, na mesma aba.
 assert.equal(await p.locator('#simulateProgram').isEnabled(),true);assert.equal(await p.locator('#simulateProgram').textContent(),'Simular e ajustar usinagem');assert.match(await p.locator('#simulateProgram').getAttribute('title'),/O002/);
 const pages=b.contexts()[0].pages().length;
 await p.click('#simulateProgram');await p.waitForFunction(()=>CNCSim.state.program==='O002.TAP'&&CNCSim.state.geom,null,{timeout:60000});
 assert.equal(b.contexts()[0].pages().length,pages,'sem nova aba');assert.equal(await p.locator('#cncSim').isVisible(),true);
 await p.screenshot({path:'artifacts/screens/simulador-da-etapa-1440.png'});
 await p.goBack();await p.waitForFunction(()=>location.hash!=='#simulador'&&document.getElementById('cncSim').hidden);
 const after=await p.evaluate(()=>({phase:columbiaDemo.state.phase,operation:columbiaDemo.state.operation,stored:localStorage.getItem('columbia-os10713-demo-v2')}));
 assert.deepEqual(after,journey,'jornada igual depois de usar o simulador');
 assert.equal(await p.locator('#operations').isVisible(),true);
 // 10. Larguras: sem rolagem horizontal nas duas vistas.
 await p.evaluate(()=>{location.hash='#simulador'});await p.waitForTimeout(200);
 const sizes=[];for(const [w,h] of [[1920,1080],[1024,768],[390,844]]){await p.setViewportSize({width:w,height:h});await p.waitForTimeout(200);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'rolagem horizontal em '+w);await p.screenshot({path:`artifacts/screens/simulador-${w}.png`});sizes.push(w)}
 // 11. Celular (Pixel 7, toque), retrato e paisagem: 3D e play visíveis sem rolar, gestos e abrir TAP pelo seletor.
 const {devices}=require('../../scripts/browser_runtime.cjs');
 const phone=await b.newContext({...(devices&&devices['Pixel 7']||{viewport:{width:412,height:915},deviceScaleFactor:2.625,isMobile:true,hasTouch:true}),offline:true});const m=await phone.newPage();m.on('pageerror',e=>errors.push('celular: '+e.message));
 await m.goto(base+'/index.html#simulador');await m.waitForFunction(()=>window.CNCSim);
 assert.equal(await m.getAttribute('#sim-fileInput','accept'),null,'seletor do celular não bloqueia .TAP');
 await m.setInputFiles('#sim-fileInput',path.join(process.cwd(),'data/cnc/originals/O0011.TAP'));await m.waitForFunction(()=>CNCSim.state.geom,null,{timeout:60000});
 const mobile={};
 for(const [w,h,name] of [[412,915,'retrato'],[915,412,'paisagem']]){
  await m.setViewportSize({width:w,height:h});await m.waitForTimeout(300);
  const L=await m.evaluate(()=>{const r=id=>document.getElementById(id).getBoundingClientRect();const st=r('sim-stage'),pl=r('sim-player'),play=r('sim-play');return {stageTop:st.top,stageH:st.height,playBottom:play.bottom,playerTop:pl.top,innerH:innerHeight,scrollW:document.documentElement.scrollWidth,innerW:innerWidth}});
  assert.ok(L.playBottom<=L.innerH,name+': play visível sem rolar');assert.ok(L.stageH>=Math.min(240,L.innerH*.45),name+': 3D com altura útil '+L.stageH);assert.ok(L.scrollW<=L.innerW,name+': sem rolagem horizontal');
  await m.screenshot({path:`artifacts/screens/simulador-celular-${name}.png`});mobile[name]={stageH:Math.round(L.stageH)};
 }
 await m.setViewportSize({width:412,height:915});await m.waitForTimeout(300);
 // Chromium/CDP suprime click após multitouch até em um canvas sem handlers; valide o tap nativo antes dos gestos injetados.
 await m.locator('#sim-play').tap();await m.waitForFunction(()=>CNCSim.state.time>0,null,{timeout:10000});await m.locator('#sim-play').tap();assert.equal((await m.evaluate(()=>CNCSim.state)).playing,false,'toque pausa a reprodução');
 const cdp=await phone.newCDPSession(m);const box=await m.locator('#sim-stage canvas').boundingBox();const cx=box.x+box.width/2,cy=box.y+box.height/2;
 const touch=(type,pts)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:pts.map((q,i)=>({x:q[0],y:q[1],id:i}))});const view=()=>m.evaluate(()=>CNCSim.view());
 const v0=await view();await touch('touchStart',[[cx,cy]]);for(let i=1;i<=5;i++)await touch('touchMove',[[cx+i*20,cy]]);await touch('touchEnd',[]);const v1=await view();assert.notEqual(v1.yaw,v0.yaw,'um dedo gira');
 await touch('touchStart',[[cx-40,cy],[cx+40,cy]]);for(let i=1;i<=5;i++)await touch('touchMove',[[cx-40-i*15,cy],[cx+40+i*15,cy]]);await touch('touchEnd',[]);const v2=await view();assert.ok(v2.radius<v1.radius,'pinça aproxima');
 await touch('touchStart',[[cx-40,cy],[cx+40,cy]]);for(let i=1;i<=5;i++)await touch('touchMove',[[cx-40,cy+i*20],[cx+40,cy+i*20]]);await touch('touchEnd',[]);const v3=await view();assert.notEqual(v3.ty,v2.ty,'dois dedos deslocam');

 await phone.close();
 assert.deepEqual(errors,[]);
 const report={o001:{m32Flagged:true,playPauseResume:true,blockStep:true,codeSync:true},o003:{blocks:127982,readyMs,maxPollGapMs:maxGap,features:12,sha256:sha,materialHash:direct.hash,segmentsSwept:direct.swept,sameAt1000x:true,sameAfterSeek:true},journeyPreserved:true,simulateFromStep:'O002.TAP',mobile,sizes,errors};
 fs.writeFileSync('artifacts/reports/Validacao_Simulador_Local.json',JSON.stringify(report,null,2));
 console.log('Simulador validado: O003 pronto em',readyMs,'ms; maior pausa da página',maxGap,'ms; material',direct.hash,'igual a 1000× e após voltar');
}finally{await b.close()}})().catch(e=>{console.error(e);process.exit(1)});
