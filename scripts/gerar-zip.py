"""Gera web/extension.zip a partir da pasta extension/.

Roda no build do Cloudflare Pages (Build command: python3 scripts/gerar-zip.py),
então o zip para download está sempre igual à extensão do repositório.
Também grava web/extension-versao.json, que a página /instalar usa para mostrar a versão.

Também funciona no seu PC:  python scripts/gerar-zip.py
"""
import json
import pathlib
import zipfile

RAIZ = pathlib.Path(__file__).resolve().parent.parent
ORIGEM = RAIZ / "extension"
DESTINO = RAIZ / "web" / "extension.zip"
VERSAO = RAIZ / "web" / "extension-versao.json"

# Data fixa: o zip fica idêntico entre builds se a extensão não mudou.
DATA_FIXA = (2026, 1, 1, 0, 0, 0)


def main():
    manifesto = json.loads((ORIGEM / "manifest.json").read_text(encoding="utf-8"))
    arquivos = sorted(
        p for p in ORIGEM.rglob("*")
        if p.is_file() and not any(parte.startswith(".") for parte in p.relative_to(ORIGEM).parts)
    )

    with zipfile.ZipFile(DESTINO, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        # Dentro do zip fica uma pasta "extension/", que é a que a pessoa seleciona no Chrome.
        for arquivo in arquivos:
            nome = "extension/" + arquivo.relative_to(ORIGEM).as_posix()
            info = zipfile.ZipInfo(nome, DATA_FIXA)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            z.writestr(info, arquivo.read_bytes())

    VERSAO.write_text(
        json.dumps({"versao": manifesto["version"], "bytes": DESTINO.stat().st_size}) + "\n",
        encoding="utf-8",
    )
    print(f"ok: {DESTINO.relative_to(RAIZ)} ({len(arquivos)} arquivos, versão {manifesto['version']})")


if __name__ == "__main__":
    main()
