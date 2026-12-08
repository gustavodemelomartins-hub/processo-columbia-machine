"""Oráculo de regressão do Simulador CNC: executa os TAPs no easy_gcode_plot (motor de referência)
e grava, por arquivo, a posição final de cada linha que gerou movimento.
Uso: python scripts/oracle_simulador.py SAIDA.json [arquivos...]"""
from pathlib import Path
import sys, json
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'vendor/easy_gcode_plot'))
from app.gcode.program_execution import execute_program

def decode(raw):
    try: return raw.decode('utf8')
    except UnicodeDecodeError: return raw.decode('cp1252')

out = Path(sys.argv[1])
names = sys.argv[2:] or sorted(json.loads((ROOT / 'data/cnc/originals/SHA256.json').read_text()))
result = {}
for name in names:
    r, _, _ = execute_program(decode((ROOT / 'data/cnc/originals' / name).read_bytes()), language='fanuc_mill')
    ends = {}
    for m in r.motions:
        if m.source_block is not None:
            ends[m.source_block + 1] = [round(m.end_x, 4), round(m.end_y, 4), round(m.end_z, 4)]
    result[name] = {'complete': r.complete, 'diagnostics': sorted({d.code for d in r.diagnostics}), 'ends': ends}
    print(name, len(ends), 'linhas com movimento', flush=True)
out.write_text(json.dumps(result))
