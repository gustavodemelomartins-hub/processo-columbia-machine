/* Simulador CNC · expressões Macro B (FANUC): [ ], #n, aritmética, comparações e funções.
 * Puro: sem DOM. Usado pelo interpretador no Worker, na página e no Node.
 */
(function(root){
'use strict';
// Expressões Macro B: [ ], #n, + - * /, MOD AND OR XOR, EQ NE GT LT GE LE, funções.
const FUNCS={SIN:x=>Math.sin(x*Math.PI/180),COS:x=>Math.cos(x*Math.PI/180),TAN:x=>Math.tan(x*Math.PI/180),
  ASIN:x=>Math.asin(x)*180/Math.PI,ACOS:x=>Math.acos(x)*180/Math.PI,ATAN:x=>Math.atan(x)*180/Math.PI,
  SQRT:Math.sqrt,ABS:Math.abs,ROUND:x=>Math.sign(x)*Math.round(Math.abs(x)),FIX:Math.trunc,
  FUP:x=>x<0?Math.floor(x):Math.ceil(x),LN:Math.log,EXP:Math.exp};
class MacroError extends Error{}
function makeParser(src,vars){
  let i=0;
  const ws=()=>{while(i<src.length&&src[i]===' ')i++};
  const peekWord=()=>{ws();const m=/^[A-Z]+/.exec(src.slice(i));return m?m[0]:''};
  function number(){ws();const m=/^[+-]?(\d+\.?\d*|\.\d+)/.exec(src.slice(i));if(!m)throw new MacroError('número esperado');i+=m[0].length;return parseFloat(m[0])}
  function primary(){
    ws();const c=src[i];
    if(c==='['){i++;const v=orExpr();ws();if(src[i]!==']')throw new MacroError('] esperado');i++;return v}
    if(c==='#'){i++;const idx=primary();const v=vars.get(Math.round(idx));return v===undefined?null:v}
    if(c==='-'){i++;const v=primary();return v===null?null:-v}
    if(c==='+'){i++;return primary()}
    const w=peekWord();
    if(w&&FUNCS[w]){i+=w.length;ws();if(src[i]!=='[')throw new MacroError('[ esperado');const v=primary();if(w==='ATAN'&&src[i]==='/'){i++;const b=primary();return Math.atan2(v,b)*180/Math.PI}return v===null?null:FUNCS[w](v)}
    if(w)throw new MacroError('função não interpretada: '+w);
    return number();
  }
  function mul(){let v=primary();for(;;){ws();const w=peekWord();if(src[i]==='*'){i++;const b=primary();v=v===null||b===null?null:v*b}else if(src[i]==='/'){i++;const b=primary();v=v===null||b===null?null:v/b}else if(w==='MOD'){i+=3;const b=primary();v=v===null||b===null?null:v%b}else if(w==='AND'){i+=3;const b=primary();v=(v|0)&(b|0)}else return v}}
  function add(){let v=mul();for(;;){ws();const w=peekWord();if(src[i]==='+'){i++;const b=mul();v=v===null&&b===null?null:(v||0)+(b||0)}else if(src[i]==='-'){i++;const b=mul();v=v===null&&b===null?null:(v||0)-(b||0)}else if(w==='OR'){i+=2;const b=mul();v=(v|0)|(b|0)}else if(w==='XOR'){i+=3;const b=mul();v=(v|0)^(b|0)}else return v}}
  function cmp(){let v=add();ws();const w=peekWord();const ops={EQ:(a,b)=>a===b,NE:(a,b)=>a!==b,GT:(a,b)=>a>b,LT:(a,b)=>a<b,GE:(a,b)=>a>=b,LE:(a,b)=>a<=b};if(ops[w]){i+=2;const b=add();return ops[w](v??0,b??0)?1:0}return v}
  function orExpr(){return cmp()}
  return {expr:orExpr,pos:()=>i,setPos:p=>{i=p},rest:()=>src.slice(i),ws};
}

const api={makeParser,MacroError,FUNCS};
if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.CNCMacro=api;
})(typeof self!=='undefined'?self:globalThis);
