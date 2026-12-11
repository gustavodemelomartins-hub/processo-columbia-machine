/* Simulador CNC · Planejamento de paradas (insertos, inspeção, cavidade piloto). Puro: sem DOM.
 * Regras:
 *  - Uma parada fica sempre DEPOIS de uma cavidade inteira (fim da cavidade = subida do programa).
 *  - O programa de demonstração só acrescenta um comentário e M0 depois da linha de fim da cavidade:
 *    nenhum movimento, coordenada ou posição de manutenção é criado. Não é programa de produção.
 *  - Tempos = comprimento de corte ÷ F programado (estimativa); rápidos, trocas e paradas não entram.
 */
(function(root){
'use strict';
const ACTIONS={virar:'Virar insertos',trocar:'Trocar insertos',inspecao:'Inspeção',calibracao:'Calibração',piloto:'Cavidade piloto: medir'};
const int=v=>{const n=Math.round(Number(v));return Number.isFinite(n)?n:null};

// Paradas a cada `every` cavidades (nunca depois da última: lá o programa termina).
function everyN(total,every,action='virar'){
  const n=int(total),k=int(every);if(!n||!k||k<1)return [];
  const out=[];for(let a=k;a<n;a+=k)out.push({after:a,action});return out;
}
// Ordena, tira repetidas e as que caem depois da última cavidade.
function normalize(stops,total){
  const map=new Map();
  for(const s of stops||[]){const a=int(s&&s.after);if(a===null||a<1||a>=total)continue;map.set(a,{after:a,action:ACTIONS[s.action]?s.action:'virar',reason:s.reason||''})}
  return [...map.values()].sort((a,b)=>a.after-b.after);
}
function toggle(stops,total,after,action='virar'){
  const has=(stops||[]).some(s=>s.after===after);
  return normalize(has?stops.filter(s=>s.after!==after):[...(stops||[]),{after,action}],total);
}
// Desgaste antes do previsto: mantém as paradas até `at`, para depois de `at` e refaz o resto a cada `every`.
function replanFrom(stops,total,at,every,action='virar'){
  const a=int(at);if(!a||a<1)return normalize(stops,total);
  const keep=(stops||[]).filter(s=>s.after<a);const rest=[{after:a,action}];
  const k=int(every);if(k&&k>0)for(let b=a+k;b<total;b+=k)rest.push({after:b,action});
  return normalize([...keep,...rest],total);
}
// Etapas do programa: blocos de cavidades e a parada (ou o fim) depois de cada bloco.
function segments(total,stops,cavTimes){
  const list=normalize(stops,total);const out=[];let from=1,acc=0;
  const t=i=>cavTimes&&Number.isFinite(cavTimes[i-1])?cavTimes[i-1]:0;
  for(const s of [...list,{after:total,action:null}]){
    let seg=0;for(let i=from;i<=s.after;i++)seg+=t(i);acc+=seg;
    out.push({from,to:s.after,count:s.after-from+1,stop:s.action?s:null,cutMin:seg,untilMin:acc});from=s.after+1;
  }
  return out;
}
// Consumo planejado de insertos (estimativa do plano; o real é o registrado pelo operador).
function insertPlan(stops,total,inserts){
  const list=normalize(stops,total);const n=int(inserts);
  const flips=list.filter(s=>s.action==='virar').length,swaps=list.filter(s=>s.action==='trocar').length;
  const lens=segments(total,list).map(s=>s.count);
  return {flips,swaps,insertsReplaced:n?swaps*n:null,maxCavitiesPerSet:lens.length?Math.max(...lens):0,minCavitiesPerSet:lens.length?Math.min(...lens):0,setsUsed:lens.length};
}
const ascii=s=>String(s).normalize('NFD').replace(/[̀-ͯ]/g,'').toUpperCase().replace(/[()]/g,'').replace(/[^A-Z0-9 .,:/-]/g,'').trim();
// Texto da demonstração: comentário + M0 logo depois da linha de fim da cavidade (a subida do programa).
function insertStops(lines,cavities,stops,opt={}){
  const total=cavities.length;const list=normalize(stops,opt.allowLast?total+1:total);const sep=opt.sep||'\r\n';
  const at=new Map();list.forEach((s,k)=>{const c=cavities[s.after-1];if(c)at.set(c.lines.end,{s,k})});
  const out=[];const inserted=[];
  lines.forEach((line,l)=>{out.push(line);const h=at.get(l);if(!h)return;
    const label=opt.label?opt.label(h.s,h.k):'PARADA '+(h.k+1)+' - '+(ACTIONS[h.s.action]||'PARADA')+(opt.tool?' T'+opt.tool:'');
    out.push('('+ascii(label)+' - DEMONSTRACAO)');out.push('M0');inserted.push({after:h.s.after,line:out.length,action:h.s.action})});
  const head=opt.header?['('+ascii(opt.header)+')']:[];
  // O cabeçalho vai depois da 1ª linha quando ela é o marcador de início de fita (%).
  const text=(out.length&&/^\s*%/.test(out[0])?[out[0],...head,...out.slice(1)]:[...head,...out]).join(sep);
  return {text,inserted,stops:list};
}
// Paradas M0/M1 de um programa: linha (0-based), código e motivo (comentário na própria linha ou na anterior).
function findStops(lines,opt={}){
  const out=[];
  const strip=s=>{let r='',d=0;for(const c of s){if(c==='('){d++;continue}if(c===')'&&d>0){d--;continue}if(!d)r+=c}return r.toUpperCase().replace(/\s+/g,'')};
  const comment=s=>{const m=/\(([^)]*)\)/.exec(s);return m?m[1].trim():''};
  lines.forEach((line,l)=>{
    if(opt.blockSkip&&/^\s*\//.test(line))return;
    const code=strip(line).replace(/^\//,'');const m=/M0*([01])(?![0-9.])/.exec(code.replace(/^N\d+/,''));
    if(!m)return;
    let reason=comment(line);if(!reason&&l>0&&/^\s*\(/.test(lines[l-1]))reason=comment(lines[l-1]);
    out.push({line:l,code:m[1]==='0'?'M0':'M1',reason});
  });
  return out;
}
const api={ACTIONS,everyN,normalize,toggle,replanFrom,segments,insertPlan,insertStops,findStops};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.CNCPlan=api;
})(typeof self!=='undefined'?self:globalThis);
