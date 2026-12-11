/* O007: demonstraÃƒÂ§ÃƒÂ£o in-process do ÃƒÂºltimo repasse. Nunca libera TAP de produÃƒÂ§ÃƒÂ£o. */
(function(root){
'use strict';
const node=typeof module!=='undefined'&&module.exports;
const C=node?require('./fanuc_interpreter.js'):root.CNCInterpreter;
const R=node?require('./cavity_resume.js'):root.CNCResume;
const F=node?require('./physical_cavities.js'):root.CNCPhysical;
const P=node?require('./plan_domain.js'):root.CNCPlan;
const SHA='f0ba11efbd524138fedf6317564790d91c2a649b3ab6d8ae8bddcd686f2ed673';
const MARK='(DEMONSTRACAO - NAO USAR NA MAQUINA)';
const CUT=k=>k===1||k===2||k===4;
function signature(s){let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)>>>0}return h.toString(16)}
function generate(text,contours,physIds,opt={}){
 const fail=msg=>({ok:false,candidate:false,exportable:false,demo:true,issues:[{msg}],hard:[msg],blocked:[msg],warnings:[],notes:[],transitions:[],ids:[],physIds:[],text:''});
 const source=String(text).replace(/\r\n?/g,'\n').trimEnd(),lines=source.split('\n');
 // SHA do cadastro mais assinatura integral normalizada: nem nome nem comentÃƒÂ¡rio reconhecem outra fonte.
 if(opt.sha!==SHA||signature(source)!=='84b42b38'||lines.length!==5318)return fail('DemonstraÃƒÂ§ÃƒÂ£o disponÃƒÂ­vel somente para o O007 original reconhecido.');
 if(!Array.isArray(contours)||contours.length!==12||contours.some(poly=>!Array.isArray(poly)||poly.length<3||poly.some(q=>!Array.isArray(q)||q.length<2||!Number.isFinite(q[0])||!Number.isFinite(q[1]))))return fail('Os doze contornos do Processo sÃƒÂ£o necessÃƒÂ¡rios.');
 const orig=C.interpret(source),det=R.detect(orig),physical=F.group(orig,det.cavities,contours,6);
 if(orig.firstUncertainLine!==null||physical.stats.ambiguous||physical.cavities.length!==12||physical.stats.regionsMapped!==224)return fail('A geometria ou os trechos do O007 nÃƒÂ£o correspondem ÃƒÂ  demonstraÃƒÂ§ÃƒÂ£o conferida.');
 const ids=[...new Set(physIds||[])];
 if(!ids.length||ids.some(id=>!Number.isInteger(id)||id<1||id>12))return fail('Selecione ao menos uma das doze cavidades fÃƒÂ­sicas.');
 ids.sort((a,b)=>a-b);
 // O ÃƒÂºltimo comentÃƒÂ¡rio de estratÃƒÂ©gia ÃƒÂ© N3583. Faixas abaixo sÃƒÂ£o do original imutÃƒÂ¡vel (ÃƒÂ­ndices zero).
 if(!lines[3589].includes('__RAIO 0,0 L1_G41')||!lines[151].includes('#1=6'))return fail('EstratÃƒÂ©gia final ou setup T6 inesperado.');
 const selectedContours=new Set(ids.map(id=>physical.cavities.find(c=>c.id===id).contourId));
 const setup=[...Array.from({length:12},(_,i)=>i),...Array.from({length:9},(_,i)=>151+i).filter(i=>i!==157),3588,161,162];
 const m=orig.modalAt[3593],feed=m&&m[orig.modalKeys.indexOf('F')];
 if(!Number.isFinite(feed)||feed<=0)return fail('AvanÃƒÂ§o modal do ÃƒÂºltimo repasse desconhecido.');
 // SÃƒÂ³ o avanÃƒÂ§o ÃƒÂ© restabelecido: herdado do original. Nenhuma coordenada ÃƒÂ© criada aqui.
 const baseLines=[...setup.map(i=>lines[i]),'F'+feed,...lines.slice(3589)];
 const base=C.interpret(baseLines.join('\n')),baseDet=R.detect(base);
 const expected=[];for(let i=1;i<orig.points.x.length;i++)if(orig.points.block[i]>=3593&&orig.points.block[i]<=5311&&CUT(orig.points.kind[i]))expected.push(i);
 const actual=[];for(let i=1;i<base.points.x.length;i++)if(CUT(base.points.kind[i]))actual.push(i);
 const same=(a,b)=>a===b||Number.isNaN(a)&&Number.isNaN(b)||Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-9;
 if(base.firstUncertainLine!==null||baseDet.cavities.length!==75||baseDet.cavities.some(c=>c.cycle||c.tool!==6)||expected.length!==actual.length)return fail('O ÃƒÂºltimo repasse nÃƒÂ£o preservou os cortes T6 do original.');
 for(let n=0;n<actual.length;n++){
  const a=expected[n],b=actual[n];
  if(['x','y','z','kind','tool','feed','rpm','comp'].some(k=>!same(orig.points[k][a],base.points[k][b]))||['x','y','z'].some(k=>!same(orig.points[k][a-1],base.points[k][b-1])))return fail('Um corte do ÃƒÂºltimo repasse diverge do original.');
  if(orig.modalAt[orig.points.block[a]].some((v,k)=>!same(v,base.modalAt[base.points.block[b]][k])))return fail('O estado modal do ÃƒÂºltimo repasse diverge do original.');
 }
 const grouped=F.group(base,baseDet.cavities,contours,6);
 if(grouped.cavities.length!==12||grouped.stats.ambiguous)return fail('O ÃƒÂºltimo repasse nÃƒÂ£o corresponde aos doze contornos.');
 const regions=grouped.cavities.filter(c=>selectedContours.has(c.contourId)).flatMap(c=>c.regions);
 const g=R.generate(base,baseDet,regions,{name:'O007.TAP',sha:SHA});
 if(!g.candidate||!g.exportable||!g.verify||!g.verify.ok||g.issues.length||g.hard.length)return fail('NÃƒÂ£o foi possÃƒÂ­vel conferir a seleÃƒÂ§ÃƒÂ£o do repasse: '+[...(g.issues||[]),...(g.hard||[]).map(msg=>({msg}))].map(x=>x.msg).join(' '));
 let generated=g.text.replace(/^(%[^\r\n]*)(\r?\n)/,'$1$2'+lines[3589]+'$2');
 if(opt.stopAfterLast){
  const parsed=C.interpret(generated),cavities=R.detect(parsed).cavities;
  generated=P.insertStops(parsed.lines,cavities,[{after:cavities.length,action:'piloto'}],{allowLast:true,header:'DEMONSTRACAO - NAO USAR NA MAQUINA',label:()=> 'INSPECAO IN-PROCESS - REPASSE RAIO 0,0'}).text;
 }else generated=generated.replace(/^(%[^\r\n]*)(\r?\n)/,'$1$2'+MARK+'$2');
 return Object.assign({},g,{text:generated,exportable:false,demo:true,physIds:ids,strategy:{name:'RAIO 0,0 L1_G41',tool:6,sourceLines:[3590,5313],regions:regions.length,scope:'ÃƒÅ¡ltimo repasse somente; nÃƒÂ£o inclui ciclos T5/T6 nem passes 0,2/0,1.'},notes:[...(g.notes||[]),'DemonstraÃƒÂ§ÃƒÂ£o in-process: nÃƒÂ£o usar na mÃƒÂ¡quina. Sem posiÃƒÂ§ÃƒÂ£o de manutenÃƒÂ§ÃƒÂ£o validada.'],baseVerified:true});
}
const api={generate};if(node)module.exports=api;else root.CNCInprocess=api;
})(typeof self!=='undefined'?self:globalThis);
