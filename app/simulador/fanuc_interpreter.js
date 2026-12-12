/* Simulador CNC · interpretador FANUC (fresamento 3 eixos, subconjunto comprovado).
 * Puro: sem DOM. Roda no Worker, na página e no Node (testes).
 * Política: código não coberto é sinalizado e NÃO gera movimento. Depois do primeiro
 * código não interpretado, o estado CNC deixa de ser "confirmado" (só visualização nominal).
 * Coordenadas desconhecidas (G53/G28 sem origem de máquina cadastrada) ficam NaN: nada é inventado.
 */
(function(root){
'use strict';

const KIND={RAPID:0,FEED:1,ARC:2,CYCLE_RAPID:3,CYCLE_FEED:4};
const KIND_NAMES=['rápido','avanço','arco','ciclo (rápido)','ciclo (avanço)'];

// Códigos G reconhecidos e o que fazemos com eles.
const G_KNOWN=new Set([0,1,2,3,4,17,18,19,20,21,28,30,40,41,42,43,44,49,52,53,54,55,56,57,58,59,
  61,62,63,64,68,69,73,74,76,80,81,82,83,84,85,86,87,88,89,90,91,92,94,95,98,99]);
// Afetam tempo/suavização no comando real, não a trajetória nominal programada.
const G_TIMING_ONLY=new Set([5,5.1,8]);
const M_KNOWN=new Set([0,1,2,3,4,5,6,7,8,9,19,30,98,99]);
const CYCLES=new Set([73,74,76,81,82,83,84,85,86,87,88,89]);
const CYCLE_UNSUPPORTED=new Set([76,87]); // deslocamento orientado / mandrilamento de costas: não modelados
const AXIS_UNSUPPORTED=new Set(['A','B','C','U','V','W','E']);

const DIAG={
  MALFORMED:'PALAVRA_MALFORMADA',UNKNOWN_G:'G_NAO_INTERPRETADO',UNKNOWN_M:'M_NAO_INTERPRETADO',
  UNKNOWN_ADDR:'ENDERECO_NAO_INTERPRETADO',ROTARY:'EIXO_NAO_SUPORTADO',COMP:'RAIO_NAO_VERIFICADO',
  MACHINE_FRAME:'POSICAO_DE_MAQUINA_DESCONHECIDA',WCS_ASSUMED:'ORIGEM_ASSUMIDA',ARC:'ARCO_INVALIDO',
  SUB_MISSING:'SUBPROGRAMA_AUSENTE',MACRO:'MACRO_NAO_INTERPRETADA',LOOP:'LIMITE_DE_EXECUCAO',
  TIMING:'SUAVIZACAO_NAO_MODELADA',CYCLE:'CICLO_NAO_INTERPRETADO',NO_FEED:'AVANCO_AUSENTE',
  SKIP:'SALTO_DE_BLOCO',PECK:'FOLGA_DE_PICADA_PARAMETRO',G92:'G92_DESLOCAMENTO',TOOL:'FERRAMENTA_SEM_TROCA'
};

function decodeBytes(bytes){
  try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{return new TextDecoder('windows-1252').decode(bytes)}
}

// ---------- leitura de bloco ----------
function stripComments(line){
  let out='',depth=0,comment='',comments=[];
  for(let i=0;i<line.length;i++){
    const c=line[i];
    if(c==='('){if(depth===0)comment='';else comment+=c;depth++;continue}
    if(c===')'&&depth>0){depth--;if(depth===0)comments.push(comment);else comment+=c;continue}
    if(depth>0){comment+=c;continue}
    if(c===';'){comments.push(line.slice(i+1));break}
    out+=c;
  }
  return {code:out,comments};
}

const {makeParser,MacroError}=typeof module!=='undefined'&&module.exports?require('./fanuc_macro.js'):root.CNCMacro;

// Devolve {words:[[letra,valor,textoOriginal]], assign, flow, malformed}
function parseBlock(code,vars){
  const s=code.toUpperCase().replace(/\s+/g,' ').trim();
  const res={words:[],assigns:[],flow:null,malformed:null,macroError:null};
  if(!s)return res;
  // Controle de fluxo Macro B.
  let m;
  if((m=/^IF\s*(\[.*\])\s*GOTO\s*(.+)$/.exec(s))){res.flow={type:'IFGOTO',cond:m[1],target:m[2]};return res}
  if((m=/^IF\s*(\[.*\])\s*THEN\s*(.+)$/.exec(s))){res.flow={type:'IFTHEN',cond:m[1],then:m[2]};return res}
  if((m=/^GOTO\s*(.+)$/.exec(s))){res.flow={type:'GOTO',target:m[1]};return res}
  if((m=/^WHILE\s*(\[.*\])\s*DO\s*(\d+)$/.exec(s))){res.flow={type:'WHILE',cond:m[1],id:+m[2]};return res}
  if((m=/^END\s*(\d+)$/.exec(s))){res.flow={type:'END',id:+m[1]};return res}
  if((m=/^DO\s*(\d+)$/.exec(s))){res.flow={type:'DO',id:+m[1]};return res}
  const p=makeParser(s,vars);
  let i=0;
  while(i<s.length){
    const c=s[i];
    if(c===' '){i++;continue}
    if(c==='#'){ // atribuição #n=expr
      p.setPos(i+1);
      try{
        const idx=p.expr();p.ws();
        if(s[p.pos()]!=='=')throw new MacroError('= esperado');
        p.setPos(p.pos()+1);const v=p.expr();res.assigns.push([Math.round(idx),v]);i=p.pos();
      }catch(e){res.macroError=e.message;return res}
      continue;
    }
    if(!/[A-Z]/.test(c)){res.malformed='caractere inesperado "'+c+'"';return res}
    // Palavra: letra + número | letra + #expr | letra + [expr]
    const n=s[i+1];
    if(n==='#'||n==='['||(n==='-'&&s[i+2]==='#')){
      p.setPos(i+1);
      try{const v=p.expr();res.words.push([c,v,s.slice(i,p.pos())]);i=p.pos()}catch(e){res.macroError=e.message;return res}
      continue;
    }
    const mm=/^[+-]?(\d+\.?\d*|\.\d+)/.exec(s.slice(i+1));
    if(!mm){
      // Letras seguidas (ex.: "GG53", "GOTO" fora de contexto) não são palavras válidas.
      const word=/^[A-Z]+[^A-Z ]*/.exec(s.slice(i))[0];
      res.malformed='palavra "'+word+'" sem valor numérico';return res;
    }
    res.words.push([c,parseFloat(mm[0]),s.slice(i,i+1+mm[0].length)]);i+=1+mm[0].length;
  }
  return res;
}

// ---------- buffers crescentes ----------
class Grow{
  constructor(Type,n=4096){this.T=Type;this.a=new Type(n);this.n=0}
  push(v){if(this.n===this.a.length){const b=new this.T(this.a.length*2);b.set(this.a);this.a=b}this.a[this.n++]=v}
  out(){return this.a.slice(0,this.n)}
}

// ---------- interpretador ----------
function interpret(text,options={}){
  const opt=Object.assign({chordTolerance:0.01,maxBlocks:5e6,blockSkip:false,rapidMmMin:null,dRadius:null},options);
  const lines=text.split(/\r\n|\n|\r/);
  const nLines=lines.length;
  const diagnostics=[];
  const diag=(line,code,severity,message,extra)=>{diagnostics.push(Object.assign({line:line+1,code,severity,message,text:(lines[line]||'').slice(0,160)},extra||{}))};
  let firstUncertainLine=null;
  const lose=line=>{if(firstUncertainLine===null)firstUncertainLine=line+1};

  // Pré-processamento: comentários, N, O, índices.
  const pre=new Array(nLines);const nIndex=new Map();const oIndex=new Map();const camTools=new Map();const operations=[];
  for(let i=0;i<nLines;i++){
    let raw=lines[i];let skip=false;
    const t=raw.trimStart();
    if(t.startsWith('/')){skip=true;raw=t.slice(1)}
    const {code,comments}=stripComments(raw);
    let c=code.trim();
    for(const cm of comments){
      const op=/PERCURSO\s*-\s*(.*)$/i.exec(cm);if(op)operations.push({name:op[1].trim(),line:i+1});
      const tool=/^\s*(\d+)\s*\|([^|]+)\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*$/.exec(cm);
      if(tool)camTools.set(+tool[1],{t:+tool[1],name:tool[2].trim(),diameter:parseFloat(tool[3]),tipRadius:parseFloat(tool[4]),line:i+1,source:'comentário do CAM no programa'});
    }
    if(c==='%'||c===''){pre[i]={empty:true,skip};continue}
    let N=null,O=null;
    const nm=/^N\s*(\d+)\s*/i.exec(c);if(nm){N=+nm[1];c=c.slice(nm[0].length);if(!nIndex.has(N))nIndex.set(N,i)}
    const om=/^[O:]\s*(\d+)\s*/i.exec(c);if(om){O=+om[1];c=c.slice(om[0].length);if(!oIndex.has(O))oIndex.set(O,i)}
    pre[i]={code:c,N,O,skip,empty:c.trim()===''};
  }

  // Estado modal.
  const S={motion:0,plane:17,abs:true,inch:false,wcs:54,comp:40,dReg:0,lenComp:49,hReg:0,cycle:80,retract:98,feedMode:94,
    F:null,S:null,spindle:5,coolant:9,tool:null,selTool:null,cycleR:null,cycleZ:null,cycleQ:null,cycleP:null,cycleInitZ:null,
    shift:[0,0,0],rot:null,g05:0,g051:0};
  const pos=[NaN,NaN,NaN]; // posição programada no referencial de trabalho (sem deslocamentos)
  const vars=new Map();
  const wcsSeen=new Set();
  let compWarned=false,anyComp=false;

  // Saída
  const PX=new Grow(Float64Array),PY=new Grow(Float64Array),PZ=new Grow(Float64Array);
  const PB=new Grow(Int32Array),PK=new Grow(Uint8Array),PT=new Grow(Int16Array),PF=new Grow(Float32Array),PS=new Grow(Float32Array);
  const PC=new Grow(Uint8Array); // compensação de raio ativa (0/41/42)
  const modalAt=new Array(nLines).fill(null); // snapshot compacto por linha executada
  const executed=new Uint8Array(nLines);
  const flagged=new Uint8Array(nLines); // 1 = linha com código não interpretado
  const emit=(x,y,z,line,kind)=>{PX.push(x);PY.push(y);PZ.push(z);PB.push(line);PK.push(kind);PT.push(S.tool===null?-1:S.tool);PF.push(S.F===null?NaN:S.feedMode===95?(S.S===null?NaN:S.F*S.S):S.F);PS.push(S.S===null?NaN:S.S);PC.push(S.comp===40?0:S.comp)};
  // ponto inicial
  emit(NaN,NaN,NaN,-1,KIND.RAPID);

  const snapshot=()=>[S.motion,S.plane,S.abs?90:91,S.wcs,S.comp,S.dReg,S.lenComp,S.hReg,S.cycle,S.retract,S.feedMode,S.F,S.S,S.spindle,S.coolant,S.tool,S.inch?20:21,S.selTool,S.g05,S.g051];

  const toMm=v=>S.inch?v*25.4:v;
  const rotXY=(x,y)=>{if(!S.rot)return [x,y];const {cx,cy,a}=S.rot;const c=Math.cos(a),s=Math.sin(a);return [cx+(x-cx)*c-(y-cy)*s,cy+(x-cx)*s+(y-cy)*c]};

  function target(words,line){
    // Calcula alvo a partir das palavras X/Y/Z (absoluto/incremental), em mm.
    const t=pos.slice();const has=[false,false,false];
    ['X','Y','Z'].forEach((a,k)=>{
      if(words.has(a)){has[k]=true;const v=toMm(words.get(a));
        if(S.abs)t[k]=v+S.shift[k];
        else{t[k]=(Number.isFinite(pos[k])?pos[k]:NaN)+v;if(!Number.isFinite(pos[k]))diag(line,DIAG.MACHINE_FRAME,'aviso','Movimento incremental a partir de posição desconhecida: eixo '+a+' segue desconhecido.')}
      }
    });
    if(S.rot&&(has[0]||has[1])){const r=rotXY(t[0],t[1]);t[0]=r[0];t[1]=r[1]}
    return {t,has};
  }

  function linear(t,line,kind){emit(t[0],t[1],t[2],line,kind);pos[0]=t[0];pos[1]=t[1];pos[2]=t[2]}

  function arc(words,line,cw){
    const {t}=target(words,line);
    const ax=S.plane===17?[0,1,2]:S.plane===18?[2,0,1]:[1,2,0]; // G18: plano ZX (Z=1º, X=2º), G19: YZ
    const ijk={0:'I',1:'J',2:'K'};
    const s0=pos[ax[0]],s1=pos[ax[1]],e0=t[ax[0]],e1=t[ax[1]];
    if(![s0,s1,e0,e1].every(Number.isFinite)){diag(line,DIAG.ARC,'erro','Arco a partir de posição desconhecida: não desenhado.');lose(line);for(let k=0;k<3;k++)pos[k]=t[k];return}
    let c0,c1,r;
    if(words.has('R')){
      r=toMm(words.get('R'));const dx=e0-s0,dy=e1-s1,d=Math.hypot(dx,dy);
      if(d<1e-9){diag(line,DIAG.ARC,'erro','Arco com R e ponto final igual ao inicial: não interpretado.');lose(line);return}
      const h2=r*r-d*d/4;if(h2< -1e-6){diag(line,DIAG.ARC,'erro','Raio R menor que metade da corda: o comando real daria alarme. Arco não desenhado.');lose(line);return}
      const h=Math.sqrt(Math.max(0,h2));const mx=(s0+e0)/2,my=(s1+e1)/2;
      // Centro à direita/esquerda conforme sentido e sinal de R.
      const sgn=(cw?1:-1)*(r>0?1:-1);
      c0=mx+sgn*h*dy/d;c1=my-sgn*h*dx/d;r=Math.abs(r);
    }else{
      const a=words.has(ijk[ax[0]])?toMm(words.get(ijk[ax[0]])):0,b=words.has(ijk[ax[1]])?toMm(words.get(ijk[ax[1]])):0;
      c0=s0+a;c1=s1+b;r=Math.hypot(a,b);
      const r2=Math.hypot(e0-c0,e1-c1);
      if(Math.abs(r2-r)>0.01){diag(line,DIAG.ARC,'aviso','Raio inicial e final do arco diferem em '+Math.abs(r2-r).toFixed(3)+' mm (tolerância de alarme do comando não cadastrada).')}
    }
    let a0=Math.atan2(s1-c1,s0-c0),a1=Math.atan2(e1-c1,e0-c0);
    let sweep=a1-a0;
    if(cw){if(sweep>=-1e-12)sweep-=2*Math.PI}else{if(sweep<=1e-12)sweep+=2*Math.PI}
    // Círculo completo apenas com I/J/K e início=fim
    if(words.has('R')&&Math.abs(Math.abs(sweep)-2*Math.PI)<1e-9)sweep=0;
    const tol=Math.min(opt.chordTolerance,r);const step=r>tol?2*Math.acos(1-tol/r):Math.PI/8;
    const n=Math.max(1,Math.min(10000,Math.ceil(Math.abs(sweep)/Math.max(step,1e-3))));
    const s2=pos[ax[2]],e2=t[ax[2]];
    for(let k=1;k<=n;k++){
      const f=k/n,a=a0+sweep*f;const p=[0,0,0];
      p[ax[0]]=c0+r*Math.cos(a);p[ax[1]]=c1+r*Math.sin(a);p[ax[2]]=Number.isFinite(s2)&&Number.isFinite(e2)?s2+(e2-s2)*f:e2;
      if(k===n){p[ax[0]]=e0;p[ax[1]]=e1;p[ax[2]]=e2}
      emit(p[0],p[1],p[2],line,KIND.ARC);
    }
    for(let k=0;k<3;k++)pos[k]=t[k];
  }

  function cycle(words,line){
    if(CYCLE_UNSUPPORTED.has(S.cycle)){diag(line,DIAG.CYCLE,'erro','Ciclo G'+S.cycle+' não interpretado: nenhum movimento desenhado.');lose(line);flagged[line]=1;return}
    if(words.has('R'))S.cycleR=toMm(words.get('R'));
    if(words.has('Z'))S.cycleZ=toMm(words.get('Z'));
    if(words.has('Q'))S.cycleQ=toMm(words.get('Q'));
    if(words.has('P'))S.cycleP=words.get('P');
    const xy=target(new Map([...words].filter(([k])=>k==='X'||k==='Y')),line).t;
    if(S.cycleInitZ===null)S.cycleInitZ=pos[2];
    const init=S.cycleInitZ;
    if(S.cycleR===null||S.cycleZ===null||!Number.isFinite(init)){diag(line,DIAG.CYCLE,'erro','Ciclo sem R, Z ou altura inicial conhecida: furo não desenhado.');lose(line);flagged[line]=1;pos[0]=xy[0];pos[1]=xy[1];return}
    const R=S.abs?S.cycleR+S.shift[2]:init+S.cycleR;
    const Zb=S.abs?S.cycleZ+S.shift[2]:R+S.cycleZ;
    const reps=words.has('K')?Math.max(0,Math.round(words.get('K'))):words.has('L')?Math.max(0,Math.round(words.get('L'))):1;
    for(let rep=0;rep<reps;rep++){
      const p=rep===0?xy:target(new Map([...words].filter(([k])=>k==='X'||k==='Y')),line).t;
      linear([p[0],p[1],pos[2]],line,KIND.CYCLE_RAPID);
      linear([p[0],p[1],R],line,KIND.CYCLE_RAPID);
      if((S.cycle===83||S.cycle===73)&&S.cycleQ>0){
        let depth=R;
        while(depth>Zb+1e-9){
          const next=Math.max(Zb,depth-S.cycleQ);
          if(depth!==R)linear([p[0],p[1],depth],line,KIND.CYCLE_RAPID);
          linear([p[0],p[1],next],line,KIND.CYCLE_FEED);
          depth=next;
          if(depth>Zb+1e-9)linear([p[0],p[1],S.cycle===83?R:depth],line,KIND.CYCLE_RAPID);
        }
      }else linear([p[0],p[1],Zb],line,KIND.CYCLE_FEED);
      const feedOut=S.cycle===84||S.cycle===74||S.cycle===85||S.cycle===89;
      linear([p[0],p[1],R],line,feedOut?KIND.CYCLE_FEED:KIND.CYCLE_RAPID);
      if(S.retract===98)linear([p[0],p[1],init],line,KIND.CYCLE_RAPID);
    }
  }

  // Execução com fluxo (GOTO/WHILE/M98)
  let line=0,count=0;const callStack=[];const loopStack=[];
  const evalCond=c=>{const p=makeParser(c.toUpperCase(),vars);return p.expr()};
  const findN=(n)=>nIndex.has(n)?nIndex.get(n):null;
  while(line<nLines){
    if(++count>opt.maxBlocks){diag(line,DIAG.LOOP,'erro','Limite de '+opt.maxBlocks+' blocos executados atingido (laço?). Interpretação interrompida.');lose(line);break}
    const b=pre[line];
    if(!b||b.empty){line++;continue}
    if(b.skip&&opt.blockSkip){line++;continue}
    if(b.skip&&!diagnostics.some(d=>d.code===DIAG.SKIP))diag(line,DIAG.SKIP,'info','Blocos com "/" executados (chave de salto de bloco considerada desligada).');
    executed[line]=1;
    const pb=parseBlock(b.code,vars);
    if(pb.macroError){diag(line,DIAG.MACRO,'erro','Macro não interpretada: '+pb.macroError);lose(line);flagged[line]=1;line++;continue}
    if(pb.malformed){diag(line,DIAG.MALFORMED,'erro','Bloco não interpretado: '+pb.malformed+'. Nenhum movimento desenhado para esta linha.');lose(line);flagged[line]=1;modalAt[line]=snapshot();line++;continue}
    if(pb.flow){
      const f=pb.flow;let jump=null;
      try{
        if(f.type==='GOTO'){jump=findN(Math.round(evalCond(f.target)))}
        else if(f.type==='IFGOTO'){if(evalCond(f.cond))jump=findN(Math.round(evalCond(f.target)))}
        else if(f.type==='IFTHEN'){if(evalCond(f.cond)){const inner=parseBlock(f.then,vars);for(const [k,v] of inner.assigns)vars.set(k,v)}}
        else if(f.type==='WHILE'){
          if(evalCond(f.cond))loopStack.push({id:f.id,line});
          else{let k=line+1;for(;k<nLines;k++){const q=pre[k];if(q&&!q.empty&&new RegExp('^END\\s*'+f.id+'$').test(q.code.toUpperCase().replace(/\s+/g,' ').trim()))break}jump=k+1}
        }
        else if(f.type==='END'){const top=loopStack.pop();if(top&&top.id===f.id)jump=top.line}
        if((f.type==='GOTO'||f.type==='IFGOTO')&&jump===null&&(f.type==='GOTO'||evalCond(f.cond)))throw new MacroError('destino N inexistente');
      }catch(e){diag(line,DIAG.MACRO,'erro','Controle de fluxo não interpretado: '+e.message);lose(line);flagged[line]=1;line++;continue}
      modalAt[line]=snapshot();line=jump!==null?jump:line+1;continue;
    }
    for(const [k,v] of pb.assigns)vars.set(k,v);
    // Agrupa palavras
    const words=new Map();const gs=[];const ms=[];let problem=null;
    for(const [L,v,raw] of pb.words){
      if(v===null){problem='variável sem valor em '+raw;break}
      if(L==='G')gs.push(Math.round(v*10)/10);
      else if(L==='M')ms.push(Math.round(v));
      else if(AXIS_UNSUPPORTED.has(L)){diag(line,DIAG.ROTARY,'erro','Endereço '+L+' não existe na máquina de 3 eixos cadastrada: bloco não interpretado.');problem='eixo';break}
      else if(!'XYZIJKRFSTDHPQLN'.includes(L)){diag(line,DIAG.UNKNOWN_ADDR,'erro','Endereço '+L+' não interpretado: bloco ignorado.');problem='endereço';break}
      else words.set(L,v);
    }
    if(problem){if(problem.startsWith('variável'))diag(line,DIAG.MACRO,'erro','Bloco não interpretado: '+problem+'.');lose(line);flagged[line]=1;modalAt[line]=snapshot();line++;continue}
    const unknownG=gs.filter(g=>!G_KNOWN.has(g)&&!G_TIMING_ONLY.has(g));
    if(unknownG.length){diag(line,DIAG.UNKNOWN_G,'erro','G'+unknownG.join(', G')+' não interpretado: bloco ignorado, nenhum movimento desenhado. A partir daqui o estado CNC não está confirmado.',{codes:unknownG.map(g=>'G'+g)});lose(line);flagged[line]=1;modalAt[line]=snapshot();line++;continue}
    for(const g of gs)if(G_TIMING_ONLY.has(g))diag(line,DIAG.TIMING,'info','G'+g+' reconhecido: suavização/antecipação do comando não modelada; trajetória nominal mantida.');
    const unknownM=ms.filter(m=>!M_KNOWN.has(m));
    if(unknownM.length){diag(line,DIAG.UNKNOWN_M,'erro','M'+unknownM.join(', M')+' é função específica da máquina e não foi interpretada. O que ela faz não está cadastrado.',{codes:unknownM.map(m=>'M'+m)});lose(line);flagged[line]=1}

    // Modais
    let motionThisBlock=null,nonModal=null;
    for(const g of gs){
      if([0,1,2,3].includes(g)){S.motion=g;motionThisBlock=g;S.cycle=80;S.cycleInitZ=null}
      else if([17,18,19].includes(g))S.plane=g;
      else if(g===20)S.inch=true;else if(g===21)S.inch=false;
      else if(g===90)S.abs=true;else if(g===91)S.abs=false;
      else if(g===94||g===95)S.feedMode=g;
      else if(g>=54&&g<=59){S.wcs=g;wcsSeen.add(g)}
      else if(g===40||g===41||g===42){S.comp=g;if(g!==40)anyComp=true}
      else if(g===43||g===44||g===49)S.lenComp=g;
      else if(g===80){S.cycle=80;S.cycleInitZ=null}
      else if(CYCLES.has(g)){if(S.cycle===80)S.cycleInitZ=null;S.cycle=g;S.motion=-1;motionThisBlock=-1}
      else if(g===98||g===99)S.retract=g;else if(g===5||g===5.1){if(g===5&&words.has('P'))S.g05=words.get('P');if(g===5.1&&words.has('Q'))S.g051=words.get('Q')} // G05 P / G05.1 Q: estado guardado; tempo não modelado
      else if(g===68)nonModal=68;else if(g===69)S.rot=null;
      else if([4,28,30,52,53,92].includes(g))nonModal=g;
    }
    if(words.has('F'))S.F=toMm(words.get('F'));
    if(words.has('S'))S.S=words.get('S');
    if(words.has('T'))S.selTool=Math.round(words.get('T'));
    if(words.has('D'))S.dReg=Math.round(words.get('D'));
    if(words.has('H'))S.hReg=Math.round(words.get('H'));
    for(const m of ms){
      if(m===3||m===4)S.spindle=m;else if(m===5)S.spindle=5;
      else if(m===7||m===8)S.coolant=m;else if(m===9)S.coolant=9;
      else if(m===6){if(S.selTool===null)diag(line,DIAG.TOOL,'aviso','M6 sem T selecionado.');S.tool=S.selTool}
    }
    if(S.comp!==40&&!compWarned){compWarned=true;diag(line,DIAG.COMP,'aviso','G'+S.comp+' com D'+S.dReg+': o valor real do corretor D não está cadastrado. O percurso mostrado é o programado (nominal), não o centro real da ferramenta.')}

    // Movimento
    const hasAxis=words.has('X')||words.has('Y')||words.has('Z');
    if(nonModal===53){
      // G53: coordenadas de máquina. Sem a relação G54↔máquina cadastrada, os eixos citados ficam desconhecidos.
      ['X','Y','Z'].forEach((a,k)=>{if(words.has(a))pos[k]=NaN});
      if(hasAxis)emit(pos[0],pos[1],pos[2],line,KIND.RAPID);
      if(!diagnostics.some(d=>d.code===DIAG.MACHINE_FRAME&&d.g===53))diag(line,DIAG.MACHINE_FRAME,'info','G53 move em coordenadas de máquina; a posição em relação à peça não está cadastrada. O eixo fica sem posição até o próximo movimento absoluto.',{g:53});
    }else if(nonModal===28||nonModal===30){
      const {t}=target(words,line);if(hasAxis)linear(t,line,KIND.RAPID);
      ['X','Y','Z'].forEach((a,k)=>{if(words.has(a))pos[k]=NaN});emit(pos[0],pos[1],pos[2],line,KIND.RAPID);
      diag(line,DIAG.MACHINE_FRAME,'info','G'+nonModal+': ponto de referência da máquina não cadastrado; eixos ficam sem posição até o próximo movimento absoluto.');
    }else if(nonModal===52){
      ['X','Y','Z'].forEach((a,k)=>{if(words.has(a))S.shift[k]=toMm(words.get(a))});
    }else if(nonModal===92){
      ['X','Y','Z'].forEach((a,k)=>{if(words.has(a)){if(Number.isFinite(pos[k]))S.shift[k]=pos[k]-toMm(words.get(a));else{diag(line,DIAG.G92,'erro','G92 com posição desconhecida: deslocamento não interpretado.');lose(line);flagged[line]=1}}});
    }else if(nonModal===4){/* pausa: sem movimento */}
    else if(nonModal===68){
      if(S.plane!==17){diag(line,DIAG.UNKNOWN_G,'erro','G68 fora do plano G17 não interpretado.');lose(line);flagged[line]=1}
      else{const cx=words.has('X')?toMm(words.get('X')):Number.isFinite(pos[0])?pos[0]:0,cy=words.has('Y')?toMm(words.get('Y')):Number.isFinite(pos[1])?pos[1]:0;S.rot={cx,cy,a:(words.get('R')||0)*Math.PI/180}}
    }
    else if(S.cycle!==80&&(hasAxis||motionThisBlock===-1)){if(words.has('X')||words.has('Y')||words.has('Z')||words.has('R'))cycle(words,line)}
    else if(hasAxis){
      if(S.motion===0)linear(target(words,line).t,line,KIND.RAPID);
      else if(S.motion===1){if(S.F===null)diag(line,DIAG.NO_FEED,'erro','G1 sem avanço F definido: o comando real daria alarme.');linear(target(words,line).t,line,KIND.FEED)}
      else if(S.motion===2||S.motion===3){if(S.F===null)diag(line,DIAG.NO_FEED,'erro','Arco sem avanço F definido.');arc(words,line,S.motion===2)}
    }
    modalAt[line]=snapshot();
    // Subprogramas e fim
    if(ms.includes(98)){
      const P=words.has('P')?Math.round(words.get('P')):null;
      let target_=P!==null?oIndex.get(P):undefined;
      if(target_===undefined&&P!==null&&P>9999)target_=oIndex.get(P%10000);
      if(target_===undefined){diag(line,DIAG.SUB_MISSING,'erro','M98 P'+P+': subprograma não está no arquivo importado. Interpretação interrompida para não inventar movimentos.');lose(line);flagged[line]=1;break}
      const L=words.has('L')?Math.round(words.get('L')):P>9999?Math.floor(P/10000):1;
      callStack.push({ret:line+1,left:L-1,start:target_});line=target_+1;continue;
    }
    if(ms.includes(99)){
      if(callStack.length){const top=callStack[callStack.length-1];if(top.left>0){top.left--;line=top.start+1;continue}callStack.pop();line=top.ret;continue}
      break;
    }
    if(ms.includes(30)||ms.includes(2))break;
    line++;
  }
  if(wcsSeen.size>1)diag(0,DIAG.WCS_ASSUMED,'aviso','O programa usa '+[...wcsSeen].sort().map(w=>'G'+w).join(', ')+'. Os deslocamentos de origem não estão cadastrados: todas são mostradas sobre a mesma origem.');

  const points={x:PX.out(),y:PY.out(),z:PZ.out(),block:PB.out(),kind:PK.out(),tool:PT.out(),feed:PF.out(),rpm:PS.out(),comp:PC.out()};
  const summary=summarize(points,camTools,diagnostics,opt);
  return {lines,points,modalAt,executed,flagged,diagnostics,camTools:[...camTools.values()],operations,firstUncertainLine,summary,
    modalKeys:['motion','plane','dist','wcs','comp','D','lenComp','H','cycle','retract','feedMode','F','S','spindle','coolant','tool','units','selTool','g05','g051']};
}

function summarize(p,camTools,diagnostics,opt){
  const n=p.x.length;const tools=new Map();let feedLen=0,rapidLen=0,feedTime=0,rapidLenKnown=0;
  const bounds={min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity]};const cutBounds={min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity]};
  for(let i=1;i<n;i++){
    const ax=p.x[i-1],ay=p.y[i-1],az=p.z[i-1],bx=p.x[i],by=p.y[i],bz=p.z[i];
    const ok=Number.isFinite(ax)&&Number.isFinite(ay)&&Number.isFinite(az)&&Number.isFinite(bx)&&Number.isFinite(by)&&Number.isFinite(bz);
    if(!ok)continue;
    const len=Math.hypot(bx-ax,by-ay,bz-az);const k=p.kind[i];const cut=k===1||k===2||k===4;
    const t=p.tool[i];if(!tools.has(t))tools.set(t,{t,zMin:Infinity,feeds:new Set(),rpm:new Set(),cutLength:0,feedTime:0,firstPoint:i});
    const tr=tools.get(t);
    for(let a=0;a<3;a++){const v=[bx,by,bz][a];if(v<bounds.min[a])bounds.min[a]=v;if(v>bounds.max[a])bounds.max[a]=v;if(cut){if(v<cutBounds.min[a])cutBounds.min[a]=v;if(v>cutBounds.max[a])cutBounds.max[a]=v}}
    if(cut){
      feedLen+=len;tr.cutLength+=len;if(bz<tr.zMin)tr.zMin=bz;
      const f=p.feed[i];if(Number.isFinite(f)&&f>0){tr.feeds.add(f);const tm=len/f;feedTime+=tm;tr.feedTime+=tm}
      if(Number.isFinite(p.rpm[i]))tr.rpm.add(p.rpm[i]);
    }else{rapidLen+=len;rapidLenKnown++}
  }
  const toolList=[...tools.values()].filter(t=>t.t>=0||t.cutLength>0).map(t=>({t:t.t,zMin:Number.isFinite(t.zMin)?t.zMin:null,feeds:[...t.feeds].sort((a,b)=>a-b),rpm:[...t.rpm].sort((a,b)=>a-b),cutLength:t.cutLength,feedTimeMin:t.feedTime,cam:camTools.get(t.t)||null}));
  return {points:n,feedLength:feedLen,rapidLength:rapidLen,feedTimeMin:feedTime,rapidTimeMin:opt.rapidMmMin?rapidLen/opt.rapidMmMin:null,
    bounds:Number.isFinite(bounds.min[0])?bounds:null,cutBounds:Number.isFinite(cutBounds.min[0])?cutBounds:null,tools:toolList,
    errors:diagnostics.filter(d=>d.severity==='erro').length,warnings:diagnostics.filter(d=>d.severity==='aviso').length};
}

async function sha256Hex(bytes){
  if(root.crypto&&root.crypto.subtle){const h=await root.crypto.subtle.digest('SHA-256',bytes);return [...new Uint8Array(h)].map(b=>b.toString(16).padStart(2,'0')).join('')}
  return null;
}

const api={interpret,parseBlock,decodeBytes,sha256Hex,KIND,KIND_NAMES,DIAG};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.CNCInterpreter=api;
})(typeof self!=='undefined'?self:globalThis);
