from pathlib import Path
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime

HOME = Path.home()
ROOT = HOME / "Sviluppo/TEMPVS"
VAULT = HOME / "Sviluppo/TEMPVS-Collaudo"
DST = VAULT / ".obsidian/plugins/tempo-pomodoro"
DIST = ROOT / "obsidian/dist"
BACKUPS = HOME / ".local/share/tempvs/backups"
FILES = ("main.js", "manifest.json", "styles.css")


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def inspect(folder):
    require(folder.resolve() == folder,
            f"Percorso non canonico: {folder}")
    result = {}
    for name in FILES:
        p = folder / name
        require(p.is_file() and not p.is_symlink(),
                f"Artefatto non valido: {p}")
        require(p.stat().st_size > 0,
                f"Artefatto vuoto: {p}")
        result[name] = digest(p)

    manifest = json.loads(
        (folder / "manifest.json").read_text()
    )
    require(manifest["id"] == "tempo-pomodoro",
            "Identificativo plugin inatteso")
    return result


def confirm():
    print("\nChiudi il vault TEMPVS-Collaudo.")
    print("Il vault principale può rimanere aperto.")
    require(
        input("Digita CHIUSO per continuare: ") == "CHIUSO",
        "Operazione annullata"
    )


def backup():
    hashes = inspect(DST)
    BACKUPS.mkdir(parents=True, exist_ok=True)
    require(BACKUPS.resolve() == BACKUPS,
            "Percorso backup non canonico")

    stamp = datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    target = BACKUPS / stamp
    target.mkdir()

    for name in FILES:
        shutil.copy2(DST / name, target / name)

    require(inspect(target) == hashes,
            "Verifica backup fallita")

    (target / "sha256.json").write_text(
        json.dumps(hashes, indent=2)
    )
    print("BACKUP:", target)
    return target


def restore(source):
    expected = inspect(source)
    with tempfile.TemporaryDirectory(
        prefix=".tempvs-stage-", dir=DST
    ) as temporary:
        stage = Path(temporary)

        for name in FILES:
            shutil.copy2(source / name, stage / name)

        require(inspect(stage) == expected,
                "Verifica staging fallita")

        for name in FILES:
            (stage / name).replace(DST / name)

    require(inspect(DST) == expected,
            "Verifica installazione fallita")


def transaction(source):
    expected = inspect(source)
    previous = backup()

    try:
        restore(source)
        require(inspect(DST) == expected,
                "Hash finali difformi")
    except BaseException:
        print("ERRORE: ripristino automatico")
        restore(previous)
        print("ROLLBACK AUTOMATICO: OK")
        raise

    for name, value in expected.items():
        print(value, name)

    print("OPERAZIONE COMPLETATA")
    print("Puoi riaprire TEMPVS-Collaudo.")


def main():
    require(ROOT.resolve() == ROOT,
            "Repository non canonico")
    require(VAULT.resolve() == VAULT,
            "Vault non canonico")
    inspect(DST)

    mode = sys.argv[1]

    if mode == "deploy":
        for task in ("test", "typecheck", "build:all"):
            subprocess.run(
                ["npm", "run", task],
                cwd=ROOT, check=True
            )

        inspect(DIST)
        confirm()
        transaction(DIST)

    elif mode == "rollback":
        candidates = sorted(
            p for p in BACKUPS.iterdir()
            if p.is_dir() and not p.is_symlink()
            and (p / "sha256.json").is_file()
        ) if BACKUPS.exists() else []

        require(candidates, "Nessun backup disponibile")
        source = candidates[-1]

        expected = json.loads(
            (source / "sha256.json").read_text()
        )
        require(inspect(source) == expected,
                "Backup non integro")

        print("Backup selezionato:", source)
        confirm()
        transaction(source)

    else:
        raise RuntimeError("Modalità sconosciuta")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print("ARRESTO:", exc, file=sys.stderr)
        sys.exit(1)
