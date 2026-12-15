/* Simulador CNC · Programas gerados pelo próprio simulador e reabertos (exportados e importados de novo).
 * Puro: sem DOM. Usa o interpretador, a retomada (cavity_resume.js) e a parada programada (tool_change_stop.js).
 * Regras:
 *  - Programa com parada programada: os blocos da parada são retirados e o programa de dentro só é aceito se,
 *    gerando de novo as mesmas paradas com os valores do cabeçalho, o texto sai idêntico ao arquivo aberto. Assim a
 *    retomada trabalha sobre os blocos do original (alturas, G43/H e entrada da cavidade do próprio original) e não
 *    sobre a sequência de troca (G53 em coordenada de máquina, H0 do bloco de retorno).
 *  - Programa retomado: o cabeçalho "(CAVIDADES … DE N)" dá o número original de cada cavidade; só vale se a
 *    quantidade bater com as cavidades reconhecidas. A numeração original segue em todas as gerações.
 *  - Retomar sobre programa com paradas: retomada conferida contra o programa de dentro e, por padrão, as paradas
 *    seguintes mantidas (nunca a que já passou), geradas de novo com a posição cadastrada da máquina de destino e
 *    conferidas. Nada é liberado sem as duas conferências.
 */
(function(root){
'use strict';
const node=typeof module!=='undefined'&&module.exports;
const C=node?require('./fanuc_interpreter.js'):root.CNCInterpreter;
const R=node?require('./cavity_resume.js'):root.CNCResume;
const T=node?require('./tool_change_stop.js'):root.CNCToolStop;
const STOP_HEAD='(PROGRAMA DE TESTE - PARADA PROGRAMADA GERADA NO SIMULADOR)';
const RESUME_HEAD='(RETOMADA GERADA NO SIMULADOR - NAO E O PROGRAMA ORIGINAL)';
const num='(-?\\d+(?:\\.\\d*)?)';
const sepOf=text=>text.includes('\r\n')?'\r\n':text.includes('\n')?'\n':'\r';
const split=text=>text.split(/\r\n|\r|\n/);
function expand(ranges){const out=[];for(const r of ranges){const m=/^(\d+)(?:-(\d+))?$/.exec(r);if(!m)return null;const a=+m[1],b=m[2]?+m[2]:a;if(b<a)return null;for(let i=a;i<=b;i++)out.push(i)}return out}

// Camada "retomada": números originais das cavidades (último cabeçalho de retomada do arquivo).
function resumeLayer(lines){
  if(!lines.some(l=>l.trim()===RESUME_HEAD))return null;
  let cav=null,origin=null;
  for(const l of lines){const t=l.trim();let m=/^\(CAVIDADES ([\d -]+) DE (\d+)\)$/.exec(t);if(m)cav={ids:expand(m[1].trim().split(/\s+/)),total:+m[2]};m=/^\(ORIGEM ([^)]*?)(?: SHA256 ([0-9A-F]{16}))?\)$/.exec(t);if(m&&!origin)origin={name:m[1].trim(),sha:m[2]||null}}
  if(!cav||!cav.ids)return null;
  return {kind:'retomada',labels:cav.ids,total:cav.total,origin};
}

// Camada "parada programada": cabeçalho, paradas e programa de dentro (texto), conferido por regeneração.
function stopLayer(text){
  const lines=split(text),sep=sepOf(text);
  const h=lines.findIndex(l=>l.trim()===STOP_HEAD);if(h<0||h>2)return null;
  let i=h+1,target=null;const head={};
  for(;i<lines.length&&i<h+10;i++){
    const t=lines[i].trim();let m;
    if(/^\(MAQUINA DE DESTINO .*\)$/.test(t)){target=t;continue}
    if(/^\(VALIDAR NA MAQUINA/.test(t)||/^\(POSICAO DE TROCA SEM COLISAO/.test(t))continue;
    if((m=/^\(ORIGEM ([^)]*?)(?: SHA256 ([0-9A-F]{16}))?\)$/.exec(t))){head.name=m[1].trim();head.sha=m[2]||null;continue}
    if((m=new RegExp('^\\(MAQUINA (.+) - TROCA G53(?: X'+num+')? Y'+num+' Z'+num+' - RETRACAO Z'+num+'\\)$').exec(t))){head.machine=m[1];head.cfg={changeX:m[2]!==undefined?+m[2]:null,changeY:+m[3],changeZ:+m[4],retractZ:+m[5]};continue}
    if((m=/^\(PARADAS APOS CAVIDADES ([\d ]+) DE (\d+)\)$/.exec(t))){head.stops=m[1].trim().split(/\s+/).map(Number);head.total=+m[2];i++;break}
    break;
  }
  if(!head.cfg||!head.stops)return {kind:'parada',ok:false,why:'cabeçalho da parada programada incompleto ou alterado'};
  // Blocos de cada parada: do comentário "(PARADA PROGRAMADA k DE n - APOS CAVIDADE c …)" até o F que fecha a volta.
  const inner=[],segments=[];
  for(let l=0;l<lines.length;l++){
    if(l>=h&&l<i)continue; // cabeçalho
    const m=/^\(PARADA PROGRAMADA (\d+) DE (\d+) - APOS CAVIDADE (\d+) DE (\d+) - T(\d+)\)$/.exec(lines[l].trim());
    if(m){let e=l+1;while(e<lines.length&&!/^F\d+(\.\d*)?$/.test(lines[e].trim())&&e<l+30)e++;
      if(e>=lines.length||e>=l+30)return {kind:'parada',ok:false,why:'blocos da parada depois da cavidade '+m[3]+' incompletos ou alterados'};
      segments.push({after:+m[3],from:l+1,to:e+1});l=e;continue}
    inner.push(lines[l]);
  }
  if(segments.length!==head.stops.length||segments.some((s,k)=>s.after!==head.stops[k]))return {kind:'parada',ok:false,why:'paradas do cabeçalho diferentes dos blocos do programa'};
  return {kind:'parada',ok:null,head,target,segments,innerText:inner.join(sep),sep};
}

// Corpo do arquivo sem o cabeçalho da parada (linhas de identificação mudam entre versões; os blocos não).
function body(text){const l=split(text);const k=l.findIndex(x=>/^\(PARADAS APOS CAVIDADES /.test(x.trim()));return k<0?text:[l[0],...l.slice(k)].join('\n')}
// Análise completa: camadas reconhecidas e número original de cada cavidade do arquivo aberto.
function analyze(text,count){
  const out={stop:null,resume:null,labels:null,labelTotal:null,notes:[]};
  let base=text;
  const st=stopLayer(text);
  if(st){
    out.stop=st;
    if(st.ok===false){out.notes.push('Parada programada reconhecida no cabeçalho, mas '+st.why+': o arquivo é tratado como programa comum.');out.stop=null}
    else{
      const res=C.interpret(st.innerText),det=R.detect(res);const rl=resumeLayer(split(st.innerText));
      const labels=rl&&rl.labels.length===det.cavities.length?rl.labels:null;
      const pos=st.head.stops.map(a=>labels?labels.indexOf(a)+1:a);
      const machine={id:'arquivo',name:st.head.machine,cfg:Object.assign({stopCode:'M00',confirmedBy:'cabeçalho do arquivo'},st.head.cfg),status:{ready:true,missing:[],stopReady:true}};
      const g=pos.every(x=>x>0)?T.generate(res,det,pos,machine,{name:st.head.name,sha:st.head.sha||undefined,sep:st.sep,targetLine:st.target,labels:labels||undefined,labelTotal:labels?rl.total:undefined}):null;
      if(!g||!g.candidate||body(g.text)!==body(text)){out.notes.push('Parada programada reconhecida, mas o arquivo não confere com a geração do simulador (editado depois de exportado?): tratado como programa comum.');out.stop=null}
      else{st.ok=true;st.res=res;st.det=det;base=st.innerText}
    }
  }
  const rl=resumeLayer(split(base));
  if(rl){const n=count!==undefined?count:(out.stop?out.stop.det.cavities.length:R.detect(C.interpret(base)).cavities.length);
    if(rl.labels.length===n){out.resume=rl;out.labels=rl.labels;out.labelTotal=rl.total}
    else out.notes.push('Cabeçalho de retomada com '+rl.labels.length+' cavidades, programa com '+n+': numeração do próprio arquivo.')}
  return out;
}

// Retomar: ids = cavidades do arquivo aberto (posição). opt.keepStops = números originais das paradas a manter
// (padrão: as do arquivo depois das cavidades escolhidas, menos a última escolhida). opt.machine = máquina de destino.
function resume(text,ids,opt={}){
  const L=opt.analysis||analyze(text);const sep=opt.sep||sepOf(text);
  const lab=id=>L.labels?L.labels[id-1]:id;
  const orig=L.resume&&L.resume.origin;
  const base=L.stop?{res:L.stop.res,det:L.stop.det,name:orig?orig.name:L.stop.head.name,sha:orig?orig.sha:L.stop.head.sha}:{res:opt.res||C.interpret(text),det:null,name:orig?orig.name:opt.name,sha:orig?orig.sha:opt.sha};
  if(!base.det)base.det=opt.det||R.detect(base.res);
  const sorted=[...new Set(ids.map(Number))].filter(id=>base.det.cavities[id-1]).sort((a,b)=>a-b);
  const g=R.generate(base.res,base.det,sorted,{name:base.name||opt.name,sha:base.sha||opt.sha,sep,targetLine:opt.targetLine,labels:L.labels||undefined,labelTotal:L.labelTotal||undefined});
  const fromStops=L.stop?L.stop.head.stops:[];
  const lastLab=sorted.length?lab(sorted[sorted.length-1]):null;
  const want=(Array.isArray(opt.keepStops)?opt.keepStops:fromStops).map(Number);
  const keep=sorted.map(lab).filter(x=>x!==lastLab&&want.includes(x));
  g.lineage={stop:!!L.stop,resume:!!L.resume,source:L.stop?L.stop.head.name:null,fileStops:fromStops,stopsKept:keep,stopsDropped:fromStops.filter(x=>!keep.includes(x)),labels:sorted.map(lab),notes:L.notes};
  if(L.stop)g.notes.unshift('Programa aberto com parada programada (paradas depois das cavidades '+fromStops.join(', ')+'): a retomada foi montada sobre os blocos do programa de dentro, conferido por regeneração idêntica; a sequência de troca (G53, H0 do retorno) não é usada como entrada de cavidade.');
  if(!keep.length||!g.candidate)return g;
  // Paradas mantidas: geradas de novo sobre a retomada, com a posição cadastrada da máquina de destino.
  const m=opt.machine;
  if(!m||!m.status||!m.status.ready){const msg='Paradas mantidas depois das cavidades '+keep.join(', ')+': '+(m?m.name+' sem posição de troca conferida para a parada por cavidade':'máquina de destino não informada')+'. Desmarque as paradas ou escolha a máquina com a posição cadastrada.';
    g.issues.unshift({msg,line:null});g.blocked.unshift(msg);g.ok=g.exportable=false;return g}
  const r1=C.interpret(g.text),d1=R.detect(r1);
  const pos=keep.map(x=>sorted.map(lab).indexOf(x)+1);
  const resumeName=g.fileName;
  const t=T.generate(r1,d1,pos,m,{name:resumeName,sha:base.sha||opt.sha||undefined,sep,targetLine:opt.targetLine,labels:sorted.map(lab),labelTotal:L.labelTotal||base.det.cavities.length});
  if(L.stop&&L.stop.head.machine&&m.cfg&&(L.stop.head.cfg.changeY!==m.cfg.changeY||L.stop.head.cfg.changeZ!==m.cfg.changeZ||(L.stop.head.cfg.changeX??null)!==(m.cfg.changeX??null)))
    g.notes.push('As paradas mantidas usam a posição cadastrada da '+m.name+' (máquina de destino), não a do arquivo aberto ('+L.stop.head.machine+').');
  // Linhas da retomada → linhas do programa final (transições e pendências apontam para o arquivo exportado).
  const back=new Map();(t.map||[]).forEach((o,gl)=>{if(o>=0&&!back.has(o+1))back.set(o+1,gl+1)});
  const mapLine=l=>l?back.get(l)||l:l;
  g.transitions=g.transitions.map(x=>Object.assign({},x,{lines:x.lines.map(mapLine)}));
  g.issues=g.issues.map(x=>Object.assign({},x,{line:mapLine(x.line),end:x.end?mapLine(x.end):x.end}));
  g.issues.push(...(t.issues||[]));for(const h of t.hard||[])g.issues.push({msg:h,line:null});
  g.stopprog={stops:t.stops,labels:t.labels,machine:t.machine,verify:t.verify,pending:t.pending,config:t.config,inserted:(t.inserted||[]).map(x=>({after:x.after,lines:x.lines}))};
  g.text=t.text||g.text;g.fileName=t.fileName;g.candidate=!!t.candidate;
  g.blocked=[...g.hard,...g.issues.map(i=>i.msg)];g.ok=g.exportable=g.candidate&&!g.blocked.length;
  return g;
}

const api={analyze,resume,stopLayer,resumeLayer};
if(node)module.exports=api;else root.CNCLineage=api;
})(typeof self!=='undefined'?self:globalThis);
