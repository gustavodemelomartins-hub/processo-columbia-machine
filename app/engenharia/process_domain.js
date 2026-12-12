/* Processos locais (engenharia → operador): leitura dos TAPs, tipo de operação, biblioteca de setups e pendências.
 * Puro: sem DOM, sem rede. Nada aqui grava arquivo, altera TAP ou decide engenharia sozinho.
 * Regras:
 *  - Tudo o que vem do TAP é "extraído" (cabeçalho do CAM ou texto do programa) e mostra a origem.
 *  - Correspondência com o setup de referência por tipo de operação, ferramenta, diâmetro, percurso e máquina;
 *    nunca pelo número do programa.
 *  - Configuração que depende da geometria (fixação, origem, profundidade, compensação, posições de segurança)
 *    é sugestão até ser conferida no processo novo.
 *  - Divergência entre nome de percurso e ferramenta é sinalizada para a engenharia; o TAP não é corrigido.
 *  - Programa que falta na sequência é mostrado como não recebido; nenhuma operação é inventada.
 */
const ProcessDomain=(()=>{
 const num=v=>{if(v===null||v===undefined||v==='')return null;const n=typeof v==='number'?v:Number(String(v).trim().replace(',','.'));return Number.isFinite(n)?n:null};
 const stripComments=s=>s.replace(/\([^)]*\)/g,'').replace(/;.*/,'');
 const progNumber=name=>{const m=/O0*(\d+)/i.exec(String(name||''));return m?+m[1]:null};

 // ---------- leitura do TAP (texto já decodificado) ----------
 function readTap(text,name){
  const lines=String(text).split(/\r\n|\n|\r/);
  const out={name,number:progNumber(name),header:{program:null,date:null,estimatedSeconds:null,line:null},toolTable:[],paths:[],tools:[],cycles:{},comp:false,g05:false,m00:0,m01:0,subprograms:false,incremental:false,bounds:null,firstApproachZ:null,machineZ:[],divergences:[],lines:lines.length};
  const tools=new Map();const tool=t=>{if(!tools.has(t))tools.set(t,{t,rpm:[],feeds:[],feedsPerRev:[],zMin:null,zLine:null,paths:[]});return tools.get(t)};
  const vars={};let pending=null,active=null,feedMode=94,minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
  lines.forEach((raw,i)=>{
   const line=i+1;
   const pm=/\(\s*O\d+\s*\)/i.exec(raw);if(pm&&!out.header.program)out.header.program=pm[0].replace(/[()\s]/g,'');
   const dm=/DATA\s*:\s*([^)]*)\)/i.exec(raw);if(dm&&!out.header.date)out.header.date=dm[1].trim();
   const tm=/TEMPO ESTIMADO\s*:\s*(\d+)\s*HOURS?\s*(\d+)\s*MIN\w*\s*(\d+)\s*SEC/i.exec(raw);
   if(tm&&out.header.estimatedSeconds===null){out.header.estimatedSeconds=+tm[1]*3600+ +tm[2]*60+ +tm[3];out.header.line=line}
   const tt=/^\(\s*(\d+)\s*\|([^|]*)\|\s*([\d.,]+)\s*\|\s*([\d.,]+)\s*\)/.exec(raw.trim());
   if(tt)out.toolTable.push({t:+tt[1],name:tt[2].trim(),diameter:num(tt[3]),tipRadius:num(tt[4]),line});
   const pc=/\(PERCURSO\s*-\s*([^)]*)\)/i.exec(raw);
   if(pc){const p={name:pc[1].replace(/^_+/,'').trim(),tool:active,line};out.paths.push(p);if(active!==null)tool(active).paths.push(p.name)}
   const code=stripComments(raw).toUpperCase().replace(/\s+/g,'');if(!code)return;
   const vm=/#(\d+)=(-?\d+(?:\.\d*)?)/.exec(code);if(vm)vars[vm[1]]=+vm[2];
   const tw=/T(#\d+|\d+)/.exec(code.replace(/#\d+=[^A-Z]*/,''));if(tw)pending=tw[1][0]==='#'?vars[tw[1].slice(1)]??null:+tw[1];
   if(/M0?6(?!\d)/.test(code)&&pending!==null){active=pending;tool(active)}
   if(/G0?5P(?!0(?!\d))\d/.test(code))out.g05=true;
   if(/G4[12](?!\d)/.test(code))out.comp=true;
   if(/G91(?!\d)/.test(code))out.incremental=true;
   if(/M0?0(?!\d)/.test(code)){out.m00++;if(!out.m00Line)out.m00Line=line}
   if(/M0?1(?!\d)/.test(code)){out.m01++;if(!out.m01Line)out.m01Line=line}
   if(/M98|M99|G65/.test(code))out.subprograms=true;
   if(/G95(?!\d)/.test(code))feedMode=95;if(/G94(?!\d)/.test(code))feedMode=94;
   for(const c of code.match(/G(7[3-6]|8[1-9])(?!\d)/g)||[])out.cycles[c]=(out.cycles[c]||0)+1;
   if(active===null)return;const T=tool(active);
   const s=/S(\d+(?:\.\d*)?)/.exec(code);if(s&&!T.rpm.includes(+s[1]))T.rpm.push(+s[1]);
   const f=/F(\d*\.?\d+)/.exec(code);if(f){const list=feedMode===95?T.feedsPerRev:T.feeds;if(!list.includes(+f[1]))list.push(+f[1])}
   if(/G53/.test(code)){const z=/Z(-?\d+\.?\d*|-?\.\d+)/.exec(code);if(z&&!out.machineZ.includes(+z[1]))out.machineZ.push(+z[1]);return}
   if(out.incremental)return;
   const z=/Z(-?\d+\.?\d*|-?\.\d+)/.exec(code);if(z){const v=+z[1];if(T.zMin===null||v<T.zMin){T.zMin=v;T.zLine=line}if(out.firstApproachZ===null&&/G43/.test(code))out.firstApproachZ={z:v,line}}
   const x=/X(-?\d+\.?\d*|-?\.\d+)/.exec(code),y=/Y(-?\d+\.?\d*|-?\.\d+)/.exec(code);
   if(x){minX=Math.min(minX,+x[1]);maxX=Math.max(maxX,+x[1])}if(y){minY=Math.min(minY,+y[1]);maxY=Math.max(maxY,+y[1])}
  });
  if(Number.isFinite(minX)&&Number.isFinite(minY))out.bounds={minX,maxX,minY,maxY};
  for(const t of tools.values()){const h=out.toolTable.find(x=>x.t===t.t);out.tools.push(Object.assign({name:h?h.name:null,diameter:h?h.diameter:null,tipRadius:h?h.tipRadius:null,headerLine:h?h.line:null},t))}
  out.divergences=divergences(out);out.type=classify(out);out.family=out.tools.length?family(out.tools[0].name):null;
  return out;
 }
 // Nome de percurso ou de ferramenta com medida que não bate com a ferramenta do cabeçalho.
 function divergences(p){
  const res=[];const tol=0.05;
  for(const path of p.paths){const m=/(\d+(?:[.,]\d+)?)\s*MM/i.exec(path.name);if(!m||path.tool===null)continue;const t=p.toolTable.find(x=>x.t===path.tool);const d=num(m[1]);
   if(t&&Number.isFinite(t.diameter)&&Math.abs(d-t.diameter)>tol)res.push({kind:'percurso-ferramenta',line:path.line,path:path.name,tool:t.t,toolName:t.name,toolDiameter:t.diameter,pathDiameter:d,
    message:'Percurso "'+path.name+'" indica Ø'+fmt(d)+' e usa T'+t.t+' Ø'+fmt(t.diameter)+' ('+t.name+'). Confirmar com a engenharia; o programa não foi alterado.'})}
  for(const t of p.toolTable){const m=/D(\d+(?:[.,]\d+)?)\s*MM/i.exec(t.name);if(m&&Number.isFinite(t.diameter)&&Math.abs(num(m[1])-t.diameter)>tol)res.push({kind:'nome-diametro',line:t.line,tool:t.t,toolName:t.name,toolDiameter:t.diameter,pathDiameter:num(m[1]),message:'Ferramenta T'+t.t+' "'+t.name+'" com diâmetro '+fmt(t.diameter)+' no cabeçalho. Confirmar com a engenharia.'})}
  return res;
 }
 const fmt=v=>Number.isFinite(v)?String(Math.round(v*1000)/1000).replace('.',','):'—';

 // ---------- tipo de operação (pelos nomes de percurso, ferramenta e ciclos) ----------
 const RULES=[[/FACEAMENTO|FACEAR/,'Faceamento'],[/REFERENCIA|MARCACAO/,'Referência'],[/ORELHA/,'Orelha'],[/DESBASTE|\bDESB\b/,'Desbaste'],[/ALIVIO/,'Alívio'],
  [/EXTERNO/,'Externo'],[/ACABAMENTO/,'Acabamento'],[/CANTO|RAIO/,'Cantos e raios'],[/ESPACADOR/,'Espaçador'],[/REBAIXO/,'Rebaixo'],[/GRAVACAO/,'Gravação'],
  [/CENTRO/,'Furo de centro'],[/ESCARIA/,'Escareado'],[/ROSCA/,'Rosca'],[/FURO|FURACAO/,'Furação'],[/CHANFRO/,'Chanfro']];
 const norm=s=>String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^\x20-\x7e]/g,'').toUpperCase();
 function typeOf(name){const n=norm(name);for(const [re,t] of RULES)if(re.test(n))return t;return null}
 const FAMILIES=[[/GIRASSOL/,'Girassol'],[/ALTO AVANCO/,'Alto avanço'],[/ABACAXI/,'Abacaxi'],[/TURBO/,'Turbo'],[/BROCA DE CENTRO/,'Broca de centro'],[/BROCA/,'Broca'],[/MACHO/,'Macho'],[/ESCARIADOR/,'Escareador'],[/CHANFR/,'Chanfrador'],[/TOPO/,'Topo']];
 function family(name){const n=norm(name);for(const [re,f] of FAMILIES)if(re.test(n))return f;return null}
 function classify(p){
  const types=[...new Set((p.paths||[]).map(x=>typeOf(x.name)).filter(Boolean))];
  if(!types.length){const f=p.tools&&p.tools[0]&&family(p.tools[0].name);const t=f==='Macho'?'Rosca':f==='Broca de centro'?'Furo de centro':f==='Broca'?'Furação':f==='Girassol'?'Faceamento':null;if(t)types.push(t)}
  return {primary:types[0]||'Outro',all:types.length?types:['Outro']};
 }

 // ---------- biblioteca de setups a partir do processo de referência ----------
 // config = data/process.json; data = data/derived/project_data.json (programas e ferramentas extraídos).
 function referenceLibrary(config,data){
  if(!config||!data)return [];
  const progs=new Map(data.programs.map(p=>[p.file,p]));const tools=new Map(data.tools.map(t=>[t.id,t]));
  const order=config.part&&config.part.order_display||'Referência';
  return config.steps.filter(s=>!s.archived&&s.program&&progs.has(s.program)).map(s=>{
   const p=progs.get(s.program);const ts=p.tools.map(id=>{const t=tools.get(id)||{};return {t:id,name:t.name||null,diameter:t.diameter??null,tipRadius:t.radius??null}});
   const paths=(p.operations||[]).map(name=>({name}));const cls=classify({paths,tools:ts});
   const z0=s.references&&s.references.z0&&s.references.z0.value;
   return {id:'ref-'+s.phase,source:order,machineId:config.machine_id||null,phase:s.phase,program:s.program,title:s.name,type:cls.primary,types:cls.all,
    tools:ts,family:ts.length?family(ts[0].name):null,comp:paths.some(x=>/_G4[12]/.test(x.name)),drill:ts.some(t=>/Broca|Macho/.test(family(t.name)||'')),
    fixation:s.setup||null,zero:{z:z0||null},instructions:(s.instructions||[]).slice(),inserts:config.tool_inserts||{}};
  });
 }
 // Pontuação: tipo 40 · ferramenta 35 (família 15, Ø 15, mesmo T 5) · percurso 15 · máquina 10.
 function scoreSetup(p,ref,machineId){
  const reasons=[];let score=0;
  if(p.type.primary===ref.type){score+=40;reasons.push('Mesmo tipo de operação: '+ref.type)}else if(ref.types.includes(p.type.primary)){score+=25;reasons.push('Tipo compatível: '+p.type.primary)}
  const main=p.tools[0];let best=0,why='';
  for(const t of ref.tools){let s=0;const w=[];if(main&&family(main.name)&&family(main.name)===family(t.name)){s+=15;w.push('família '+family(t.name))}
   if(main&&Number.isFinite(main.diameter)&&Number.isFinite(t.diameter)&&Math.abs(main.diameter-t.diameter)<0.05){s+=15;w.push('Ø'+fmt(t.diameter))}
   if(main&&main.t===t.t){s+=5;w.push('T'+t.t)}if(s>best){best=s;why=w.join(', ')}}
  score+=best;if(best)reasons.push('Ferramenta: '+why);
  const drill=Object.keys(p.cycles).length>0;
  if(p.comp===ref.comp){score+=10;reasons.push(p.comp?'Os dois com compensação de raio (G41)':'Os dois sem compensação de raio')}
  if(drill===ref.drill){score+=5;if(drill)reasons.push('Os dois com ciclo de furação/rosca')}
  if(machineId&&ref.machineId===machineId){score+=10;reasons.push('Mesma máquina')}else reasons.push('Máquina diferente da referência: conferir');
  return {score,reasons};
 }
 function matchSetup(p,library,machineId){
  let best=null;for(const ref of library){const s=scoreSetup(p,ref,machineId);if(!best||s.score>best.score)best=Object.assign({ref},s)}
  if(!best||best.score<45)return {level:'nenhum',score:best?best.score:0,ref:null,reasons:best?best.reasons:[]};
  return {level:best.score>=70?'compativel':'parcial',score:best.score,ref:best.ref,reasons:best.reasons};
 }
 const CHECKS=[['fixacao','Fixação'],['origem','Origem (zero peça)'],['profundidade','Profundidade'],['compensacao','Compensação'],['seguranca','Posições de segurança']];
 // Cópia do setup para o processo novo: sugestões a conferir, nunca valores dados como válidos.
 function setupFor(p,match){
  const ref=match.ref;const toolIds=new Set(p.tools.map(t=>t.t));
  const keep=ref?ref.instructions.filter(s=>!/\{|O\d{3,}\.TAP|proposta|in-process|M0?[01]\b|parada/i.test(s)&&!(s.match(/\bT(\d+)\b/g)||[]).some(x=>!toolIds.has(+x.slice(1)))):[];
  const toolLine=p.tools.map(t=>'T'+t.t+(t.name?' ('+t.name+')':'')).join(', ');
  const paths=[...new Set(p.paths.map(x=>x.name))].slice(0,4).join(', ');
  const centered=p.bounds&&Math.abs(p.bounds.maxX+p.bounds.minX)<=Math.max(2,0.01*(p.bounds.maxX-p.bounds.minX))&&Math.abs(p.bounds.maxY+p.bounds.minY)<=Math.max(2,0.01*(p.bounds.maxY-p.bounds.minY));
  const zMin=p.tools.filter(t=>t.zMin!==null).map(t=>'Z mín '+fmt(t.zMin)+' (T'+t.t+', linha '+t.zLine+')');
  return {refId:ref?ref.id:null,refTitle:ref?ref.source+' · '+ref.program+' · '+ref.title:null,level:match.level,score:match.score,reasons:match.reasons,
   fixation:ref&&ref.fixation?ref.fixation:'',
   zero:(centered?'X/Y no centro (percurso centrado no zero)':'X/Y a definir (percurso não centrado no zero)')+' · Z '+(ref&&ref.zero.z?ref.zero.z:'no topo da peça'),
   instructions:[...keep,'Usar '+toolLine+' e executar '+p.name+(paths?' · '+paths:''),...(p.m00?['O programa tem '+p.m00+' parada(s) M00 (linha '+p.m00Line+')']:[]),...(p.m01?['O programa tem parada opcional M01 (linha '+p.m01Line+')']:[])],
   facts:{profundidade:zMin.join(' · ')||'sem Z no texto',compensacao:p.comp?'G41/G42 no programa: conferir os corretores D':'sem compensação de raio',
    seguranca:[p.firstApproachZ?'aproximação G43 Z'+fmt(p.firstApproachZ.z)+' (linha '+p.firstApproachZ.line+')':null,p.machineZ.length?'G53 Z'+p.machineZ.map(fmt).join('/'):null].filter(Boolean).join(' · ')||'—'},
   checks:Object.fromEntries(CHECKS.map(([k])=>[k,null]))};
 }
 // Programas que faltam entre o menor e o maior número recebido (só para avisar; não cria etapa).
 function missingPrograms(programs){const n=[...new Set(programs.map(p=>p.number).filter(Number.isFinite))].sort((a,b)=>a-b);const out=[];for(let i=1;i<n.length;i++)for(let k=n[i-1]+1;k<n[i];k++)out.push(k);return out}
 const progLabel=k=>'O'+String(k).padStart(k<10?3:4,'0');
 function totalSeconds(programs){return programs.reduce((s,p)=>s+(p.info&&Number.isFinite(p.info.header.estimatedSeconds)?p.info.header.estimatedSeconds:0),0)}
 function duration(sec){if(!Number.isFinite(sec))return 'A definir';const h=Math.floor(sec/3600),m=Math.floor(sec%3600/60),s=sec%60;return (h?h+'h':'')+String(m).padStart(h?2:1,'0')+'min'+String(s).padStart(2,'0')+'s'}

 // ---------- pendências para liberar a execução real ----------
 function pending(proc,ctx={}){
  const out=[];const add=(area,text,program)=>out.push({area,text,program:program||null});
  if(!proc.drawing)add('Desenho','Anexar o desenho da peça');
  if(!proc.machineId)add('Máquina','Selecionar a máquina');
  if(!proc.programs.length)add('Programas','Importar os programas');
  for(const k of missingPrograms(proc.programs.map(p=>p.info)))add('Programas',progLabel(k)+' não recebido: sequência incompleta',progLabel(k));
  for(const p of proc.programs){
   const miss=CHECKS.filter(([k])=>!(p.setup&&p.setup.checks&&p.setup.checks[k])).map(([,l])=>l.toLowerCase());
   if(p.setup&&p.setup.level==='nenhum'&&!p.setup.fixation)add('Setup',p.name+': sem setup compatível, configurar',p.name);
   if(miss.length)add('Setup',p.name+': conferir '+miss.join(', '),p.name);
   for(const d of p.info.divergences||[])if(!(p.resolved&&p.resolved[d.line]))add('Engenharia',p.name+': '+d.message,p.name);
  }
  for(const i of proc.inspections||[])if(!i.confirmed)add('Inspeção',i.program+': '+i.label+' pendente de confirmação da engenharia',i.program);
  if(ctx.stopsNeedValidation)add('Parada programada',ctx.stopsNeedValidation);
  return out;
 }
 function canRelease(proc,ctx){return pending(proc,ctx).length===0}
 return {readTap,classify,typeOf,family,referenceLibrary,scoreSetup,matchSetup,setupFor,missingPrograms,progLabel,totalSeconds,duration,pending,canRelease,progNumber,CHECKS,num,norm};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=ProcessDomain;
