/* Simulador CNC · Parada programada para troca ou giro de insertos, com posição de troca por máquina.
 * Puro: sem DOM. Usa o interpretador (fanuc_interpreter.js) e as cavidades da Retomada (cavity_resume.js).
 * Regras:
 *  - A configuração é da máquina física (data/machines.json → machines[].toolChangeStop). Nunca vem do perfil
 *    base, do fabricante ou de outra máquina; máquina sem configuração não gera programa exportável.
 *  - O original nunca muda: o programa gerado é uma cópia com blocos acrescentados só depois do fim de uma
 *    cavidade inteira. Toda linha do original aparece igual e na mesma ordem.
 *  - Sequência: sobe em Z na origem de trabalho com o G43 ativo → M9 → M5 → G53 (X), Y → G53 Z → M00 →
 *    sobe em Z de máquina com o bloco do próprio programa → XY de entrada da próxima cavidade → S/M3 →
 *    G43 com a aproximação do próprio programa → refrigeração, G05 e F do original → segue o original.
 *  - O gerado é interpretado de novo e comparado ao original (movimentos, cortes, estado modal) e a
 *    sequência de cada parada é conferida (Z antes de qualquer XY, spindle e refrigeração desligados).
 *  - Sempre programa de TESTE: validar na máquina em bloco a bloco e com rápido reduzido.
 */
