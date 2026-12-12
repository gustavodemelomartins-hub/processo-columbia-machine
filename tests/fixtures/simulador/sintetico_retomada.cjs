// Programa SINTÉTICO para a retomada por cavidade (não é programa real; pode ficar no repositório público).
// Imita a forma informada para o O003 de 07/12/2026: T3 Ø32 R3, S2000 F4800, G54, 12 cavidades em grade 2 × 6
// (centros X ±55/±165/±275, Y ±105), envelope de cada cavidade 97,30 × 197,30 e Z mín −79,973.
// A contagem de blocos foi escolhida para a cavidade 6 começar em N11335 e a 8 em N16003, como no caso real relatado.
// Percurso: anel retangular descendo em rampa (centro da ferramenta 65,3 × 165,3).
// opt.footer: 'padrao' (M9, M05, G53 Z, M30), 'xyDepois' (G0 X0 Y0 depois do G53 Z), 'xyAntes' (G0 X0 Y0 ainda em Z10,
// antes do G53 Z) ou 'lateral' (G0 X0 Y0 Z50 descendo em diagonal depois do G53 Z: saída sem retração verificável).
// opt.g05: liga G05 P20000 depois do G54 e desliga (G05 P0) no fim, como o O003 informado em 11/12/2026.
// opt.s / opt.f: rotação e avanço (padrão S2000 F4800).
function sinteticoRetomada(opt={}){
 const centers=[];for(const x of [-275,-165,-55,55,165,275]){const ys=centers.length%4===0?[-105,105]:[105,-105];for(const y of ys)centers.push([x,y])}
 const cuts=[2264,2260,2260,2260,2260,2331,2331,2199,2199,2199,2198,2198];
 const out=['%','N1(O003 SINTETICO)','N2(PROGRAMA DE TESTE - NAO USINAR)','(TOOL NUMBER|TOOL NAME|TOOL DIAMETER|TOOL TIP RADIUS)','(3|3-ALTO AVANCO D32MM|32.|3)'];
 let n=3;const b=s=>out.push('N'+(n++)+s);
 b('G53G0Z0H0');b('G17G21G40G80G90');b('#1=3(NUMERO FERRAMENTA)');b('T#1');b('M6');b('G53G0Z0H0');b('S'+(opt.s||2000)+'M3');b('(PERCURSO - CAVIDADES)');b('G54');if(opt.g05)b('G05P20000');n=14;
 const f=v=>(Math.round(v*1000)/1000).toString();
 const hw=65.3/2,hh=165.3/2,per=2*(65.3+165.3),loops=8;
 centers.forEach(([cx,cy],k)=>{
  const sx=cx-hw,sy=cy-hh;b('G0X'+f(sx)+'Y'+f(sy));
  if(k===0){b('G43G0Z10.H#1D#1');b('M8')}
  b('G0Z1.1');
  const c=cuts[k];
  for(let i=1;i<=c;i++){
   const t=i/c,s=(t*loops%1)*per;let x,y;
   if(s<65.3){x=sx+s;y=sy}else if(s<65.3+165.3){x=sx+65.3;y=sy+s-65.3}else if(s<2*65.3+165.3){x=sx+65.3-(s-65.3-165.3);y=sy+165.3}else{x=sx;y=sy+165.3-(s-2*65.3-165.3)}
   const z=1.1-(1.1+79.973)*t;b('G1X'+f(x)+'Y'+f(y)+'Z'+f(z)+(k===0&&i===1?'F'+(opt.f||4800):''));
  }
  b('G0Z10.');
 });
 const footer=opt.footer||'padrao';
 if(footer==='xyAntes')b('G0X0.Y0.');
 if(opt.g05)b('G05P0');
 b('M9');b('M05');b('G53G0Z0H0');
 if(footer==='xyDepois')b('G0X0.Y0.');if(footer==='lateral')b('G0X0.Y0.Z50.');
 b('M30');out.push('%');
 return out.join('\r\n');
}
module.exports={sinteticoRetomada};
