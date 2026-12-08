"""Gera simulador.html: página independente do Simulador CNC (offline, sem rede).
Não altera index.html nem os originais; os exemplos são cópias compactadas dos TAPs conferidos por SHA-256."""
from pathlib import Path
import json, re, base64, gzip, hashlib, sys
from design_tokens import compile_css
ROOT = Path(__file__).resolve().parents[1]

def read(path): return (ROOT / path).read_text(encoding='utf-8-sig')
def data_uri(path, mime): return 'data:' + mime + ';base64,' + base64.b64encode((ROOT / path).read_bytes()).decode()

hashes = json.loads(read('data/cnc/originals/SHA256.json'))
def order(name):
    return int(re.sub(r'\D', '', name) or 0)
# Exemplos compactados ficam versionados em data/derived (gzip muda de bytes entre versões do zlib;
# o arquivo fixo mantém o build reprodutível na CI). Regenerar: python scripts/build_simulador.py --exemplos
EXAMPLES = ROOT / 'data/derived/simulador_exemplos.json'
if '--exemplos' in sys.argv or not EXAMPLES.exists():
    examples = []
    for name in sorted(hashes, key=order):
        raw = (ROOT / 'data/cnc/originals' / name).read_bytes()
        examples.append({'name': name, 'sha256': hashlib.sha256(raw).hexdigest(), 'lines': raw.count(b'\n') + 1,
                         'gz': base64.b64encode(gzip.compress(raw, 9, mtime=0)).decode()})
    EXAMPLES.write_text(json.dumps(examples, separators=(',', ':')), encoding='utf8')
examples = json.loads(EXAMPLES.read_text(encoding='utf8'))
if [e['name'] for e in examples] != sorted(hashes, key=order):
    raise SystemExit('Exemplos do simulador desatualizados: rode python scripts/build_simulador.py --exemplos')
for e in examples:
    raw = gzip.decompress(base64.b64decode(e['gz']))
    if hashlib.sha256(raw).hexdigest() != hashes[e['name']] or e['sha256'] != hashes[e['name']]:
        raise SystemExit('Exemplo diferente do original conferido: ' + e['name'])
values = {
    'DS_TOKENS_CSS': compile_css(ROOT),
    'SIM_CSS': read('app/simulador/simulador.css'),
    'THREE': read('vendor/three/three.min.js'),
    'CORE': '\n'.join(read('app/simulador/' + f) for f in ('fanuc_macro.js', 'fanuc_interpreter.js', 'geometry_inference.js')),
    'THREE_INTERACTION': read('app/simulation/three_interaction.js'),
    'UI': "(function(){'use strict';\n" + read('app/simulador/simulador_ui.js') + read('app/simulador/simulador_scene.js') + '\n})();',
    'EXAMPLES': json.dumps(examples, separators=(',', ':')),
    'COLUMBIA_LOGO': data_uri('assets/brand/columbia_logo.png', 'image/png'),
    'COLUMBIA_FAVICON': data_uri('assets/brand/favicon-32x32.png', 'image/png'),
}
template = read('app/simulador/simulador-template.html')
def expand(m):
    key = m.group(1)
    if key == 'THREE_DEVTOOLS': return m.group(0)
    if key not in values: raise ValueError('Token de build desconhecido: ' + key)
    return values[key]
# Expande só os tokens do template (o conteúdo inserido não é reprocessado).
html = re.sub(r'__([A-Z_]+)__', expand, template)
(ROOT / 'simulador.html').write_text(html, encoding='utf8', newline='')
print('Simulador gerado:', len(html.encode('utf8')), 'bytes;', len(examples), 'exemplos')