(function(root){
'use strict';
const node=typeof module!=='undefined'&&module.exports;
const C=node?require('./fanuc_interpreter.js'):root.CNCInterpreter;
const CUT=k=>k===1||k===2||k===4;
const EPS=1e-6;
const FIELDS=[['retractZ','retração Z (origem de trabalho)'],['changeY','posição de troca Y (G53)'],['changeZ','posição de troca Z (G53)']];
const fin=v=>typeof v==='number'&&Number.isFinite(v);
const f3=v=>{const s=(Math.round(v*1000)/1000).toFixed(3);return s==='-0.000'?'0.000':s};
const f4=v=>{let s=(Math.round(v*10000)/10000).toFixed(4).replace(/0+$/,'');if(s==='-0.')s='0.';return s};
const ascii=s=>String(s).normalize('NFD').replace(/[̀-ͯ]/g,'').toUpperCase().replace(/[()]/g,'').replace(/[^A-Z0-9 .,:/+-]/g,'').trim();
const codeOf=line=>{let s='',d=0;for(const c of line){if(c==='('){d++;continue}if(c===')'&&d>0){d--;continue}if(d)continue;if(c===';')break;s+=c}return s.toUpperCase().replace(/\s+/g,'').replace(/^\//,'').replace(/^N\d+/,'')};
const stripN=t=>t.replace(/^\s*\/?\s*N\d+\s*/i,'');

// ---------- configuração por máquina ----------
// Valores ausentes ficam null. "confirmedBy" diz quem levantou/conferiu os valores (sem isso, não exporta).
function configStatus(cfg){
  const missing=[];
  if(!cfg)return {configured:false,ready:false,missing:FIELDS.map(f=>f[1]).concat('conferência dos valores')};
  for(const [k,label] of FIELDS)if(!fin(cfg[k]))missing.push(label);
  if(cfg.changeX!==null&&cfg.changeX!==undefined&&!fin(cfg.changeX))missing.push('posição de troca X (G53)');
  if(!String(cfg.confirmedBy||'').trim())missing.push('conferência dos valores');
  if((cfg.stopCode||'M00')!=='M00')missing.push('parada M00');
  const configured=FIELDS.some(([k])=>fin(cfg[k]));
  // Faceamento multipasse: sai pelo G53 Z do próprio programa, então só a posição de troca (G53) e a conferência
  // são exigidas; a retração Z em coordenada de peça é da Parada programada por cavidade.
  const stopMissing=missing.filter(x=>x!==FIELDS[0][1]);
  return {configured,ready:!missing.length,missing,stopReady:!stopMissing.length,stopMissing};
}
// Configuração efetiva de UMA máquina: a edição local dela, senão o cadastro dela. Sem herança entre máquinas.
function resolve(machines,id,local){
  const m=(machines||[]).find(x=>x.id===id);if(!m)return null;
  const own=m.toolChangeStop||null;const loc=local&&local[id]||null;
  const cfg=loc?Object.assign({},loc):own?Object.assign({},own):null;
  return {id:m.id,name:m.name,cfg,source:loc?'local':own?'cadastro':null,status:configStatus(cfg),registered:own?Object.assign({},own):null};
}
// Edição local: valores digitados; mudar qualquer coordenada exige nova conferência.
function edit(prev,patch){
  const next=Object.assign({retractZ:null,changeX:null,changeY:null,changeZ:null,stopCode:'M00',confirmedBy:'',source:'cadastrado no simulador'},prev||{});
  let moved=false;
  for(const k of ['retractZ','changeX','changeY','changeZ'])if(k in patch){const v=patch[k]===''||patch[k]===null?null:Number(patch[k]);const nv=fin(v)?v:null;if(nv!==next[k])moved=true;next[k]=nv}
  if(moved&&!('confirmedBy' in patch))next.confirmedBy='';
  if('confirmedBy' in patch)next.confirmedBy=String(patch.confirmedBy||'').trim();
  next.source='cadastrado no simulador';next.physicalValidation=null;
  return next;
}

function modalObj(res,line){const keys=res.modalKeys;for(let l=line;l>=0;l--){const s=res.modalAt[l];if(s){const o={};keys.forEach((k,j)=>o[k]=s[j]);return o}}return null}
function spans(res){const L=res.lines.length,p=res.points,first=new Int32Array(L).fill(-1),last=new Int32Array(L).fill(-1);for(let i=1;i<p.x.length;i++){const b=p.block[i];if(b<0)continue;if(first[b]<0)first[b]=i;last[b]=i}return {first,last}}
function rangeLabel(ids){const out=[];let a=null,b=null;for(const id of ids){if(a===null){a=b=id}else if(id===b+1)b=id;else{out.push(a===b?''+a:a+'-'+b);a=b=id}}if(a!==null)out.push(a===b?''+a:a+'-'+b);return out}
function fileName(source,after){const base=String(source||'programa').replace(/\.[^.]+$/,'');const ext=(/\.[^.]+$/.exec(String(source||''))||['.TAP'])[0];return base+'_PARADA_TESTE_C'+after.join('_')+ext}
// Último bloco G05 / G05.1 antes de uma linha (para reativar com o mesmo texto do original).
function lastBlock(res,line,re){for(let l=line;l>=0;l--){if(re.test(codeOf(res.lines[l])))return stripN(res.lines[l]).trim()}return null}

// Validação física registrada por funcionalidade (data/machines.json → toolChangeStop.physicalValidation).
// Só a funcionalidade pedida conta: posição segura validada não valida outra função.
function validation(cfg,feature){const v=cfg&&cfg.physicalValidation&&cfg.physicalValidation[feature];return v&&v.validated===true?(v.date?v.date.split('-').reverse().join('/'):'data não registrada')+(v.by?', '+v.by:''):null}
// ---------- geração ----------
// det = CNCResume.detect(res). after = cavidades (1..total-1) depois das quais parar. machine = resolve(...).
function generate(res,det,after,machine,opt={}){
  const hard=[],issues=[],notes=[];
  const cfg=machine&&machine.cfg;const total=det.cavities.length;
  const stops=[...new Set((after||[]).map(Number))].filter(a=>Number.isInteger(a)&&a>=1&&a<total).sort((a,b)=>a-b);
  // opt.labels: número original de cada cavidade (programa retomado); só texto, as paradas são por posição.
  const lab=id=>Array.isArray(opt.labels)&&Number.isFinite(opt.labels[id-1])?opt.labels[id-1]:id;const labTotal=Number.isFinite(opt.labelTotal)?opt.labelTotal:total;
  const out={candidate:false,exportable:false,test:true,hard,issues,notes,pending:[],stops:[],labels:stops.map(lab),text:null,fileName:fileName(opt.name,stops.map(lab)),machine:machine?{id:machine.id,name:machine.name}:null};
  const done=()=>{out.blocked=[...hard,...issues.map(i=>i.msg)];out.exportable=out.candidate&&!out.blocked.length;return out};
  if(!machine)hard.push('Escolha a máquina: a posição de troca é de cada máquina.');
  else if(!machine.status.ready&&!(cfg&&FIELDS.every(([k])=>fin(cfg[k]))))hard.push(machine.name+': parada programada não configurada ('+machine.status.missing.join(', ')+').');
  if(total<2)hard.push('O programa não tem cavidades separadas: não há onde parar entre cavidades.');
  if(!stops.length)hard.push('Nenhuma parada escolhida (a última cavidade não conta: ali o programa termina).');
  if(!det.linear||det.flow.length)hard.push('O programa tem desvio de fluxo ou subprograma: a ordem de execução não é linear.');
  if(!det.home)hard.push('O programa não tem retorno em Z de máquina (G53 só com Z) antes da primeira cavidade: a subida depois da troca não pode ser montada sem inventar altura.');
  if(!det.g43||!fin(det.g43.z))hard.push('O programa não tem bloco G43 com Z de aproximação: a volta à cavidade não pode ser montada sem inventar altura.');
  if(hard.length)return done();
  if(!machine.status.ready)issues.push({msg:machine.name+': '+machine.status.missing.join(', ')+' pendente. Exportação bloqueada até preencher e conferir.',line:null});
  if(det.flagged.length)issues.push({msg:'Código não interpretado no original (linha '+det.flagged.slice(0,6).join(', ')+'): estado da máquina não confirmado.',line:null});
  if(det.shifts.length)issues.push({msg:'G52, G92, G68, G91 ou G20 no original (linha '+det.shifts.slice(0,5).join(', ')+'): a parada não reconstrói esse estado.',line:null});
  const sp=spans(res);const p=res.points;
  const plans=[];
  for(const a of stops){
    const c=det.cavities[a-1],n=det.cavities[a];const s=modalObj(res,c.lines.end);const why=[];
    if(!s)why.push('estado modal desconhecido');
    else{
      if(s.comp!==40)why.push('compensação de raio G'+s.comp+' ativa');
      if(s.cycle!==80)why.push('ciclo fixo G'+s.cycle+' ativo');
      if(s.dist!==90)why.push('modo incremental');
      if(s.units!==21)why.push('unidade diferente de G21');
      if(s.lenComp!==43)why.push('sem G43 ativo: a retração com compensação não é verificável');
      if(n.tool!==s.tool)why.push('a próxima cavidade usa outra ferramenta');
      if(!(s.spindle===3||s.spindle===4)||!fin(s.S))why.push('spindle sem rotação conhecida para religar');
      if(!fin(s.F))why.push('avanço F desconhecido');
    }
    // Depois do fim da cavidade, o 1º movimento do original deve ser o reposicionamento da próxima (rápido).
    let nextPt=-1;for(let l=c.lines.end+1;l<res.lines.length;l++)if(sp.first[l]>=0){nextPt=sp.first[l];break}
    if(nextPt<0||nextPt!==n.entryPoint||p.kind[nextPt]!==0)why.push('o original não vai direto ao reposicionamento da próxima cavidade');
    const endPt=sp.last[c.lines.end];const zEnd=endPt>=0?p.z[endPt]:NaN;
    if(!fin(n.clearZ)||!fin(zEnd)||Math.abs(n.clearZ-zEnd)>EPS)why.push('altura de chegada da próxima cavidade desconhecida');
    const top=Math.max(det.maxCutZ??-Infinity,fin(n.clearZ)?n.clearZ:-Infinity,det.g43.z);
    if(!(cfg.retractZ>=top-EPS))why.push('retração Z'+f3(cfg.retractZ)+' abaixo da altura do programa (Z'+f3(top)+')');
    if(det.maxCutZ!==null&&det.g43.z<det.maxCutZ-EPS)why.push('aproximação G43 abaixo do corte mais alto');
    plans.push({after:a,cav:c,next:n,s,why,g05:s&&fin(s.g05)&&s.g05!==0,g051:s&&fin(s.g051)&&s.g051!==0});
  }
  // Montagem: original linha a linha; blocos novos logo depois da linha de fim da cavidade.
  const sep=opt.sep||'\r\n';const lines=[],map=[],inserted=[];
  const byEnd=new Map(plans.map(x=>[x.cav.lines.end,x]));
  const tool=plans[0].s?plans[0].s.tool:null;
  const header=[
    '(PROGRAMA DE TESTE - PARADA PROGRAMADA GERADA NO SIMULADOR)',
    '(VALIDAR NA MAQUINA EM BLOCO A BLOCO E COM RAPIDO REDUZIDO ANTES DE PRODUCAO)',
    '(ORIGEM '+ascii(opt.name||'')+(opt.sha?' SHA256 '+opt.sha.slice(0,16).toUpperCase():'')+')',
    '(MAQUINA '+ascii(machine.name)+' - TROCA G53'+(fin(cfg.changeX)?' X'+f3(cfg.changeX):'')+' Y'+f3(cfg.changeY)+' Z'+f3(cfg.changeZ)+' - RETRACAO Z'+f3(cfg.retractZ)+')',
    '(POSICAO DE TROCA SEM COLISAO NAO VERIFICADA - CONFERIR COM A FERRAMENTA DO PROGRAMA)',
    '(PARADAS APOS CAVIDADES '+stops.map(lab).join(' ')+' DE '+labTotal+')'];
  if(opt.targetLine)header.splice(1,0,opt.targetLine);
  const push=(t,o)=>{lines.push(t);map.push(o)};
  let k=0;
  res.lines.forEach((line,l)=>{
    push(line,l);
    if(l===0&&/^\s*%/.test(line))header.forEach(h=>push(h,-1));
    const x=byEnd.get(l);if(!x)return;k++;
    const s=x.s,n=x.next;const at=lines.length;const st=[];const em=t=>{push(t,-1);st.push(t)};
    em('(PARADA PROGRAMADA '+k+' DE '+stops.length+' - APOS CAVIDADE '+lab(x.after)+' DE '+labTotal+' - T'+s.tool+')');
    if(x.g05)em('G05P0');
    if(x.g051)em('G05.1Q0');
    em('G0Z'+f3(cfg.retractZ));
    em('M9');em('M5');
    if(fin(cfg.changeX))em('G53G0X'+f3(cfg.changeX));
    em('G53G0Y'+f3(cfg.changeY));
    em('G53G0Z'+f3(cfg.changeZ));
    em('M00('+ascii('Trocar ou girar insertos T'+s.tool+' - Cycle Start continua')+')');
    em(stripN(det.home.text).trim());
    em('G'+s.plane+'G'+s.units+'G40G80G90G'+s.feedMode+'G'+s.wcs);
    em('G0X'+f4(n.entryXY[0])+'Y'+f4(n.entryXY[1]));
    em('S'+Math.round(s.S)+'M'+s.spindle);
    em('G43G0Z'+f4(det.g43.z)+'H'+s.H+(s.D?'D'+s.D:''));
    if(Math.abs(n.clearZ-det.g43.z)>EPS)em('G0Z'+f4(n.clearZ));
    if(s.coolant===7||s.coolant===8)em('M'+s.coolant);
    if(x.g051)em(lastBlock(res,x.cav.lines.end,/G0*5\.1Q/)||'G05.1Q'+s.g051);
    if(x.g05)em(lastBlock(res,x.cav.lines.end,/G0*5(?![\d.])P/)||'G05P'+s.g05);
    em('F'+f4(s.F).replace(/\.$/,''));
    inserted.push({after:x.after,lines:[at+1,lines.length],next:n.id,blocks:st,endLine:x.cav.lines.end,context:[res.lines[x.cav.lines.end],res.lines[n.lines.entry]]});
    if(x.why.length)issues.push({msg:'Parada depois da cavidade '+lab(x.after)+': '+x.why.join('; ')+'.',line:at+1});
  });
  Object.assign(out,{candidate:true,text:lines.join(sep),map,inserted,stops,tool,originalLines:res.lines.length,headerLines:header.length,config:{retractZ:cfg.retractZ,changeX:fin(cfg.changeX)?cfg.changeX:null,changeY:cfg.changeY,changeZ:cfg.changeZ}});
  const v=verify(res,det,out,cfg,opt);out.verify=v;issues.push(...v.problems);
  // Pendências físicas: nunca resolvidas pelo simulador.
  const pend=out.pending;
  pend.push('Rodar este programa de teste em bloco a bloco e com rápido reduzido antes de liberar para produção.');
  const pv=validation(cfg,'paradaProgramada');
  if(pv)pend.push('Parada programada validada fisicamente na '+machine.name+' ('+pv+'). Este programa novo continua sendo programa de teste: primeira execução supervisionada, conferindo fixação e altura da peça.');
  else{
  pend.push('A posição de troca foi levantada com T1 e G49. Conferir na máquina se ela serve para a T'+tool+' (comprimento e diâmetro diferentes).');
  pend.push('G53 com G43 ativo: confirmar no comando se o G53 desconsidera o comprimento da ferramenta (H) nas idas a Y e Z.');}
  pend.push('Retomada com '+stripN(det.home.text).trim()+' e G43 H'+(plans[0].s?plans[0].s.H:'?')+': conferir a altura da ponta antes de descer à peça.');
  if(plans.some(x=>x.g05||x.g051))pend.push('G05 ativo no original: a parada desliga com G05P0 antes de sair da peça e religa com o bloco do original na volta. Confirmar no manual do comando as restrições de G53 e M00 nesse modo.');
  if(!pv)pend.push('Caminho até a posição de troca sem colisão não verificado: fixação, cabeçote e cursos da máquina não estão cadastrados.');
  return done();
}

// ---------- conferência ----------
function verify(res,det,gen,cfg,opt={}){
  const r2=C.interpret(gen.text,opt.interpretOptions||{});const problems=[];
  const p=res.points,q=r2.points,A=spans(res),B=spans(r2);const keys=res.modalKeys;
  const same=(a,b)=>(Number.isNaN(a)&&Number.isNaN(b))||a===b||(fin(a)&&fin(b)&&Math.abs(a-b)<=1e-9);
  const say=(msg,line)=>{if(problems.length<8)problems.push({msg,line})};
  if(r2.firstUncertainLine!==null&&res.firstUncertainLine===null)say('O programa gerado tem código não interpretado (linha '+r2.firstUncertainLine+').',r2.firstUncertainLine);
  // 1. Cada linha do original, igual e em ordem.
  let o=0;for(let g=0;g<gen.map.length;g++){if(gen.map[g]<0)continue;if(gen.map[g]!==o||r2.lines[g]!==res.lines[o]){say('Linha '+(o+1)+' do original não está igual, ou fora de ordem, no gerado.',g+1);break}o++}
  if(o!==res.lines.length)say('O gerado não tem todas as linhas do original ('+o+' de '+res.lines.length+').',null);
  // 2. Movimentos e estado modal de cada linha do original.
  let cutPts=0,cutLen=0;let h1=2166136261>>>0,h2=2166136261>>>0;const buf=new Float64Array(1),u8=new Uint8Array(buf.buffer);
  const mix=(h,v)=>{buf[0]=v;for(let k=0;k<8;k++){h^=u8[k];h=Math.imul(h,16777619)>>>0}return h};
  const fields=[[p.x,q.x],[p.y,q.y],[p.z,q.z],[p.kind,q.kind],[p.tool,q.tool],[p.feed,q.feed],[p.rpm,q.rpm],[p.comp,q.comp]];
  let bad=0;
  for(let g=0;g<gen.map.length&&bad<3;g++){
    const l=gen.map[g];if(l<0)continue;
    const a0=A.first[l],a1=A.last[l],b0=B.first[g],b1=B.last[g];
    if((a0<0)!==(b0<0)||(a0>=0&&a1-a0!==b1-b0)){say('Linha '+(l+1)+' do original não produz os mesmos movimentos no gerado.',g+1);bad++;continue}
    const sa=res.modalAt[l],sb=r2.modalAt[g];
    if(sa&&sb)for(let k=0;k<keys.length;k++)if(!same(sa[k]??NaN,sb[k]??NaN)){say('Estado modal diferente na linha '+(g+1)+' do gerado ('+keys[k]+', linha '+(l+1)+' do original).',g+1);bad++;break}
    if(a0<0)continue;
    for(let i=a0,j=b0;i<=a1;i++,j++){
      if(fields.some(([u,w])=>!same(u[i],w[j]))){say('Movimento diferente na linha '+(g+1)+' do gerado (linha '+(l+1)+' do original).',g+1);bad++;break}
      if(CUT(p.kind[i])&&!(same(p.x[i-1],q.x[j-1])&&same(p.y[i-1],q.y[j-1])&&same(p.z[i-1],q.z[j-1]))){say('Corte da linha '+(g+1)+' do gerado começa em outro ponto que no original.',g+1);bad++;break}
    }
  }
  for(let i=1;i<p.x.length;i++)if(CUT(p.kind[i])){h1=mix(mix(mix(h1,p.x[i]),p.y[i]),p.z[i])}
  let expPts=0;for(let i=1;i<p.x.length;i++)if(CUT(p.kind[i]))expPts++;
  for(let j=1;j<q.x.length;j++)if(CUT(q.kind[j])){cutPts++;h2=mix(mix(mix(h2,q.x[j]),q.y[j]),q.z[j]);if(fin(q.x[j-1]))cutLen+=Math.hypot(q.x[j]-q.x[j-1],q.y[j]-q.y[j-1],q.z[j]-q.z[j-1])}
  if(cutPts!==expPts||h1!==h2)say('Os cortes do gerado ('+cutPts+' pontos) não são os cortes do original ('+expPts+' pontos): cavidade pulada, repetida ou alterada.',null);
  // 3. Cada parada: ordem dos movimentos, spindle/refrigeração, M00 e volta ao estado do original.
  const seq=[];
  for(const ins of gen.inserted){
    const [a,b]=ins.lines;const moves=[];
    for(let g=a-1;g<b;g++){
      const code=codeOf(r2.lines[g]);const g53=/G0*53(?![\d.])/.test(code);const ax=['X','Y','Z'].filter(c=>new RegExp(c+'[-+.\\d]').test(code));
      const m=r2.modalAt[g]?Object.fromEntries(keys.map((k,j)=>[k,r2.modalAt[g][j]])):null;
      if(B.first[g]>=0)for(let j=B.first[g];j<=B.last[g];j++)if(CUT(q.kind[j])){say('Parada depois da cavidade '+ins.after+': corte criado na linha '+(g+1)+'.',g+1)}
      if(ax.length||/M0*0(?![\d.])/.test(code))moves.push({g,g53,ax,m,pt:B.last[g],stop:/M0*0(?![\d.])/.test(code)});
    }
    const names=moves.map(v=>v.stop?'M00':(v.g53?'G53 ':'')+v.ax.join(''));
    const expect=['Z',...(fin(cfg.changeX)?['G53 X']:[]),'G53 Y','G53 Z','M00','G53 Z','XY','Z'];
    const ok=names.slice(0,expect.length).join('|')===expect.join('|')&&names.slice(expect.length).every(x=>x==='Z');
    if(!ok)say('Parada depois da cavidade '+ins.after+': sequência '+names.join(' → ')+' diferente da cadastrada.',a);
    else{
      const r=moves[0];const j=r.pt;
      if(!(same(q.x[j],q.x[j-1])&&same(q.y[j],q.y[j-1])&&Math.abs(q.z[j]-cfg.retractZ)<EPS&&q.z[j]>=q.z[j-1]-EPS))say('Parada depois da cavidade '+ins.after+': a primeira subida não é vertical até Z'+f3(cfg.retractZ)+'.',r.g+1);
      const firstG53=moves.find(v=>v.g53);if(!firstG53.m||firstG53.m.spindle!==5||firstG53.m.coolant!==9)say('Parada depois da cavidade '+ins.after+': spindle ou refrigeração ligados ao sair para a troca.',firstG53.g+1);
      const xy=moves.find(v=>v.ax.includes('X')&&v.ax.includes('Y')&&!v.g53);if(xy&&!Number.isNaN(q.z[xy.pt]))say('Parada depois da cavidade '+ins.after+': movimento em XY fora da altura de máquina.',xy.g+1);
      const down=moves[moves.indexOf(xy)+1];if(down&&(!down.m||down.m.spindle===5||down.m.lenComp!==43))say('Parada depois da cavidade '+ins.after+': descida sem spindle ligado ou sem G43.',down.g+1);
    }
    const s0=modalObj(res,ins.endLine),s1=modalObj(r2,b-1);const diff=s0&&s1?keys.filter(k=>!same(s0[k]??NaN,s1[k]??NaN)):['estado'];
    if(diff.length)say('Parada depois da cavidade '+ins.after+': estado modal não restabelecido ('+diff.join(', ')+').',b);
    const last=moves[moves.length-1];const nx=det.cavities[ins.after].entryXY;
    if(!last||!(same(q.x[last.pt],nx[0])&&same(q.y[last.pt],nx[1])&&Math.abs(q.z[last.pt]-det.cavities[ins.after].clearZ)<EPS))say('Parada depois da cavidade '+ins.after+': a volta não termina na entrada da cavidade '+(ins.after+1)+'.',b);
    seq.push({after:ins.after,sequence:names});
  }
  const m0=r=>r.lines.filter(l=>/M0*0(?![\d.])/.test(codeOf(l).replace(/^N\d+/,''))).length;
  if(m0(r2)!==m0(res)+gen.inserted.length)say('Número de M00 no gerado diferente do esperado.',null);
  return {ok:!problems.length,problems,cutPoints:cutPts,cutLength:cutLen,lines:r2.lines.length,sequences:seq,fingerprint:h2.toString(16).padStart(8,'0')};
}

const api={configStatus,resolve,edit,generate,verify,fileName,rangeLabel,validation,FIELDS};
if(node)module.exports=api;else root.CNCToolStop=api;
})(typeof self!=='undefined'?self:globalThis);
