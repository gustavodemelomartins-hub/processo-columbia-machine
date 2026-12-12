// Programas SINTÉTICOS para a tela de Processos (não são programas reais; podem ficar no repositório público).
// Imitam só a forma do cabeçalho do CAM (data, tempo estimado, tabela de ferramentas, PERCURSO) para testar a leitura,
// a biblioteca de setups e as divergências. Nenhuma cota, coordenada ou tempo de peça real.
const {sinteticoRetomada}=require('../simulador/sintetico_retomada.cjs');
const head=(o,time,tools)=>['%','N1('+o+')','N2(DATA           : 01.01.2026 AS 00:00:00)','N3(TEMPO ESTIMADO : '+time+')','(TOOL NUMBER|TOOL NAME|TOOL DIAMETER|TOOL TIP RADIUS)',...tools.map(t=>'(  '+t.join('|')+')')];
// Desbaste: retomada sintética (12 cavidades, T3 Ø32 R3, G05) com cabeçalho de tempo.
function desbaste(){return sinteticoRetomada({g05:true}).replace('(PERCURSO - CAVIDADES)','(PERCURSO - DESBASTE)').replace('N2(PROGRAMA DE TESTE - NAO USINAR)','N2(PROGRAMA DE TESTE - NAO USINAR)\r\nN3(TEMPO ESTIMADO : 0 HOURS 41 MIN 0 SEC)')}
// Furação com nome de percurso que não bate com a ferramenta (Ø20 no nome, broca Ø16) e rosca com M01 e G95.
function furacao(o){return [...head(o,'0 HOURS 3 MIN 30 SEC',[[7,'7-BROCA D16MM','16.','0'],[9,'9-MACHO M10X1.5','10.','0']]),
 'N4G53G0Z0H0','N5G17G21G40G80G90','N6#1=7(NUMERO FERRAMENTA)','N7T#1','N8M6','N9S500M3','N10(PERCURSO - FUROS 20MM)','N11G54','N12G0X-100.Y-50.','N13G43G0Z50.H#1D#1','N14G83G98X-100.Y-50.Z-30.Q2.R2.F80','N15X100.','N16Y50.','N17G80',
 'N18#1=9(NUMERO FERRAMENTA)','N19T#1','N20M6','N21S200M3','N22(PERCURSO - ROSCA M10)','N23G43G0Z50.H#1D#1','N24M01','N25G95','N26G84G98X-100.Y-50.Z-20.R4.F1.5','N27X100.','N28G80','N29G94','N30M9','N31M05','N32G53G0Z0H0','N33M30','%'].join('\r\n')}
module.exports={desbaste,furacao};
