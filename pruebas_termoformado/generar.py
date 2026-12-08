"""Uso: python generar.py [bombon.stl] [sufijo]
Positivos de prueba para termoformado (Vaquform) a partir de un bombón de la web.
A: bandeja sin agujeros · B: con agujeros de vacío de 1,2 mm · C: 1 bombón con agujeros (prueba rápida)."""
import numpy as np, trimesh, json
import sys
ORIGEN = sys.argv[1] if len(sys.argv) > 1 else "bombon_origen.stl"; SUF = sys.argv[2] if len(sys.argv) > 2 else ""
B = trimesh.load(ORIGEN); B.apply_translation(-B.bounds[0] * [1, 1, 0])
W, L, H = B.extents
SEP, MARGEN, PLACA, D = 8.0, 12.0, 3.0, 1.2          # mm
FILAS, COLS = 2, 3

def huecos_cara(b, n=6, sep=5.0):
    """Puntos más bajos de la cara (fondo junto al relieve), donde el aire queda atrapado."""
    xs = np.arange(1.5, W - 1.5, 0.5); ys = np.arange(1.5, L - 1.5, 0.5)
    X, Y = np.meshgrid(xs, ys); o = np.c_[X.ravel(), Y.ravel(), np.full(X.size, H + 5)]
    loc, idx_ray, _ = b.ray.intersects_location(o, np.tile([0, 0, -1], (len(o), 1)), multiple_hits=False)
    z = np.full(len(o), np.nan); z[idx_ray] = loc[:, 2]
    zg = z.reshape(X.shape); top = np.nanmax(zg); fondo = np.nanmin(zg)
    if top - fondo < 0.3: return []                    # cara lisa: sin agujeros en la cara
    # fondo cercano a una zona alta (esquinas del logo)
    alto = zg > fondo + 0.5 * (top - fondo)
    from scipy.ndimage import binary_dilation
    cerca = binary_dilation(alto, iterations=3) & ~alto & (zg < fondo + 0.15)
    cand = np.c_[X[cerca], Y[cerca]]; elegidos = []
    rng = np.random.default_rng(1)
    for p in cand[rng.permutation(len(cand))]:
        if all(np.hypot(*(p - q)) >= sep for q in elegidos): elegidos.append(p)
        if len(elegidos) >= n: break
    return elegidos

def bandeja(filas, cols, agujeros):
    pw = MARGEN * 2 + cols * W + (cols - 1) * SEP; pl = MARGEN * 2 + filas * L + (filas - 1) * SEP
    placa = trimesh.creation.box([pw, pl, PLACA]); placa.apply_translation([pw / 2, pl / 2, -PLACA / 2])
    piezas = [placa]; cil = []
    caras = huecos_cara(B) if agujeros else []
    for f in range(filas):
        for c in range(cols):
            ox, oy = MARGEN + c * (W + SEP), MARGEN + f * (L + SEP)
            b = B.copy(); b.apply_translation([ox, oy, -0.01]); piezas.append(b)
            if agujeros:
                pts = [(ox - 1.5, oy - 1.5), (ox + W + 1.5, oy - 1.5), (ox - 1.5, oy + L + 1.5), (ox + W + 1.5, oy + L + 1.5)]
                pts += [(ox + x, oy + y) for x, y in caras]
                for x, y in pts:
                    k = trimesh.creation.cylinder(radius=D / 2, height=H + PLACA + 4, sections=16)
                    k.apply_translation([x, y, (H - PLACA) / 2]); cil.append(k)
    m = trimesh.boolean.union(piezas, engine="manifold")
    if cil: m = trimesh.boolean.difference([m, trimesh.util.concatenate(cil)], engine="manifold")
    m.apply_translation([0, 0, PLACA])               # la placa apoya en z = 0
    return m, len(caras)

info = {}
for nombre, f, c, ag in [("A_bandeja_2x3_sin_agujeros", 2, 3, False), ("B_bandeja_2x3_con_agujeros", 2, 3, True), ("C_prueba_rapida_1_bombon_con_agujeros", 1, 1, True)]:
    nombre += SUF; m, n = bandeja(f, c, ag); m.export(f"{nombre}.stl")
    info[nombre] = {"medidas_mm": [round(v, 1) for v in m.extents], "estanco": bool(m.is_watertight), "agujeros_en_cara_por_bombon": n}
    print(nombre, info[nombre])
json.dump(info, open(f"info{SUF}.json", "w"), indent=2)
