from pathlib import Path
import json, hashlib

def validate(root: Path, config: dict):
 """Check industrial links before generating a distributable HTML."""
 def require(ok,message):
  if not ok:raise ValueError(message)
 require(config['schema']=='columbia-operational-process/1','Schema do processo incompatível')
 data=json.loads((root/'data/derived/project_data.json').read_text(encoding='utf8'))
 tools={t['id'] for t in data['tools']};programs=[p['file'] for p in data['programs']]
 phases=config['runtime']['phases'];steps=config['steps'];ids=[s['phase'] for s in steps]
 require(len(ids)==len(set(ids)),'IDs de etapa repetidos')
 require(ids==list(range(len(phases))),'IDs de etapa devem preservar a sequência histórica')
 for step,phase in zip(steps,phases):
  require(set(phase['tools'])<=tools,'Ferramenta desconhecida na etapa')
  pi=phase['program']
  require(pi is None or isinstance(pi,int) and 0<=pi<len(programs),'Índice de programa inválido')
  require(step['program']==(None if pi is None else programs[pi]),'Programa divergente entre cadastro e navegação')
 for op in config['runtime']['operations']:
  require(len(op['phases'])==len(set(op['phases'])),'Etapa repetida na operação')
  for i in op['phases']:
   require(i in ids and not steps[i].get('archived',False),'Etapa ativa inválida ou arquivada')
   require(steps[i]['group']==op['id']+1,'Operação divergente da etapa')
 profiles=json.loads((root/'data/machines.json').read_text(encoding='utf8'))
 require(config['machine_id'] in {m['id'] for m in profiles['machines']},'Máquina piloto inexistente')
 # Parada programada: posição de troca só no cadastro da própria máquina (nunca no perfil base nem copiada).
 require(all('toolChangeStop' not in b for b in profiles['baseProfiles'].values()),'Posição de troca não pode ficar no perfil base')
 stops=[(m['id'],m.get('toolChangeStop')) for m in profiles['machines'] if m.get('toolChangeStop')]
 # retractZ (zero peça) pode faltar: aí só o faceamento multipasse (saída pelo G53 Z do programa) usa a posição.
 num=lambda v:isinstance(v,(int,float)) and not isinstance(v,bool)
 for mid,st in stops:require(st.get('stopCode')=='M00' and all(num(st.get(k)) for k in ('changeY','changeZ')) and (st.get('retractZ') is None or num(st.get('retractZ'))) and (st.get('changeX') is None or num(st.get('changeX'))) and st.get('confirmedBy'),'Parada programada incompleta: '+mid)
 # Validação física por funcionalidade (15/12/2026): a posição validada fica registrada e o cadastro não pode divergir dela.
 for mid,st in stops:
  pv=st.get('physicalValidation')
  if isinstance(pv,dict) and (pv.get('posicaoSegura') or {}).get('validated'):
   c=pv['posicaoSegura'].get('coordinates') or {}
   require(all(c.get(k)==st.get(k) for k in ('changeX','changeY','changeZ')),'Posição segura validada alterada sem nova validação: '+mid)
  require(pv is None or isinstance(pv,dict),'Validação física deve ser registrada por funcionalidade: '+mid)
 coords=[(st['changeY'],st['changeZ']) for _,st in stops];require(len(coords)==len(set(coords)),'Posição de troca repetida entre máquinas')
 require(config['fixture']['support_count']==len(config['fixture']['schematic_coordinates_mm']),'Número de calços divergente')
 require(config['simulation']['part_mm']['thickness']==config['fixture']['face_method']['pre_heat_target_mm'],'Espessura 3D divergente do processo')
 originals=json.loads((root/'data/originals.sha256.json').read_text(encoding='utf8'))
 for name,expected in originals.items():
  require(hashlib.sha256((root/name).read_bytes()).hexdigest()==expected,'Original alterado: '+name)
 for name in programs:require((root/'data/cnc/originals'/name).exists(),'TAP original ausente: '+name)
 require((root/'assets/drawings/originals'/config['drawing']['file']).exists(),'Desenho ausente')
 # Journey layer: every reference must resolve to existing data; nothing is invented in the UI.
 def path(obj,dotted):
  for k in dotted.split('.'):obj=obj.get(k) if isinstance(obj,dict) else None
  return obj
 require('open_questions' not in config,'Perguntas de descoberta não fazem parte da interface operacional')
 require(isinstance(path(config,config['receiving']['target']['value_from']),(int,float)),'Objetivo sem valor de origem')
 require(path(config,config['receiving']['target']['value_from'])==config['drawing']['thickness_mm']['before_heat_treatment'],'Espessura antes do T.T. divergente do desenho')
 face_a=config['receiving']['stock_rule']['face_a']['default_removal_mm'];require(isinstance(face_a,(int,float)) and face_a>=0,'Remoção inicial da Face A inválida')
 nodes=config['journey']['nodes'];require(len({n['id'] for n in nodes})==len(nodes),'Nó de jornada repetido')
 require([n['id'] for n in nodes]==['receiving','op1','op2','op3','heat','post-heat'],'Sequência macro: recebimento, 1ª, 2ª, 3ª operação, tratamento térmico, retorno pós-TT')
 for n in nodes:
  if n['kind']=='operation':require(0<=n['operation']<len(config['runtime']['operations']),'Operação inexistente na jornada')
 require(not any(n['kind']=='control' for n in nodes),'Etapas de controle fora da V1')
 require(isinstance(config['process_timing'].get('setup_estimate_minutes'),(int,float)),'Preparação estimada ausente')
