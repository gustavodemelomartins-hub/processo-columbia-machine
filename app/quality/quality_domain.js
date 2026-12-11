/* Qualidade (demonstração ISO 9001): inspeção dimensional por etapa e calibração da cavidade piloto.
 * Puro: sem DOM. Os planos vêm de data/process.json (inspection_plans, calibration_plans).
 * Regras:
 *  - Classificação automática só com limites cadastrados; sem limite = "sem limite cadastrado" (avaliação humana).
 *  - Não conforme nunca é aprovado automaticamente: fica encaminhado para avaliação.
 *  - Etapa com plano só fica "Liberada" com os registros obrigatórios e a liberação de um responsável.
 *  - Conclusão da simulação não é conclusão da operação: este módulo só lê registros do operador.
 */
const QualityDomain=(()=>{
 const num=v=>{if(v===null||v===undefined||v==='')return null;const n=typeof v==='number'?v:Number(String(v).trim().replace(',','.'));return Number.isFinite(n)?n:null};
 const EPS=1e-9;
 function limits(item){
  if(!item)return {lower:null,upper:null,nominal:null};
  const nominal=num(item.nominal_mm),tol=num(item.tolerance_plus_minus_mm);
  let lower=num(item.lower_mm),upper=num(item.upper_mm);
  if(nominal!==null&&tol!==null){if(lower===null)lower=Math.round((nominal-tol)*1e6)/1e6;if(upper===null)upper=Math.round((nominal+tol)*1e6)/1e6}
  return {nominal,lower,upper};
 }
 // conforme | nao_conforme | sem_limite | pendente
 function classify(item,value){
  if(item&&item.type==='atributo'){if(value==='ok')return 'conforme';if(value==='nok')return 'nao_conforme';return 'pendente'}
  const v=num(value);if(v===null)return 'pendente';
  const {lower,upper}=limits(item);if(lower===null&&upper===null)return 'sem_limite';
  if(lower!==null&&v<lower-EPS)return 'nao_conforme';if(upper!==null&&v>upper+EPS)return 'nao_conforme';return 'conforme';
 }
 // Resultado de uma rodada de medição.
 function evaluate(plan,values){
  const items=(plan&&plan.items)||[];const res=items.map(it=>({id:it.id,required:it.required!==false,result:classify(it,values?values[it.id]:null)}));
  const req=res.filter(r=>r.required);
  let overall='conforme';
  if(res.some(r=>r.result==='nao_conforme'))overall='nao_conforme';
  else if(req.some(r=>r.result==='pendente'))overall='incompleto';
  else if(res.some(r=>r.result==='sem_limite'))overall='avaliacao';
  return {items:res,overall};
 }
 const lastRound=rec=>rec&&Array.isArray(rec.rounds)&&rec.rounds.length?rec.rounds[rec.rounds.length-1]:null;
 // Estado da etapa: aguardando_usinagem | em_execucao | aguardando_inspecao | nao_conforme | aguardando_liberacao | liberada | concluida (sem plano)
 function stepState(times,plan,rec){
  if(!times||!times.completed)return times&&times.started?'em_execucao':'aguardando_usinagem';
  if(!plan)return 'concluida';
  if(rec&&rec.released&&rec.released.by)return 'liberada';
  const r=lastRound(rec);if(!r)return 'aguardando_inspecao';
  const e=evaluate(plan,r.values);
  if(e.overall==='nao_conforme')return 'nao_conforme';
  if(e.overall==='incompleto')return 'aguardando_inspecao';
  return 'aguardando_liberacao';
 }
 // Pode liberar: última rodada sem não conformidade e sem obrigatório pendente, e responsável informado.
 function canRelease(plan,rec,by){
  const r=lastRound(rec);if(!r)return {ok:false,why:'Registre a inspeção antes de liberar.'};
  const e=evaluate(plan,r.values);
  if(e.overall==='nao_conforme')return {ok:false,why:'Há medida não conforme: a etapa fica encaminhada para avaliação.'};
  if(e.overall==='incompleto')return {ok:false,why:'Falta medida obrigatória.'};
  if(!String(by||'').trim())return {ok:false,why:'Informe o responsável pela liberação.'};
  return {ok:true,why:e.overall==='avaliacao'?'Cota sem limite cadastrado: a liberação registra a avaliação do responsável.':''};
 }
 const STATE_LABEL={aguardando_usinagem:'Aguardando usinagem',em_execucao:'Em execução',aguardando_inspecao:'Aguardando inspeção',aguardando_liberacao:'Aguardando liberação',conforme:'Conforme',nao_conforme:'Não conforme · em avaliação',liberada:'Liberada',concluida:'Concluída'};
 const RESULT_LABEL={conforme:'Conforme',nao_conforme:'Não conforme',sem_limite:'Sem limite cadastrado',pendente:'Pendente'};

 // Calibração da cavidade piloto: 9 passos (pedido do Gustavo, 11/12/2026). Retorna o índice do passo atual (0..9; 9 = concluído).
 const CALIB_STEPS=['Selecionar a cavidade piloto','Usinar somente essa cavidade','Parada M0','Medir as cotas da operação','Registrar a compensação atual','Registrar correção de desgaste (se houver)','Conferir novamente, se necessário','Validar dimensionalmente a cavidade','Liberar as demais cavidades'];
 function calibStep(plan,rec){
  if(!rec||!Number.isInteger(rec.pilot))return 0;
  if(!rec.pilotSimulated)return 1;
  if(!rec.stopReached)return 2;
  const rounds=rec.rounds||[];if(!rounds.length)return 3;
  if(num(rec.compensation)===null&&!rec.compensationUnknown)return 4;
  const e=evaluate(plan,rounds[rounds.length-1].values);
  if(!rec.wearDecided)return 5;
  if(e.overall==='nao_conforme'||e.overall==='incompleto')return 6;
  if(!rec.validated)return 7;
  if(!rec.released)return 8;
  return 9;
 }
 return {num,limits,classify,evaluate,stepState,canRelease,lastRound,STATE_LABEL,RESULT_LABEL,CALIB_STEPS,calibStep};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=QualityDomain;
