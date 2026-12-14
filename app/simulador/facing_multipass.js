/* Simulador CNC · Faceamento multipasse: um único programa que repete o faceamento do original em várias profundidades.
 * Puro: sem DOM. Usa o interpretador (fanuc_interpreter.js) e a detecção de regiões da Retomada (cavity_resume.js).
 * Regras:
 *  - Compatível só com faceamento de um nível: uma ferramenta, um trecho de corte, todos os cortes no mesmo Z,
 *    coordenadas absolutas, sem ciclo fixo, sem deslocamento (G52/G92/G68/G91) e sem desvio de fluxo.
 *  - Cada passe é o corpo do próprio original (do retorno em Z de máquina depois do M6 até o fim, antes do M30),
 *    como se o operador rodasse o programa de novo: mesma aproximação com G43, mesmos S, F, M e saída.
 *  - Só mudam as linhas com Z do trecho de corte: a aproximação em rápido fica na mesma folga do original acima da
 *    superfície deixada pelo passe anterior e o mergulho em avanço vai ao Z do passe. Nenhum outro Z muda.
 *  - Troca de profundidade só depois da saída do próprio programa (Z de máquina com G53 e posição final do original).
 *  - Parada M00 (virar ou trocar insertos) só na posição final do próprio programa: depois de M9/M5 e do G53 X/Y do
 *    original. Sem essa posição, a parada não é montada e o programa não é exportável.
 *  - O gerado é interpretado de novo: cada passe é conferido ponto a ponto contra o original deslocado só em Z.
 *  - Sempre programa de TESTE: validar na máquina em bloco a bloco e com rápido reduzido.
 */
