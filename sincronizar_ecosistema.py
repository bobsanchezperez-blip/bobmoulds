"""Conecta los moldes con el ecosistema BrainSpark.

1. Sala VR de Pastelería 2.0: prepara versiones ligeras de los moldes de Bobmoulds (vr/preparar_moldes.py).
2. Obsidian (bóveda BrainSpark): una nota por molde de Bobmoulds, por pieza de MoldBoxer de Pastelería
   y por diseño suelto de disenos/. Las notas se regeneran por encima de la línea «## Notas»;
   lo que escribas debajo se conserva.

Uso:  python sincronizar_ecosistema.py              (todo)
      python sincronizar_ecosistema.py <pedido_id>  (tras un pedido: solo VR de Bobmoulds + notas)
      python sincronizar_ecosistema.py --sin-vr     (solo notas)
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

AQUI = Path(__file__).resolve().parent
PASTELERIA = Path(os.environ.get("PASTELERIA_DIR", AQUI.parent / "pasteleria_2_0"))
VR = PASTELERIA / "creador_fichas" / "vr"
_cands = [Path(os.environ["BRAINSPARK_VAULT"])] if os.environ.get("BRAINSPARK_VAULT") else []
_cands += [AQUI.parents[1] / "BrainSpark_Book_Memory_Obsidian", AQUI.parent / "BRAIN_SPARK_LAB" / "BrainSpark_Book_Memory_Obsidian"]
VAULT = next((c for c in _cands if c.is_dir()), _cands[0])
BM_NOTAS = VAULT / "10_PRODUCTOS" / "Bobmoulds" / "moldes"
BM_DISENOS = VAULT / "10_PRODUCTOS" / "Bobmoulds" / "disenos"
P20_NOTAS = VAULT / "10_PRODUCTOS" / "Pasteleria_2_0" / "moldes"
MARCA = "## Notas"
# rutas tal y como se ven en Windows (si el script corre en otro sitio, p. ej. la VM de Claude)
WIN_BM = str(AQUI) if os.name == "nt" else r"C:\BRAIN_SPARK_LAB\products\bobmoulds_worker"


def ruta_win(p: Path) -> str:
    rel = p.resolve().relative_to(AQUI)
    return WIN_BM + "\\" + str(rel).replace("/", "\\")


def fmt(v) -> str:
    return "" if v is None else (f"{v:.1f}".rstrip("0").rstrip(".") if isinstance(v, float) else str(v))
FORMAS = {"redondo": "redondo", "rect": "cuadrado", "ovalado": "ovalado", "barrita": "barrita", "contorno": "silueta",
          "semiesfera": "semiesférico", "tableta": "tableta", "stl": "desde STL", "silueta": "silueta", "imagen": "imagen"}


def q(v) -> str:
    return json.dumps(v, ensure_ascii=False)


def num(v):
    return None if v in (None, "") else (round(float(v), 1) if isinstance(v, (int, float)) else v)


def escribir_nota(ruta: Path, props: dict, cuerpo: str) -> None:
    fm = ["---"]
    for k, v in props.items():
        if v is None or v == "" or v == []:
            continue
        if isinstance(v, list):
            fm.append(f"{k}:"); fm += [f"  - {q(x)}" for x in v]
        elif isinstance(v, bool) or isinstance(v, (int, float)):
            fm.append(f"{k}: {str(v).lower() if isinstance(v, bool) else v}")
        else:
            fm.append(f"{k}: {q(v)}")
    fm.append("---")
    propio = MARCA + "\n\n"
    if ruta.exists():
        viejo = ruta.read_text(encoding="utf-8")
        if MARCA in viejo:
            propio = viejo[viejo.index(MARCA):]
    ruta.parent.mkdir(parents=True, exist_ok=True)
    ruta.write_text("\n".join(fm) + "\n" + cuerpo.rstrip() + "\n\n" + propio, encoding="utf-8")


def notas_bobmoulds() -> int:
    n = 0
    img_dir = BM_NOTAS / "img"
    for info in sorted((AQUI / "pedidos").glob("*/pedido.json")):
        try:
            d = json.loads(info.read_text(encoding="utf-8-sig"))
        except (OSError, ValueError):
            continue
        pid = d.get("id") or info.parent.name
        e = d.get("entrada", {}); b = e.get("bombon") or {}; pres = d.get("presupuesto") or {}
        linea = "vela" if e.get("pieza") == "vela" else ("jabón" if e.get("linea") == "jabon" else "bombón")
        forma = FORMAS.get(b.get("forma"), b.get("forma") or "")
        fecha = f"{pid[:4]}-{pid[4:6]}-{pid[6:8]}" if re.match(r"\d{8}", pid) else ""
        sil = next(iter(re.findall(r"silicone_mold_(\d+(?:\.\d+)?)g", " ".join(d.get("archivos_stl") or []))), None)
        imgs = []
        for nombre in ("preview_molde_arriba.png", "vista.jpg"):
            src = info.parent / nombre
            if src.exists():
                dst = img_dir / f"{pid}_{nombre}"
                if not dst.exists() or dst.stat().st_size != src.stat().st_size:
                    img_dir.mkdir(parents=True, exist_ok=True); shutil.copy2(src, dst)
                imgs.append(dst.name)
                break
        props = {
            "tipo": "molde", "fuente": "bobmoulds", "pedido": pid, "fecha": fecha, "estado": d.get("estado"),
            "linea": e.get("linea"), "pieza": linea, "forma": forma,
            "ancho_mm": num(b.get("ancho_mm") or e.get("ancho_mm")), "largo_mm": num(b.get("largo_mm")), "alto_mm": num(b.get("alto_total_mm")),
            "relieve_mm": num(b.get("relieve_mm") or e.get("relieve_mm")), "cavidades": d.get("cavidades"),
            "tipo_molde": e.get("tipo_molde"), "silicona_g": float(sil) if sil else None,
            "volumen_silicona_cm3": d.get("volumen_silicona_cm3"), "ml_por_pieza": num(b.get("ml_por_bombon")),
            "total_eur": pres.get("total_eur"), "demo": bool(e.get("demo")), "invitado": e.get("invitado"),
            "carpeta": ruta_win(info.parent), "vr": f"http://127.0.0.1:8765/vr?modo=moldes&fuente=bobmoulds",
            "portada": f"[[{imgs[0]}]]" if imgs else None,
            "tags": ["bobmoulds/molde", "bobmoulds/" + (e.get("linea") or "chocolate")],
        }
        titulo = f"{linea.capitalize()} {forma} {fmt(props['ancho_mm'])}×{fmt(props['largo_mm'])} mm".replace("× mm", " mm")
        cuerpo = [f"# {titulo}", "", f"Pedido `{pid}` del configurador Bobmoulds · estado **{d.get('estado')}**.", ""]
        if d.get("error"):
            cuerpo += [f"> [!warning] Error\n> {d['error']}", ""]
        if imgs:
            cuerpo += [" ".join(f"![[{x}|260]]" for x in imgs[:2]), ""]
        if d.get("medidas_molde_mm"):
            cuerpo.append(f"- Molde: {' × '.join(str(x) for x in d['medidas_molde_mm'])} mm")
        if d.get("medidas_caja_mm"):
            cuerpo.append(f"- Caja: {' × '.join(str(x) for x in d['medidas_caja_mm'])} mm")
        if d.get("archivos_stl"):
            cuerpo.append("- STL: " + ", ".join(f"`{x}`" for x in d["archivos_stl"]))
        cuerpo += ["- Verlo en VR: sala de Pastelería 2.0 → Moldes → Bobmoulds", "- Proyecto: [[Bobmoulds]]"]
        escribir_nota(BM_NOTAS / f"{pid}.md", props, "\n".join(cuerpo))
        n += 1
    return n


def notas_disenos() -> int:
    n = 0
    for stl in sorted((AQUI / "disenos").glob("*.stl")):
        base = stl.stem
        imgs = [p.name for p in (AQUI / "disenos").glob("*.png") if p.stem.split("_")[0] == base.split("_")[0]]
        props = {"tipo": "diseno", "fuente": "bobmoulds", "archivo": stl.name, "tamano_mb": round(stl.stat().st_size / 1e6, 1),
                 "carpeta": ruta_win(stl.parent), "tags": ["bobmoulds/diseno"]}
        cuerpo = f"# {base.replace('_', ' ')}\n\nDiseño suelto en `disenos/{stl.name}` (para abrir a mano en MoldBoxer).\n\n- Imágenes relacionadas: {', '.join('`' + i + '`' for i in imgs) or '—'}\n- Proyecto: [[Bobmoulds]]"
        escribir_nota(BM_DISENOS / f"{base}.md", props, cuerpo)
        n += 1
    return n


def notas_pasteleria() -> int:
    try:
        manifest = json.loads((VR / "moldes" / "moldes.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return 0
    n = 0
    for carpeta, info in sorted(manifest.items()):
        if info.get("fuente") == "bobmoulds":
            continue
        props = {"tipo": "molde", "fuente": "pasteleria", "pieza_moldboxer": carpeta, "volumen_ml": info.get("volumen_ml"),
                 "medidas_mm": info.get("medidas_mm"), "vr": "http://127.0.0.1:8765/vr?modo=moldes", "tags": ["pasteleria/molde"]}
        medidas = " × ".join(str(x) for x in info.get("medidas_mm") or [])
        cuerpo = (f"# {carpeta.replace('_', ' ')}\n\nPieza de la carpeta de MoldBoxer de Pastelería 2.0.\n\n"
                  f"- Volumen de la pieza: {info.get('volumen_ml', '—')} ml\n- Medidas: {medidas or '—'} mm\n"
                  "- Verla en VR: sala de Pastelería 2.0 → Moldes → Pastelería\n- Proyecto: [[Pastelería 2.0]]")
        nombre = re.sub(r'[\\/:*?"<>|]', "_", carpeta)
        escribir_nota(P20_NOTAS / f"{nombre}.md", props, cuerpo)
        n += 1
    return n


def preparar_vr() -> None:
    py = Path(os.environ.get("USERPROFILE", "~")) / ".cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe"
    exe = str(py) if py.exists() else sys.executable
    subprocess.run([exe, "-B", str(VR / "preparar_moldes.py"), "--solo-bobmoulds"], cwd=str(VR.parent), timeout=1800)


def main() -> None:
    if "--sin-vr" not in sys.argv and (VR / "preparar_moldes.py").exists():
        try:
            preparar_vr()
        except (OSError, subprocess.SubprocessError) as error:
            print("VR: no se pudo preparar:", error)
    if not VAULT.is_dir():
        print("No encuentro la bóveda de Obsidian:", VAULT); return
    print("Obsidian:", notas_bobmoulds(), "moldes Bobmoulds,", notas_disenos(), "diseños,", notas_pasteleria(), "piezas de Pastelería →", VAULT)


if __name__ == "__main__":
    main()
