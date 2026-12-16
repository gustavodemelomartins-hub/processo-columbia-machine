// Variante SINTÉTICA do O005.TAP da OS 10-713 (já público em data/cnc/originals) com G05 de alta velocidade, para o teste
// real de 16/12/2026 (O005 de 34 cavidades na Portal 1, Mitsubishi M80A: retomada da cavidade 11 bloqueada por divergência
// de G05). Não é programa real: o arquivo do Gustavo não entra no repositório.
// where: 'g54' liga G05P10000 logo depois do G54 de cada percurso (antes do G43 no 1º);
//        'g43' liga depois do G43 de aproximação no 1º percurso e depois do G54 nos outros.
// cancel: desliga (G05P0) antes do M9 do fim de cada percurso (o original nunca vai ao G53 com o modo ligado).
const fs=require('node:fs'),path=require('node:path');
function o005G05({where='g43',cancel=true,param='10000'}={}){
 const o=fs.readFileSync(path.join(__dirname,'../../../data/cnc/originals/O005.TAP'),'latin1').split(/\r?\n/);
 const out=[];
 for(let i=0;i<o.length;i++){const l=o[i];
  if(cancel&&/^N\d+M9$/.test(l))out.push('G05P0');
  out.push(i===1?'N1(O005 SINTETICO G05 - NAO USINAR)':l);
  if(where==='g54'&&/^N\d+G54$/.test(l))out.push('G05P'+param);
  if(where==='g43'&&/G43/.test(l))out.push('G05P'+param);
  if(where==='g43'&&/^N\d+G54$/.test(l)&&i>20)out.push('G05P'+param);
 }
 return out.join('\r\n');
}
module.exports={o005G05};
