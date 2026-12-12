"""Garante que desenho e programas de outras peças não entram no repositório público nem no site.

Regras (pedido do Gustavo, 12/12/2026: nada industrial exposto sem autorização da empresa):
- Programas (.TAP/.NC) e desenhos (.PDF) versionados só nos lugares já autorizados da OS 10-713.
- Nada versionado em data/cnc/privados/ (pasta ignorada pelo Git).
- Se existirem arquivos locais em data/cnc/privados/, nenhum arquivo versionado pode ter o mesmo SHA-256 e
  o index.html não pode conter o cabeçalho (data e tempo do CAM) de nenhum deles.
"""
from pathlib import Path
import hashlib, re, subprocess, sys
ROOT = Path(__file__).resolve().parents[1]
ALLOWED = ('assets/drawings/originals/', 'data/cnc/originals/', 'tests/fixtures/')
tracked = subprocess.run(['git', 'ls-files'], cwd=ROOT, capture_output=True, text=True, check=True).stdout.splitlines()
errors = []
for f in tracked:
    if f.startswith('data/cnc/privados/'):
        errors.append('versionado em pasta privada: ' + f)
    if re.search(r'\.(tap|nc|pdf)$', f, re.I):
        ok = f.startswith(ALLOWED) or (f.startswith('data/cnc/recebidos/') and 'OS10713' in f)
        if not ok:
            errors.append('programa ou desenho fora dos lugares autorizados: ' + f)
private = [p for p in (ROOT / 'data/cnc/privados').rglob('*') if p.is_file()] if (ROOT / 'data/cnc/privados').exists() else []
if private:
    sha = lambda b: hashlib.sha256(b).hexdigest()
    priv = {sha(p.read_bytes()): p for p in private}
    for f in tracked:
        path = ROOT / f
        if path.is_file() and path.stat().st_size < 50_000_000 and sha(path.read_bytes()) in priv:
            errors.append(f + ' é cópia de ' + str(priv[sha(path.read_bytes())].relative_to(ROOT)))
    html = (ROOT / 'index.html').read_text(encoding='utf-8', errors='ignore') if (ROOT / 'index.html').exists() else ''
    for p in private:
        if p.suffix.lower() not in ('.tap', '.nc'):
            continue
        head = [l.strip() for l in p.read_text(encoding='latin-1').splitlines()[:4] if re.search(r'DATA\s*:|TEMPO ESTIMADO', l)]
        for l in head:
            inner = re.sub(r'^N\d+\(|\)$', '', l)
            if inner and inner in html:
                errors.append('index.html contém o cabeçalho de ' + str(p.relative_to(ROOT)) + ': ' + inner)
if errors:
    print('\n'.join(errors)); sys.exit(1)
print('Privacidade: nenhum programa ou desenho fora dos lugares autorizados;', len(private), 'arquivo(s) privado(s) local(is) conferido(s).')
