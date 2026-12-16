/* Simulador CNC · Retomar usinagem: cavidades do programa, seleção e programa só com as escolhidas.
 * Puro: sem DOM. Usa a saída do interpretador (fanuc_interpreter.js); não interpreta G-code por conta própria.
 * Regras:
 *  - Movimentos das cavidades escolhidas são copiados linha a linha do original (texto intacto, N incluído).
 *  - Entre o cabeçalho e uma cavidade, ou entre cavidades não seguidas, a transição usa só blocos e alturas
 *    que o próprio programa já usa: retorno em Z de máquina (bloco G53 do programa), XY de entrada da cavidade
 *    na altura de máquina, descida com o mesmo G43/H/Z de aproximação do programa e a mesma altura entre cavidades.
 *  - Sem essas referências no programa, ou com código não interpretado, desvio de fluxo, compensação de raio ou
 *    ciclo ativo na entrada, a exportação é bloqueada (nada é assumido).
 *  - O programa gerado é interpretado de novo e comparado ao original (posições, tipo de movimento, F, S,
 *    ferramenta, estado modal) antes de liberar a exportação.
 */
(function(root){
'use strict';
const C=typeof module!=='undefined'&&module.exports?require('./fanuc_interpreter.js'):root.CNCInterpreter;
const CUT=k=>k===1||k===2||k===4;
const EPS=1e-6;
// Modos G05 (P) e G05.1 (Q): estado modal do interpretador (g05, g051). Só blocos sem movimento são reaproveitados.
const HS=[{key:'g05',re:/G0*5(?![\d.])P/,name:'G05'},{key:'g051',re:/G0*5\.1Q/,name:'G05.1'}];

// Código do bloco sem N, comentários e salto "/" (só para reconhecer palavras; a interpretação é do interpretador).
function codeOf(line){
  let s='',d=0;for(const c of line){if(c==='('){d++;continue}if(c===')'&&d>0){d--;continue}if(d)continue;if(c===';')break;s+=c}
  return s.toUpperCase().replace(/\s+/g,'').replace(/^\//,'').replace(/^N\d+/,'');
}
const nOf=line=>{const m=/^\s*\/?\s*N\s*(\d+)/i.exec(line);return m?+m[1]:null};
const hasCode=(code,letter,num)=>new RegExp(letter+'0*'+num+'(?![\\d.])').test(code);
const wordLetters=code=>(code.match(/[A-Z](?=[-+.\d#[])/g)||[]);
const fmtNum=v=>{let s=(Math.round(v*10000)/10000).toFixed(4).replace(/0+$/,'');if(s==='-0.')s='0.';return s}; // sempre com ponto decimal (FANUC)
const hum=v=>String(Math.round(v*1000)/1000); // número para texto (não para G-code)
const sameXY=(p,i,j)=>{const a=p.x[i],b=p.y[i],c=p.x[j],d=p.y[j];if(!Number.isFinite(a)||!Number.isFinite(b)||!Number.isFinite(c)||!Number.isFinite(d))return Number.isNaN(a)===Number.isNaN(c)&&Number.isNaN(b)===Number.isNaN(d)&&(Number.isNaN(a)||Math.abs(a-c)<EPS)&&(Number.isNaN(b)||Math.abs(b-d)<EPS);return Math.abs(a-c)<EPS&&Math.abs(b-d)<EPS};

function lineSpans(res){
  const L=res.lines.length,p=res.points,first=new Int32Array(L).fill(-1),last=new Int32Array(L).fill(-1);let linear=true,prev=-1;
  for(let i=1;i<p.x.length;i++){const b=p.block[i];if(b<0)continue;if(b<prev)linear=false;prev=b;if(first[b]<0)first[b]=i;last[b]=i}
  return {first,last,linear};
}
function modalObj(res,line){
  const keys=res.modalKeys;for(let l=line;l>=0;l--){const s=res.modalAt[l];if(s){const o={};keys.forEach((k,j)=>o[k]=s[j]);return o}}return null;
}

// ---------- cavidades ----------
// Cavidade = trecho contínuo de corte entre um reposicionamento em rápido (XY muda) e o próximo.
// Trechos seguidos com envelopes XY sobrepostos e mesma ferramenta são a mesma cavidade (várias entradas).
function detect(res){
  const p=res.points,n=p.x.length,L=res.lines.length,{first,last,linear}=lineSpans(res);
  const codes=res.lines.map(codeOf);
  const regions=[];let cur=null;
  for(let i=1;i<n;i++){
    const k=p.kind[i];
    if(CUT(k)){
      if(cur&&p.tool[i]!==cur.tool){regions.push(cur);cur=null}
      if(!cur)cur={firstPt:i,lastPt:i,tool:p.tool[i],minX:Infinity,maxX:-Infinity,minY:Infinity,maxY:-Infinity,zMin:Infinity,zMax:-Infinity,cycle:false,cutPts:0};
      cur.lastPt=i;cur.cutPts++;if(k===4)cur.cycle=true;
      const x=p.x[i],y=p.y[i],z=p.z[i];
      if(Number.isFinite(x)){cur.minX=Math.min(cur.minX,x);cur.maxX=Math.max(cur.maxX,x)}
      if(Number.isFinite(y)){cur.minY=Math.min(cur.minY,y);cur.maxY=Math.max(cur.maxY,y)}
      if(Number.isFinite(z)){cur.zMin=Math.min(cur.zMin,z);cur.zMax=Math.max(cur.zMax,z)}
    }else if(cur&&!sameXY(p,i,i-1)){regions.push(cur);cur=null}
  }
  if(cur)regions.push(cur);
  const merged=[];
  for(const r of regions){
    const m=merged[merged.length-1];
    if(m&&m.tool===r.tool&&r.minX<=m.maxX&&r.maxX>=m.minX&&r.minY<=m.maxY&&r.maxY>=m.minY){
      Object.assign(m,{lastPt:r.lastPt,minX:Math.min(m.minX,r.minX),maxX:Math.max(m.maxX,r.maxX),minY:Math.min(m.minY,r.minY),maxY:Math.max(m.maxY,r.maxY),zMin:Math.min(m.zMin,r.zMin),zMax:Math.max(m.zMax,r.zMax),cycle:m.cycle||r.cycle,cutPts:m.cutPts+r.cutPts,entries:(m.entries||1)+1});
    }else merged.push(Object.assign({entries:1},r));
  }
  // Linhas de cada cavidade.
  const cavities=merged.map((r,k)=>{
    const prevLast=k?merged[k-1].lastPt:0;
    let entryPt=-1;for(let i=r.firstPt-1;i>prevLast;i--){if(!CUT(p.kind[i])&&!sameXY(p,i,i-1)){entryPt=i;break}}
    let endPt=r.lastPt;const nextFirst=k+1<merged.length?merged[k+1].firstPt:n;
    for(let i=r.lastPt+1;i<nextFirst;i++){
      if(p.kind[i]!==0||!sameXY(p,i,i-1)||!Number.isFinite(p.z[i])||!(p.z[i]>p.z[i-1])||hasCode(codes[p.block[i]],'G',53))break;
      endPt=i;
    }
    const firstCut=p.block[r.firstPt],lastCut=p.block[r.lastPt],entry=entryPt>0?p.block[entryPt]:firstCut,end=p.block[endPt];
    const zBefore=entryPt>0?p.z[first[entry]-1]:NaN;
    return {id:k+1,tool:r.tool,entries:r.entries,cycle:r.cycle,cutPoints:r.cutPts,
      center:[(r.minX+r.maxX)/2,(r.minY+r.maxY)/2],envelope:[r.maxX-r.minX,r.maxY-r.minY],zMin:r.zMin,zMax:r.zMax,
      points:[r.firstPt,r.lastPt],entryPoint:entryPt,
      entryXY:entryPt>0?[p.x[last[entry]],p.y[last[entry]]]:[NaN,NaN],clearZ:zBefore,
      lines:{start:entry,entry,firstCut,lastCut,end},
      n:{entry:nOf(res.lines[entry]),firstCut:nOf(res.lines[firstCut]),end:nOf(res.lines[end])}};
  });
  // Faixa de cada cavidade começa logo após o fim da anterior (linhas soltas entre elas ficam na seguinte).
  for(let k=1;k<cavities.length;k++)cavities[k].lines.start=cavities[k-1].lines.end+1;
  // Referências do programa para as transições.
  let maxCutZ=-Infinity;for(let i=1;i<n;i++)if(CUT(p.kind[i])&&Number.isFinite(p.z[i]))maxCutZ=Math.max(maxCutZ,p.z[i]);
  const firstEntry=cavities.length?cavities[0].lines.entry:L;
  let home=null;// último retorno em Z de máquina (G53 só com Z) antes da primeira cavidade
  let lastZMove=null;
  for(let l=0;l<firstEntry;l++){const c=codes[l];if(/Z/.test(wordLetters(c).join(''))&&first[l]>=0)lastZMove=l;if(hasCode(c,'G',53)&&/Z/.test(c)&&!/[XY]/.test(wordLetters(c).join('')))home=l}
  let g43=null;
  for(let l=0;l<L&&!g43;l++){const c=codes[l];if(hasCode(c,'G',43)&&first[l]>=0&&wordLetters(c).includes('Z')){const s=modalObj(res,l);g43={line:l,z:p.z[last[l]],h:s?s.H:null,d:s?s.D:null,text:res.lines[l]}}}
  const flow=[];const shifts=[];
  codes.forEach((c,l)=>{if(/^(IF|GOTO|WHILE|DO|END)/.test(c)||hasCode(c,'M',98)||hasCode(c,'M',99)||hasCode(c,'M',198))flow.push(l+1);if(hasCode(c,'G',52)||hasCode(c,'G',92)||hasCode(c,'G',68)||hasCode(c,'G',91)||hasCode(c,'G',20))shifts.push(l+1)});
  const footer=cavities.length?cavities[cavities.length-1].lines.end+1:L;
  const footerXY=[];for(let l=footer;l<L;l++){if(/[XY]/.test(wordLetters(codes[l]).join('')))footerXY.push(l+1)}
  const flagged=[];for(let l=0;l<L;l++)if(res.flagged[l])flagged.push(l+1);
  // G05 P (alta velocidade/alta precisão) e G05.1 Q: blocos do próprio programa que ligam e desligam o modo.
  // g53Inside: o original executa G53 com o modo ligado (senão, ele sempre desliga antes de ir ao Z de máquina).
  const hs={blocks:[],g53Inside:false};
  for(let l=0;l<L;l++){const c=codes[l];const m=HS.find(h=>h.re.test(c));if(m&&first[l]<0){const s=modalObj(res,l);hs.blocks.push({line:l,key:m.key,value:s?s[m.key]:null,text:res.lines[l].replace(/^\s*\/?\s*N\d+\s*/i,'').trim()})}
    if(hasCode(c,'G',53)){const s=modalObj(res,l-1);if(s&&HS.some(h=>Number.isFinite(s[h.key])&&s[h.key]!==0))hs.g53Inside=true}}
  return {cavities,linear,maxCutZ:Number.isFinite(maxCutZ)?maxCutZ:null,hs,
    home:home!==null?{line:home,text:res.lines[home]}:null,preambleEndsAtHome:home!==null&&lastZMove===home,
    g43,flow,shifts,footer,footerXY,flagged,lines:L};
}

// ---------- programa gerado ----------
function rangeLabel(ids){
  const out=[];let a=null,b=null;
  for(const id of ids){if(a===null){a=b=id}else if(id===b+1)b=id;else{out.push(a===b?''+a:a+'-'+b);a=b=id}}
  if(a!==null)out.push(a===b?''+a:a+'-'+b);return out;
}
function fileName(source,ids){
  const base=String(source||'programa').replace(/\.[^.]+$/,'');const ext=(/\.[^.]+$/.exec(String(source||''))||['.TAP'])[0];
  return base+'_RETOMADA_C'+rangeLabel(ids).join('_')+ext;
}

// Candidato: montado sempre que o programa pode ser montado (para ver o código e simular).
// Exportação: só quando nenhuma pendência sobra depois de interpretar o candidato e comparar com o original.
// hard   = não há candidato (não dá para montar sem inventar);
// issues = candidato existe, exportação bloqueada; cada uma aponta as linhas do candidato.
function generate(res,det,ids,opt={}){
  const hard=[],issues=[],warnings=[],notes=[];
  // opt.keepOrder: mantém a ordem pedida (ex.: piloto primeiro, depois as demais). opt.stopAfter: id da região depois da
  // qual entra a parada opt.stopBlocks (sobe com o G53 do programa, desliga, M00 e religa pela transição normal).
  const uniq=[...new Set(ids.map(Number))].filter(id=>det.cavities[id-1]);
  const sel=(opt.keepOrder?uniq:uniq.sort((a,b)=>a-b)).map(id=>det.cavities[id-1]);
  const stopAfter=Number.isInteger(opt.stopAfter)&&sel.some((c,i)=>c.id===opt.stopAfter&&i<sel.length-1)?opt.stopAfter:null;
  // opt.labels: número de cada cavidade no programa original (programa já retomado e reaberto); só texto, a seleção é por posição.
  const lab=c=>Array.isArray(opt.labels)&&Number.isFinite(opt.labels[c.id-1])?opt.labels[c.id-1]:c.id;const labTotal=Number.isFinite(opt.labelTotal)?opt.labelTotal:det.cavities.length;
  const result={ok:false,candidate:false,exportable:false,hard,issues,warnings,notes,blocked:[],transitions:[],ids:sel.map(c=>c.id),labels:sel.map(lab),text:null,map:null,role:null,exit:null,fileName:opt.fileName||fileName(opt.name,sel.map(lab))};
  const done=()=>{result.blocked=[...hard,...issues.map(i=>i.msg)];result.ok=result.exportable=result.candidate&&!result.blocked.length;return result};
  if(!det.cavities.length)hard.push('Nenhuma cavidade reconhecida no programa.');
  if(!sel.length)hard.push('Nenhuma cavidade selecionada.');
  if(!det.linear||det.flow.length)hard.push('O programa tem desvio de fluxo ou subprograma (linha '+(det.flow.slice(0,5).join(', ')||'?')+'): a ordem de execução não é linear e o candidato não é montado.');
  const L=res.lines.length,lastSel=sel[sel.length-1],maxEnd=Math.max(...sel.map(c=>c.lines.end));
  if(opt.stopAfter!==undefined&&opt.stopAfter!==null&&stopAfter===null)hard.push('Parada pedida depois de um trecho que não é seguido por outro trecho do programa.');
  const jumps=sel.filter((c,i)=>i===0?c.id!==1:(c.id!==sel[i-1].id+1||sel[i-1].id===stopAfter));
  if(jumps.length&&(!det.g43||!Number.isFinite(det.g43.z)))hard.push('O programa não tem um bloco G43 com Z de aproximação: a entrada na cavidade não pode ser montada sem inventar altura.');
  if(jumps.some((c,i)=>i>0||c!==sel[0])&&!det.home)hard.push('O programa não tem retorno em Z de máquina (G53) antes da primeira cavidade: a transição entre cavidades não seguidas não pode ser montada.');
  if(hard.length)return done();
  // A equivalência de cortes não valida uma posição de manutenção; a restrição acompanha a origem.
  const demonstration=res.lines.some(line=>/\bDEMONSTRACAO\b|\bNAO USAR NA MAQUINA\b/.test(line.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase()));
  if(demonstration)issues.push({msg:'Programa de origem marcado como demonstração: a retomada não é liberada para produção. A posição de manutenção, a parada e a retomada precisam de validação específica por máquina.',line:null});
  const origIssues=[]; // {msg, lines:[linhas do original, 0-based]}
  const flaggedRelevant=det.flagged.filter(l=>l-1<=maxEnd||l-1>=det.footer);
  if(flaggedRelevant.length)origIssues.push({msg:'Código não interpretado antes ou dentro das cavidades escolhidas, ou no fim do programa (linha '+flaggedRelevant.slice(0,6).join(', ')+' do original): o estado da máquina não está confirmado.',lines:flaggedRelevant.map(l=>l-1)});
  const shiftRel=det.shifts.filter(l=>l-1<=maxEnd||l-1>=det.footer);
  if(shiftRel.length)origIssues.push({msg:'G52, G92, G68, G91 ou G20 no programa (linha '+shiftRel.slice(0,5).join(', ')+' do original): deslocamento, rotação ou modo que a retomada não reconstrói com segurança.',lines:shiftRel.map(l=>l-1)});
  for(const c of sel)if(c.cycle)origIssues.push({msg:'Cavidade '+lab(c)+' usa ciclo fixo: retomada de ciclos ainda não suportada.',lines:[c.lines.firstCut]});
  const toolAtStart=modalObj(res,det.cavities[0].lines.entry-1);
  const entryWhy=new Map();
  for(const c of jumps){
    const s=modalObj(res,c.lines.entry-1);const why=[];
    // 1ª região do programa fora da 1ª posição (ex.: piloto antes): volta ao Z de máquina e entra pelos blocos do próprio original.
    if(c.id===1&&det.preambleEndsAtHome&&det.home){entryWhy.delete(c.id);continue}
    if(!s)why.push('estado modal desconhecido');
    else{
      if(s.comp!==40)why.push('compensação de raio G'+s.comp+' ativa na entrada');
      if(s.cycle!==80)why.push('ciclo fixo G'+s.cycle+' ativo na entrada');
      if(s.dist!==90)why.push('modo incremental na entrada');
      if(s.lenComp!==43)why.push('sem G43 ativo: altura de aproximação não verificável');
      if(toolAtStart&&s.tool!==toolAtStart.tool)why.push('ferramenta T'+s.tool+' diferente da ferramenta do início (T'+toolAtStart.tool+'): troca de ferramenta não é reconstruída');
    }
    if(c.lines.entry===c.lines.firstCut||c.entryPoint<0)why.push('sem reposicionamento em rápido antes do corte');
    if(!Number.isFinite(c.clearZ))why.push('altura de chegada do original desconhecida');
    else if(det.maxCutZ!==null&&c.clearZ<det.maxCutZ-EPS)why.push('altura de chegada Z'+hum(c.clearZ)+' abaixo do corte mais alto do programa');
    if(det.maxCutZ!==null&&det.g43.z<det.maxCutZ-EPS)why.push('altura de aproximação do G43 abaixo do corte mais alto');
    if(c===sel[0]&&!det.preambleEndsAtHome)why.push('o cabeçalho não termina em Z de máquina');
    if(why.length)entryWhy.set(c.id,'Entrada da cavidade '+lab(c)+': '+why.join('; ')+'.');
    const prevSel=sel[sel.indexOf(c)-1];const from=prevSel?prevSel.lines.end+1:det.cavities[0].lines.entry;
    const skipped=[];for(let l=from;l<c.lines.entry;l++){const k=codeOf(res.lines[l]);if(/M0*[01](?![\d.])|G0*4(?![\d.])|M0*19(?![\d.])|M0*6(?![\d.])/.test(k))skipped.push(l+1)}
    if(skipped.length)warnings.push('Antes da cavidade '+lab(c)+' há parada, pausa ou troca no original que não foi copiada (linha '+skipped.slice(0,5).join(', ')+' do original).');
  }

  const endsAtLast=lastSel.id===det.cavities.length;
  const same=(a,b)=>a===b||(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-9);
  const hsMissing=new Set();
  const assemble=exit=>{
    const out=[],map=[],role=[],transitions=[];
    // hsNow: estado G05/G05.1 do candidato. Depois de uma cópia, é o do original na última linha copiada.
    const hsNow={};HS.forEach(h=>hsNow[h.key]=0);
    const copy=(a,b,r)=>{for(let l=a;l<=b;l++){out.push(res.lines[l]);map.push(l);role.push(r)}if(b>=a&&r!=='entrada'){const s=modalObj(res,b);if(s)HS.forEach(h=>hsNow[h.key]=Number.isFinite(s[h.key])?s[h.key]:0)}};const emit=(s,r='transicao')=>{out.push(s);map.push(-1);role.push(r)};
    // Desliga antes do G53 da transição só se o original também nunca vai ao Z de máquina com o modo ligado,
    // e sempre com o próprio bloco de desligamento do original (nenhum parâmetro novo).
    const hsOff=()=>{const done=[];if(det.hs.g53Inside)return done;for(const h of HS){if(!hsNow[h.key])continue;const b=det.hs.blocks.find(x=>x.key===h.key&&x.value===0);if(!b){hsMissing.add(h.name+' desligado');continue}emit(b.text);hsNow[h.key]=0;done.push(b.text)}return done};
    // Liga (ou desliga) com o último bloco do original antes da entrada da cavidade: o mesmo estado em que o original chega.
    const hsTo=(s,line)=>{const done=[];for(const h of HS){const want=Number.isFinite(s[h.key])?s[h.key]:0;if(same(want,hsNow[h.key]))continue;
      const b=det.hs.blocks.filter(x=>x.key===h.key&&x.line<line&&same(x.value,want)).pop()||(want===0?det.hs.blocks.find(x=>x.key===h.key&&x.value===0):null);
      if(!b){hsMissing.add(h.name+(want?' P'+want:' desligado'));continue}emit(b.text);hsNow[h.key]=want;done.push(b.text+' (linha '+(b.line+1)+' do original)')}return done};
    const preEnd=det.cavities[0].lines.entry-1;
    let h=0;while(h<=preEnd&&codeOf(res.lines[h]).replace('%','')==='')h++;
    copy(0,h-1,'cabecalho');
    if(Array.isArray(opt.banner)){if(demonstration)emit('(DEMONSTRACAO - NAO USAR NA MAQUINA)');opt.banner.forEach(b=>emit(b))} // identificação própria do chamador (ex.: calibração in-process)
    else{
    emit('(RETOMADA GERADA NO SIMULADOR - NAO E O PROGRAMA ORIGINAL)');
    if(demonstration)emit('(DEMONSTRACAO - NAO USAR NA MAQUINA)');
    emit('(ORIGEM '+String(opt.name||'').toUpperCase().replace(/[^A-Z0-9._ -]/g,'')+(opt.sha?' SHA256 '+opt.sha.slice(0,16).toUpperCase():'')+')');
    emit('(CAVIDADES '+rangeLabel(sel.map(lab)).join(' ')+' DE '+labTotal+')');
    emit('(CONFERIR FIXACAO OFFSETS E FOLGAS - EXECUCAO SUPERVISIONADA)');}
    if(opt.targetLine)emit(opt.targetLine); // máquina de destino (escolhida no simulador)
    copy(h,preEnd,'cabecalho');
    let prev=null;
    for(const c of sel){
      if(prev?c.id===prev.id+1&&prev.id!==stopAfter:c.id===1){copy(prev?c.lines.start:c.lines.entry,c.lines.end,'cavidade')}
      else{
        const s=modalObj(res,c.lines.entry-1);const at=out.length;
        if(c.id===1&&prev&&det.preambleEndsAtHome&&det.home){
          const off=hsOff();
          emit(det.home.text.replace(/^\s*\/?\s*N\d+\s*/i,''));
          if(prev.id===stopAfter)(opt.stopBlocks||['M9','M5','M00']).forEach(b=>emit(b,'parada'));
          if(s.coolant===9)emit('M9');
          emit('G'+s.plane+'G'+s.units+'G40G80G'+s.dist+'G'+s.feedMode+'G'+s.wcs);
          if((s.spindle===3||s.spindle===4)&&Number.isFinite(s.S))emit('S'+Math.round(s.S)+'M'+s.spindle);
          copy(c.lines.entry,c.lines.entry,'entrada');
          const on=hsTo(modalObj(res,c.lines.entry),c.lines.entry+1);
          transitions.push({cavity:c.id,label:lab(c),from:prev.id,lines:[at+1,out.length],hs:{off,on},text:'Sobe em Z de máquina com o bloco do próprio programa ('+det.home.text.trim()+')'+(off.length?', depois de desligar com '+off.join(', '):'')+', e entra na 1ª região como o original, a partir do cabeçalho (N'+(c.n.entry??'—')+').'+(on.length?' '+on.join(', ')+' restabelecido como no original.':'')});
          copy(c.lines.entry+1,c.lines.end,'cavidade');prev=c;continue;
        }
        const before=modalObj(res,prev?prev.lines.end:preEnd);
        if(s.coolant===9&&before&&before.coolant!==9)emit('M9'); // o original chega a esta cavidade com a refrigeração desligada
        const off=prev?hsOff():[];
        if(prev)emit(det.home.text.replace(/^\s*\/?\s*N\d+\s*/i,''));
        if(prev&&prev.id===stopAfter)(opt.stopBlocks||['M9','M5','M00']).forEach(b=>emit(b,'parada'));
        emit('G'+s.plane+'G'+s.units+'G40G80G'+s.dist+'G'+s.feedMode+'G'+s.wcs);
        if(Number.isFinite(s.F))emit('F'+fmtNum(s.F).replace(/\.$/,''));
        if((s.spindle===3||s.spindle===4)&&Number.isFinite(s.S))emit('S'+Math.round(s.S)+'M'+s.spindle);
        // G05/G05.1: o estado em que o original chega à cavidade, com o bloco do próprio original. Se o original liga o
        // modo antes do G43 de aproximação, a transição liga antes do XY de entrada; senão, logo depois do G43 (ainda na altura de aproximação).
        const early=det.hs.blocks.some(b=>b.line<c.lines.entry&&b.value&&(!det.g43||b.line<det.g43.line));
        const on=early?hsTo(s,c.lines.entry):[];
        const ec=codeOf(res.lines[c.lines.entry]);
        if(/^G0*0(?![\d.])/.test(ec)&&wordLetters(ec).every(w=>'GXY'.includes(w))&&(ec.match(/G/g)||[]).length===1)copy(c.lines.entry,c.lines.entry,'entrada');
        else emit('G0X'+fmtNum(c.entryXY[0])+'Y'+fmtNum(c.entryXY[1]));
        emit('G43G0Z'+fmtNum(det.g43.z)+'H'+s.H+(s.D?'D'+s.D:''));
        if(!early)on.push(...hsTo(s,c.lines.entry));
        if(Math.abs(c.clearZ-det.g43.z)>EPS)emit('G0Z'+fmtNum(c.clearZ));
        if(s.coolant===7||s.coolant===8)emit('M'+s.coolant);
        transitions.push({cavity:c.id,label:lab(c),from:prev?prev.id:null,lines:[at+1,out.length],hs:{off,on},
          text:(off.length?'Desliga com '+off.join(', ')+' (bloco do próprio programa). ':'')+(prev?'Sobe em Z de máquina com o bloco do próprio programa ('+det.home.text.trim()+'), ':'Do cabeçalho (Z de máquina), ')+
            'vai a X'+hum(c.entryXY[0])+' Y'+hum(c.entryXY[1])+' (reposicionamento do original, N'+(c.n.entry??'—')+'), desce com G43 H'+s.H+' a Z'+hum(det.g43.z)+' (aproximação do próprio programa)'+(Math.abs(c.clearZ-det.g43.z)>EPS?' e vai a Z'+hum(c.clearZ):'')+'. Z'+hum(c.clearZ)+' é a altura em que o original chega a essa cavidade.'+(on.length?' Modo restabelecido como no original: '+on.join(', ')+'.':'')});
        copy(c.lines.entry+1,c.lines.end,'cavidade');
      }
      prev=c;
    }
    const footerAt=out.length;
    if(exit==='reconstruida'&&det.home){hsOff().length;emit(det.home.text.replace(/^\s*\/?\s*N\d+\s*/i,''),'saida')}
    copy(det.footer,L-1,'fim');
    return {out,map,role,transitions,footerAt,exit};
  };
  const sep=opt.sep||'\r\n';
  let A=assemble(endsAtLast?'original':'reconstruida');
  let v=verify(res,det,sel,Object.assign({text:A.out.join(sep)},A),opt);
  if(A.exit==='original'&&v.footerDivergence){
    notes.push('Antes do encerramento o estado difere do original ('+v.footerDivergence.join(', ')+'): o encerramento foi reconstruído com o retorno em Z de máquina do próprio programa.');
    A=assemble('reconstruida');v=verify(res,det,sel,Object.assign({text:A.out.join(sep)},A),opt);
  }
  if(A.exit==='reconstruida'){
    if(!det.home)issues.push({msg:'Encerramento a partir de outra cavidade: o programa não tem retorno em Z de máquina (G53) para reconstruir a saída.',line:A.footerAt+1});
    else if(!endsAtLast)notes.push('A seleção termina na cavidade '+lab(lastSel)+' (o original termina na '+lab(det.cavities[det.cavities.length-1])+'): antes do encerramento original, o programa sobe com o seu próprio bloco '+det.home.text.trim()+'.');
  }
  // Pendências do original apontadas nas linhas do candidato.
  const back=new Map();A.map.forEach((o,g)=>{if(o>=0&&!back.has(o))back.set(o,g+1)});
  for(const it of origIssues){const g=it.lines.map(l=>back.get(l)).find(Boolean);issues.push({msg:it.msg,line:g||null})}
  for(const t of A.transitions)if(entryWhy.has(t.cavity))issues.push({msg:entryWhy.get(t.cavity),line:t.lines[0],end:t.lines[1]});
  if(hsMissing.size)issues.push({msg:'O estado '+[...hsMissing].join(', ')+' do original não tem um bloco no próprio programa para ser restabelecido: a transição não inventa parâmetros e a exportação fica bloqueada.',line:null});
  issues.push(...v.problems);
  Object.assign(result,{text:A.out.join(sep),map:A.map,role:A.role,transitions:A.transitions,exit:A.exit,verify:v,candidate:true,footerLine:A.footerAt+1});
  return done();
}

// ---------- equivalência: interpreta o candidato e compara com o original ----------
// Pendência = {msg, line} (linha 1-based do candidato).
function verify(res,det,sel,gen,opt={}){
  const r2=C.interpret(gen.text,opt.interpretOptions||{});
  const problems=[];const p=res.points,q=r2.points;
  const A=lineSpans(res),B=lineSpans(r2);
  const exitOriginal=gen.exit!=='reconstruida';
  if(r2.firstUncertainLine!==null)problems.push({msg:'O candidato tem código não interpretado (linha '+r2.firstUncertainLine+').',line:r2.firstUncertainLine});
  const keys=res.modalKeys;const same=(a,b)=>(Number.isNaN(a)&&Number.isNaN(b))||a===b||(Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=1e-9);
  const skipKey=keys.indexOf('selTool');
  const fKey=keys.indexOf('F'); // F ainda não programado no original: nenhum avanço depende dele (G1 sem F seria erro no original) // T pré-selecionado sem M6 não muda o movimento; conta só no encerramento
  let compared=0,cutPts=0,cutLen=0,mism=0;let hash=2166136261>>>0;const buf=new Float64Array(1),u8=new Uint8Array(buf.buffer);
  const mix=v=>{buf[0]=v;for(let k=0;k<8;k++){hash^=u8[k];hash=Math.imul(hash,16777619)>>>0}};
  const note=(msg,line)=>{if(mism++<6)problems.push({msg,line})};
  for(let g=0;g<gen.map.length;g++){
    const o=gen.map[g];const roleG=gen.role[g];if(o<0||roleG==='entrada')continue;
    if(roleG==='fim'&&!exitOriginal)continue; // saída reconstruída: conferida pelas regras de transição abaixo
    const a0=A.first[o],a1=A.last[o],b0=B.first[g],b1=B.last[g];
    if((a0<0)!==(b0<0)||(a0>=0&&a1-a0!==b1-b0)){note('Linha '+(g+1)+' do candidato (linha '+(o+1)+' do original) não produz os mesmos movimentos.',g+1);continue}
    const sa=res.modalAt[o],sb=r2.modalAt[g];if(sa&&sb){for(let k=0;k<keys.length;k++)if(k!==skipKey&&!(k===fKey&&!Number.isFinite(sa[k]))&&!same(sa[k]??NaN,sb[k]??NaN)){note('Estado modal diferente na linha '+(g+1)+' do candidato (linha '+(o+1)+' do original, '+keys[k]+').',g+1);break}}
    if(a0<0)continue;
    for(let i=a0,j=b0;i<=a1;i++,j++){
      compared++;
      const fields=[[p.x,q.x],[p.y,q.y],[p.z,q.z],[p.kind,q.kind],[p.tool,q.tool],[p.feed,q.feed],[p.rpm,q.rpm],[p.comp,q.comp]];
      if(fields.some(([u,w])=>!same(u[i],w[j])&&!(u===p.feed&&p.kind[i]===0&&Number.isNaN(u[i])))){note('Movimento diferente na linha '+(g+1)+' do candidato (linha '+(o+1)+' do original).',g+1);break}
      if(i===a0&&!(same(p.x[i-1],q.x[j-1])&&same(p.y[i-1],q.y[j-1])&&same(p.z[i-1],q.z[j-1]))){note('O movimento da linha '+(g+1)+' do candidato começa em outro ponto que no original (linha '+(o+1)+').',g+1);break}
      if(CUT(q.kind[j])&&roleG==='cavidade'){cutPts++;cutLen+=Math.hypot(q.x[j]-q.x[j-1],q.y[j]-q.y[j-1],q.z[j]-q.z[j-1]);mix(q.x[j]);mix(q.y[j]);mix(q.z[j])}
    }
  }
  // Encerramento original só vale se estado e posição antes dele forem os do original.
  let footerDivergence=null;
  if(exitOriginal&&gen.footerAt!==undefined&&gen.footerAt>0){
    const mo=modalObj(res,det.footer-1),mg=modalObj(r2,gen.footerAt-1);const diff=[];
    if(mo&&mg)for(const k of keys)if(!same(mo[k]??NaN,mg[k]??NaN))diff.push(k);
    const lo=(()=>{for(let l=det.footer-1;l>=0;l--)if(A.last[l]>=0)return A.last[l];return -1})(),lg=(()=>{for(let l=gen.footerAt-1;l>=0;l--)if(B.last[l]>=0)return B.last[l];return -1})();
    if(lo>=0&&lg>=0&&!(same(p.x[lo],q.x[lg])&&same(p.y[lo],q.y[lg])&&same(p.z[lo],q.z[lg])))diff.push('posição');
    if(diff.length)footerDivergence=diff;
  }
  let expPts=0,expHash=2166136261>>>0;{let h=expHash;const mixE=v=>{buf[0]=v;for(let k=0;k<8;k++){h^=u8[k];h=Math.imul(h,16777619)>>>0}};
    for(const c of sel)for(let i=c.points[0];i<=c.points[1];i++)if(CUT(p.kind[i])){expPts++;mixE(p.x[i]);mixE(p.y[i]);mixE(p.z[i])}expHash=h}
  let totalCut=0;for(let j=1;j<q.x.length;j++)if(CUT(q.kind[j]))totalCut++;
  if(cutPts!==expPts||hash!==expHash)problems.push({msg:'Os cortes do candidato ('+cutPts+' pontos) não são os cortes das cavidades escolhidas no original ('+expPts+' pontos).',line:null});
  // Fora das linhas copiadas e conferidas: só rápidos em Z de máquina, XY na altura de máquina ou descidas/subidas verticais acima do corte mais alto.
  const zSafe=det.maxCutZ===null?Infinity:det.maxCutZ;
  for(let j=1;j<q.x.length;j++){
    const g=q.block[j];if(g<0)continue;const roleG=gen.role[g];
    const checked=gen.map[g]<0||roleG==='entrada'||(roleG==='fim'&&!exitOriginal);
    if(!checked){if(CUT(q.kind[j])&&roleG!=='cavidade'&&!(roleG==='fim'&&exitOriginal)){problems.push({msg:'Corte fora das cavidades na linha '+(g+1)+' do candidato.',line:g+1});break}continue}
    const where=roleG==='fim'?'Encerramento':'Transição';
    if(CUT(q.kind[j])){problems.push({msg:where+': corte criado fora das cavidades na linha '+(g+1)+' do candidato: '+r2.lines[g].trim()+'.',line:g+1});break}
    if(hasCode(codeOf(r2.lines[g]),'G',53))continue;
    if(Number.isNaN(q.z[j])&&Number.isNaN(q.z[j-1]))continue; // XY na altura de máquina
    const vertical=Number.isFinite(q.x[j])&&same(q.x[j],q.x[j-1])&&same(q.y[j],q.y[j-1]);
    if(!vertical){problems.push({msg:where+': movimento lateral sem retração verificável na linha '+(g+1)+' do candidato: '+r2.lines[g].trim()+'.',line:g+1});break}
    if(!(q.z[j]>=zSafe-EPS)){problems.push({msg:where+': altura Z'+hum(q.z[j])+' abaixo do corte mais alto na linha '+(g+1)+' do candidato: '+r2.lines[g].trim()+'.',line:g+1});break}
  }
  return {ok:!problems.length,problems,footerDivergence,compared,cutPoints:cutPts,cutLength:cutLen,fingerprint:hash.toString(16).padStart(8,'0'),lines:r2.lines.length,points:q.x.length};
}

const api={detect,generate,verify,fileName,rangeLabel,codeOf};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.CNCResume=api;
})(typeof self!=='undefined'?self:globalThis);