(function(root){
'use strict';
const node=typeof module!=='undefined'&&module.exports;
const C=node?require('./fanuc_interpreter.js'):root.CNCInterpreter;
const R=node?require('./cavity_resume.js'):root.CNCResume;
const CUT=k=>k===1||k===2||k===4;
const EPS=1e-6;
const fin=v=>typeof v==='number'&&Number.isFinite(v);
const r4=v=>Math.round(v*1e4)/1e4;
const fz=v=>{let s=r4(v).toFixed(4).replace(/0+$/,'');if(s==='-0.')s='0.';return s};
const ascii=s=>String(s??'').normalize('NFD').replace(/[̀-ͯ]/g,'').toUpperCase().replace(/[^A-Z0-9 .,_/+-]/g,' ').replace(/\s+/g,' ').trim();
const codeOf=R.codeOf;
const stripN=t=>t.replace(/^\s*\/?\s*N\d+\s*/i,'');
const modal=(res,line)=>{for(let l=line;l>=0;l--){const s=res.modalAt[l];if(s){const o={};res.modalKeys.forEach((k,j)=>o[k]=s[j]);return o}}return null};
const same=(a,b)=>a===b||(Number.isNaN(a)&&Number.isNaN(b))||(fin(a)&&fin(b)&&Math.abs(a-b)<=1e-9);
function spans(res){const L=res.lines.length,p=res.points,first=new Int32Array(L).fill(-1),last=new Int32Array(L).fill(-1);for(let i=1;i<p.x.length;i++){const b=p.block[i];if(b<0)continue;if(first[b]<0)first[b]=i;last[b]=i}return {first,last}}
const hasWord=(code,l)=>new RegExp(l+'[-+.\\d#]').test(code);

// ---------- análise: o programa é um faceamento de um nível? ----------
function analyze(text,opt={}){
  const fail=msg=>({ok:false,why:msg});
  const source=String(text).replace(/\r\n?/g,'\n').replace(/\n+$/,''),lines=source.split('\n');
  const res=C.interpret(source);const det=R.detect(res);
  if(!det.linear||det.flow.length)return fail('O programa tem desvio de fluxo ou subprograma: a ordem de execução não é linear.');
  if(det.shifts.length)return fail('G52, G92, G68, G91 ou G20 no programa (linha '+det.shifts.slice(0,4).join(', ')+'): deslocamento ou modo não reconstruído com segurança.');
  const p=res.points;const tools=new Set();let zPlane=null,multi=false,cuts=0;
  for(let i=1;i<p.x.length;i++)if(CUT(p.kind[i])){cuts++;tools.add(p.tool[i]);if(zPlane===null)zPlane=p.z[i];else if(!same(zPlane,p.z[i]))multi=true}
  if(!cuts)return fail('O programa não tem cortes.');
  if(tools.size!==1)return fail('O programa usa mais de uma ferramenta: faceamento multipasse só com uma ferramenta.');
  if(multi)return fail('Os cortes não estão todos no mesmo Z: o programa não é um faceamento de um nível.');
  if(det.cavities.length!==1)return fail('O programa tem '+det.cavities.length+' trechos de corte separados: o faceamento multipasse precisa de um único trecho.');
  const cav=det.cavities[0];if(cav.cycle)return fail('O trecho de corte usa ciclo fixo.');
  const m6=lines.map(codeOf).reduce((k,c,i)=>/M0*6(?![\d.])/.test(c)?i:k,-1);
  if(!det.home||det.home.line<m6)return fail('O programa não volta ao Z de máquina (G53 só com Z) depois da troca de ferramenta: o início de cada passe não pode ser montado sem inventar altura.');
  if(!det.g43||!fin(det.g43.z))return fail('O programa não tem aproximação com G43 e Z: a descida de cada passe não pode ser montada sem inventar altura.');
  // Fim do programa: M30/M2; a posição final (G53 com X/Y) depois de M5 é onde a máquina já para hoje.
  const codes=lines.map(codeOf);const endLine=codes.findIndex((c,i)=>i>cav.lines.end&&/M0*30(?![\d.])|M0*2(?![\d.])/.test(c));
  if(endLine<0)return fail('O programa não termina com M30 ou M2.');
  for(let l=cav.lines.end+1;l<endLine;l++){const c=codes[l];if(!c||c==='%')continue;if(/M0*6(?![\d.])|M0*[01](?![\d.])|M0*98|M0*99|G0*65/.test(c))return fail('Depois do corte há troca, parada ou chamada (linha '+(l+1)+'): a saída do programa não é só retorno.')}
  // Linhas com Z no trecho de corte: aproximação (rápido acima do plano, abaixo do G43) e mergulho (avanço até o plano).
  const sp=spans(res);const zLines=[];
  for(let l=cav.lines.entry;l<=cav.lines.lastCut;l++){
    const c=codes[l];if(!hasWord(c,'Z')||/G0*53(?![\d.])/.test(c))continue;
    if(/G0*43(?![\d.])/.test(c))continue; // aproximação G43 do próprio programa: não muda
    const i=sp.last[l];if(i<0)return fail('Linha '+(l+1)+' com Z sem movimento interpretado.');
    const z=p.z[i],k=p.kind[i];
    if(k===0&&z>zPlane+EPS&&z<det.g43.z-EPS)zLines.push({line:l,role:'aproximacao',z});
    else if(CUT(k)&&same(z,zPlane))zLines.push({line:l,role:'mergulho',z});
    else return fail('Linha '+(l+1)+' muda Z de um jeito que não é aproximação nem mergulho até o plano de corte.');
  }
  const appr=zLines.filter(z=>z.role==='aproximacao'),plunge=zLines.filter(z=>z.role==='mergulho');
  if(appr.length!==1||plunge.length!==1||appr[0].line>plunge[0].line)return fail('O trecho de corte não tem exatamente uma aproximação em rápido seguida de um mergulho em avanço.');
  const st=modal(res,plunge[0].line);
  if(!st||st.dist!==90)return fail('Mergulho fora do modo absoluto (G90).');
  if(st.lenComp!==43)return fail('Mergulho sem G43 ativo.');
  // Posição final do próprio programa: G53 com X ou Y depois do último M5, antes do M30.
  let lastM5=-1,park=null;for(let l=cav.lines.end+1;l<endLine;l++){const c=codes[l];if(/M0*5(?![\d.])/.test(c))lastM5=l;if(/G0*53(?![\d.])/.test(c)&&(hasWord(c,'X')||hasWord(c,'Y')))park={line:l,text:stripN(lines[l]).trim()}}
  if(park&&park.line<lastM5)park=null;
  let coolOff=false;for(let l=cav.lines.end+1;l<endLine;l++)if(/M0*9(?![\d.])/.test(codes[l]))coolOff=true;
  const flagLines=f=>{const o=[];(f||[]).forEach((v,i)=>{if(v)o.push(i)});return o}; // 0-based
  const flagged=flagLines(res.flagged);
  return {ok:true,res,det,lines,codes,tool:[...tools][0],zPlane,approach:appr[0],plunge:plunge[0],clearance:appr[0].z-zPlane,g43:det.g43,home:det.home,bodyStart:det.home.line,bodyEnd:endLine-1,endLine,park,spindleOff:lastM5>=0,coolantOff:coolOff,flagged,
    feedTimeMin:res.summary.feedTimeMin,cutPoints:cuts};
}

// ---------- profundidades ----------
// Último passe ajustado para terminar exatamente no Z final (nunca passa dele).
function depths(cfg){
  const z0=Number(cfg.zStart),z1=Number(cfg.zEnd),step=Number(cfg.step);
  if(!fin(z0)||!fin(z1))return {ok:false,why:'Informe o Z inicial e o Z final.'};
  if(!(step>0))return {ok:false,why:'A redução por passe deve ser maior que zero.'};
  if(z1>z0+EPS)return {ok:false,why:'O Z final deve ficar abaixo do Z inicial.'};
  const out=[];if(cfg.firstAtStart)out.push(r4(z0));
  let z=z0;for(let k=0;k<1000;k++){const n=r4(z-step);if(n<=z1+EPS)break;out.push(n);z=n}
  if(!out.length||Math.abs(out[out.length-1]-z1)>EPS)out.push(r4(z1));
  if(out.length>200)return {ok:false,why:'Mais de 200 passes: confira a redução por passe.'};
  return {ok:true,list:out,last:r4(out.length>1?out[out.length-2]-out[out.length-1]:z0-z1)};
}
// Paradas depois dos passes múltiplos de N; nunca depois do último.
function stopsFor(n,every){const e=Number(every);if(!Number.isInteger(e)||e<1)return [];const s=[];for(let k=e;k<n;k+=e)s.push(k);return s}

function fileName(program,list,every){
  const base=String(program||'PROGRAMA').replace(/\.[^.]+$/,'');
  const z=v=>String(Math.abs(r4(v))).replace('.','_');
  return base+'_MULTIPASSE_'+list.length+'P_Z'+(list[list.length-1]<0?'-':'')+z(list[list.length-1])+(every?'_M00C'+every:'')+'.TAP';
}

// ---------- geração ----------
// cfg: {zStart, zEnd, step, firstAtStart, stopEvery (0 = sem parada)}. opt: {program, sha, sep, context, machine}.
function generate(text,cfg={},opt={}){
  const out={candidate:false,exportable:false,test:true,blocked:[],notes:[],pending:[],checks:[],text:null,passes:[],stops:[]};
  const done=()=>{out.exportable=out.candidate&&!out.blocked.length&&out.checks.every(c=>c.ok);return out};
  const a=analyze(text,opt);if(!a.ok){out.blocked.push(a.why);return done()}
  const d=depths(cfg);if(!d.ok){out.blocked.push(d.why);return done()}
  const list=d.list,n=list.length,every=Number(cfg.stopEvery)||0,stops=stopsFor(n,every);
  // Folga da aproximação: a mesma do original acima da superfície deixada pelo passe anterior.
  const surface=k=>k===0?Math.max(r4(cfg.zStart),a.zPlane):list[k-1];
  for(let k=0;k<n;k++){const ap=r4(surface(k)+a.clearance);if(!(ap<a.g43.z-EPS)){out.blocked.push('Passe '+(k+1)+': a aproximação Z'+fz(ap)+' ficaria acima da aproximação G43 do programa (Z'+fz(a.g43.z)+').');return done()}}
  if(stops.length&&!a.park)out.blocked.push('O programa não termina numa posição de máquina (G53 X/Y depois de M5): a parada M00 não tem posição segura do próprio programa. Exportação bloqueada; sem parada o programa pode ser gerado.');
  const sep=opt.sep||'\r\n';const L=[],map=[],role=[],passOf=[];
  const push=(t,o,r,k)=>{L.push(t);map.push(o);role.push(r);passOf.push(k)};
  const ctx=opt.context||{};
  const banner=['(FACEAMENTO MULTIPASSE - PROGRAMA DE TESTE - NAO E O PROGRAMA ORIGINAL)',
    '(ORIGEM '+ascii(opt.program)+(opt.sha?' SHA256 '+opt.sha.slice(0,16).toUpperCase():'')+')'];
  if(ctx.os||ctx.part)banner.push('(OS '+ascii(ctx.os)+' PECA '+ascii(ctx.part)+')');
  if(ctx.machine)banner.push('(MAQUINA '+ascii(ctx.machine)+')');
  banner.push('(T'+a.tool+' - '+n+' PASSES - Z'+fz(list[0])+' ATE Z'+fz(list[n-1])+' - REDUCAO '+fz(Number(cfg.step))+')');
  banner.push(stops.length?'(PARADA M00 A CADA '+every+' PASSES NA POSICAO FINAL DO PROGRAMA - VIRAR OU TROCAR INSERTOS)':'(SEM PARADA ENTRE PASSES)');
  banner.push('(SIMULACAO NAO CERTIFICA AUSENCIA DE COLISAO)','(EXECUTAR BLOCO A BLOCO COM RAPIDO REDUZIDO - VALIDAR NA MAQUINA)');
  let h=0;while(h<a.bodyStart&&codeOf(a.lines[h]).replace('%','')==='')h++;
  for(let l=0;l<h;l++)push(a.lines[l],l,'cabecalho',-1);
  banner.forEach(b=>push(b,-1,'banner',-1));
  for(let l=h;l<a.bodyStart;l++)push(a.lines[l],l,'cabecalho',-1);
  for(let k=0;k<n;k++){
    const z=list[k],off=r4(z-a.zPlane),ap=r4(surface(k)+a.clearance);
    push('(PASSE '+(k+1)+' DE '+n+' - Z'+fz(z)+')',-1,'passe',k);
    for(let l=a.bodyStart;l<=a.bodyEnd;l++){
      let t=a.lines[l];
      if(l===a.approach.line)t=t.replace(/Z\s*[-+]?[\d.]+/i,'Z'+fz(ap));
      else if(l===a.plunge.line)t=t.replace(/Z\s*[-+]?[\d.]+/i,'Z'+fz(a.zPlane+off));
      push(t,l,l===a.approach.line?'aproximacao':l===a.plunge.line?'mergulho':'corpo',k);
    }
    if(stops.includes(k+1)&&a.park){
      push('(PARADA '+(stops.indexOf(k+1)+1)+' DE '+stops.length+' - DEPOIS DO PASSE '+(k+1)+' DE '+n+')',-1,'parada',k);
      push('M00('+ascii('Virar ou trocar insertos T'+a.tool+' - Cycle Start continua')+')',-1,'parada',k);
      out.stops.push(k+1);
    }
  }
  for(let l=a.endLine;l<a.lines.length;l++)push(a.lines[l],l,'fim',-1);
  out.text=L.join(sep);out.candidate=true;
  out.passes=list.map((z,k)=>({n:k+1,z,removal:r4((k===0?Math.max(r4(cfg.zStart),a.zPlane):list[k-1])-z),stopAfter:stops.includes(k+1)}));
  out.fileName=fileName(opt.program,list,stops.length?every:0);
  // ---------- conferência: reinterpreta e compara cada passe com o original deslocado em Z ----------
  const g=C.interpret(out.text);const P=a.res.points,Q=g.points;const A=spans(a.res),B=spans(g);
  const check=(id,label,ok,detail)=>out.checks.push({id,label,ok:!!ok,detail});
  const keys=a.res.modalKeys;const fKey=keys.indexOf('F'),sKey=keys.indexOf('S'),dKey=keys.indexOf('D'),compKey=keys.indexOf('comp'),lKey=keys.indexOf('lenComp'),hKey=keys.indexOf('H');
  // Registro ainda não programado no original (F, S), D com G40 e G43 com H0 (= sem correção) no lugar de G49:
  // não afetam o movimento; os cortes conferem tudo.
  let bad=null,badModal=null,cutPts=0,expPts=0;
  const cutsPer=new Array(n).fill(0);
  for(let gi=0;gi<map.length;gi++){
    const o=map[gi];if(o<0||role[gi]==='cabecalho'||role[gi]==='fim')continue;
    const k=passOf[gi];const off=r4(list[k]-a.zPlane),ap=r4(surface(k)+a.clearance);
    const a0=A.first[o],a1=A.last[o],b0=B.first[gi],b1=B.last[gi];
    if((a0<0)!==(b0<0)||(a0>=0&&a1-a0!==b1-b0)){bad=bad||'linha '+(gi+1)+' do gerado não produz os mesmos movimentos que a linha '+(o+1)+' do original';continue}
    const sa=a.res.modalAt[o],sb=g.modalAt[gi];
    if(sa&&sb)for(let j=0;j<keys.length;j++)if(!((j===fKey||j===sKey)&&!fin(sa[j]))&&!(j===dKey&&sa[compKey]===40&&sb[compKey]===40)&&!((j===lKey||j===hKey)&&sa[lKey]===49&&sb[lKey]===43&&sb[hKey]===0)&&!same(sa[j]??NaN,sb[j]??NaN)){badModal=badModal||keys[j]+' diferente na linha '+(gi+1)+' do gerado';break}
    if(a0<0)continue;
    // G53: movimento em coordenadas de máquina com o mesmo texto do original; a posição de peça antes dele pode ser outra.
    if(/G0*53(?![\d.])/.test(a.codes[o])&&L[gi]===a.lines[o])continue;
    for(let i=a0,j=b0;i<=a1;i++,j++){
      // Z esperado: cortes e mergulho no Z do passe; aproximação na folga do original; o resto igual ao original.
      const inCut=CUT(P.kind[i]),zExp=inCut?r4(P.z[i]+off):role[gi]==='aproximacao'?ap:P.z[i];
      const okXY=same(P.x[i],Q.x[j])&&same(P.y[i],Q.y[j]);const okZ=Number.isNaN(zExp)?Number.isNaN(Q.z[j]):Math.abs(Q.z[j]-zExp)<=1e-6;
      const okRest=same(P.kind[i],Q.kind[j])&&same(P.tool[i],Q.tool[j])&&(same(P.rpm[i],Q.rpm[j])||Number.isNaN(P.rpm[i]))&&same(P.comp[i],Q.comp[j])&&(same(P.feed[i],Q.feed[j])||(P.kind[i]===0&&Number.isNaN(P.feed[i])));
      if(!(okXY&&okZ&&okRest)){bad=bad||'movimento diferente na linha '+(gi+1)+' do gerado (linha '+(o+1)+' do original, passe '+(k+1)+')';break}
      if(inCut){cutPts++;cutsPer[k]++}
    }
  }
  for(let i=1;i<P.x.length;i++)if(CUT(P.kind[i]))expPts++;
  const passesOk=cutsPer.every(c=>c===expPts);
  check('passes','Passes e profundidades',passesOk&&!bad,passesOk?n+' passes · '+list.map(z=>'Z'+fz(z)).join(' · ')+' · '+expPts+' pontos de corte por passe':'passe com '+cutsPer.find(c=>c!==expPts)+' de '+expPts+' pontos');
  check('coords','Percurso igual ao original em cada passe',!bad,bad||'XY, avanço, rotação e compensação iguais ao original; só o Z do corte muda');
  check('modal','Estados modais',!badModal,badModal||'estado modal de cada linha copiada igual ao original (G90, G43 H, G40, S, M, refrigeração)');
  // Nenhum corte fora dos passes; nenhum rápido abaixo da superfície do passe anterior + folga.
  let stray=null;for(let j=1;j<Q.x.length;j++){const gi=Q.block[j];if(gi<0)continue;if(CUT(Q.kind[j])&&map[gi]<0)stray=stray||'corte criado na linha '+(gi+1);
    if(Q.kind[j]===0&&passOf[gi]>=0&&fin(Q.z[j])){const k=passOf[gi];if(Q.z[j]<r4(surface(k)+a.clearance)-1e-6)stray=stray||'rápido abaixo da folga na linha '+(gi+1)}}
  check('moves','Aproximações e retrações',!stray,stray||'troca de profundidade só depois da saída do próprio programa (G53 Z'+(a.park?' e '+a.park.text:'')+'); aproximação a '+fz(a.clearance)+' mm da superfície anterior');
  // Paradas: M00 só depois de M9/M5 e da posição final do programa; nunca depois do último passe.
  const codes=g.lines.map(codeOf);const m0=[];codes.forEach((c,i)=>{if(/M0*0(?![\d.])/.test(c))m0.push(i)});
  let stopOk=m0.length===out.stops.length;const stopWhy=[];
  for(const i of m0){const s=modal(g,i);if(!s||s.spindle!==5||(a.coolantOff&&s.coolant!==9))stopWhy.push('spindle ou refrigeração ligados na M00 da linha '+(i+1));
    let parked=false;for(let l=i-1;l>=0&&l>i-4;l--)if(L[l]&&stripN(L[l]).trim()===(a.park&&a.park.text))parked=true;if(!parked)stopWhy.push('M00 da linha '+(i+1)+' fora da posição final do programa')}
  if(out.stops.includes(n))stopWhy.push('parada depois do último passe');
  stopOk=stopOk&&!stopWhy.length;
  check('stops','Paradas M00',stopOk,!stopOk?(stopWhy[0]||'número de M00 diferente do pedido'):out.stops.length?'M00 depois dos passes '+out.stops.join(', ')+' na posição final do programa ('+a.park.text+'), com M9 e M5 antes; sem parada depois do último':'sem parada');
  const tail=codes.slice(-4).join(' ');check('end','Encerramento do programa',/M0*30(?![\d.])|M0*2(?![\d.])/.test(tail),'encerramento original copiado depois do último passe');
  // Código não interpretado: só aceito quando é cópia de linha do original na mesma posição do corpo.
  const flaggedGen=[];(g.flagged||[]).forEach((v,i)=>{if(v)flaggedGen.push(i)});const foreign=flaggedGen.filter(l=>map[l]===undefined||map[l]<0||!a.flagged.includes(map[l]));
  if(foreign.length)out.blocked.push('Código não interpretado criado no gerado (linha '+(foreign[0]+1)+').');
  if(a.flagged.length)out.pending.push('Código não interpretado pelo simulador no original ('+a.flagged.map(l=>stripN(a.lines[l]).trim()).join(', ')+'): repetido em cada passe na mesma posição do original, como ao rodar o programa de novo. Confirmar na máquina o que ele faz.');
  out.pending.push('Rodar este programa de teste em bloco a bloco e com rápido reduzido antes do uso produtivo.');
  out.pending.push('A simulação não certifica ausência de colisão nem a fixação: conferir garras, calços e altura da peça.');
  if(stops.length&&a.park)out.pending.push('A parada usa a posição final do próprio programa ('+a.park.text+'), onde a máquina já para ao fim de cada execução. Conferir que dá acesso seguro aos insertos.');
  out.blocked.push(...out.checks.filter(c=>!c.ok).map(c=>c.label+': '+c.detail));
  out.time={feedMin:g.summary.feedTimeMin,perPassMin:a.feedTimeMin};
  Object.assign(out,{tool:a.tool,zPlane:a.zPlane,clearance:a.clearance,park:a.park?a.park.text:null,last:d.last,map:undefined});
  return done();
}

const api={analyze:t=>{const a=analyze(t);return a.ok?{ok:true,tool:a.tool,zPlane:a.zPlane,clearance:a.clearance,park:a.park?a.park.text:null,feedTimeMin:a.feedTimeMin,cutPoints:a.cutPoints,flagged:a.flagged}:a},generate,depths,stopsFor,fileName};
if(node)module.exports=api;else root.CNCFacing=api;
})(typeof self!=='undefined'?self:globalThis);
