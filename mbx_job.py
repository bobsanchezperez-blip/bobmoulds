# Bobmoulds - trabajo de pedido para Blender + Moldboxer
# Se ejecuta con ventana:  blender.exe --python mbx_job.py -- <ruta job.json>
# Genera: stl/, preview_molde_arriba.png, preview_molde_abajo.png,
#         preview_bombon.png, pedido.json, pedido.blend, log.txt
import bpy, bmesh, sys, os, json, time
from mathutils import Vector, Matrix

args = sys.argv[sys.argv.index("--") + 1:]
job = json.load(open(args[0], encoding="utf-8-sig"))
P = json.load(open(job["precios"], encoding="utf-8-sig"))
OUT = job["salida"]; os.makedirs(OUT, exist_ok=True)
STL = os.path.join(OUT, "stl"); os.makedirs(STL, exist_ok=True)
LOG = os.path.join(OUT, "log.txt"); L = []


def log(*a):
    s = " ".join(str(x) for x in a); L.append(s); print("[MBX]", s, flush=True)
    open(LOG, "w", encoding="utf-8").write("\n".join(L))


# ---------- utilidades ----------
def sig():
    return tuple(sorted((o.name, round(o.dimensions.x, 1), round(o.dimensions.y, 1),
                         round(o.dimensions.z, 1)) for o in bpy.context.scene.objects))


def ctx3d():
    for w in bpy.context.window_manager.windows:
        for a in w.screen.areas:
            if a.type == 'VIEW_3D':
                r = [r for r in a.regions if r.type == 'WINDOW'][0]
                return dict(window=w, screen=w.screen, area=a, region=r)


def call(name, **kw):
    op = getattr(bpy.ops.silicone, name); c = ctx3d()
    log(f">> {name} {kw}")
    try:
        if c:
            with bpy.context.temp_override(**c):
                r = op('EXEC_DEFAULT', **kw)
        else:
            r = op('EXEC_DEFAULT', **kw)
        log("   resultado:", r); return r
    except Exception as e:
        log("   ERROR:", repr(e)[:600]); return None


def mallas():
    return [o for o in bpy.context.scene.objects if o.type == 'MESH']


def buscar(nombre):
    for o in mallas():
        if o.name == nombre:
            return o
    for o in mallas():
        if nombre in o.name.lower():
            return o


def activar(o):
    for x in bpy.context.scene.objects:
        x.select_set(False)
    o.select_set(True); bpy.context.view_layer.objects.active = o


def esperar(antes, timeout=600, estable=6):
    t0 = time.time(); ultimo = None; desde = 0
    while time.time() - t0 < timeout:
        s = sig()
        if s != antes:
            if s == ultimo:
                if time.time() - desde >= estable:
                    return True
            else:
                ultimo, desde = s, time.time()
        yield 1.0
    return False


def mm_por_unidad():
    u = bpy.context.scene.unit_settings
    f = u.scale_length * 1000.0 if u.system == 'METRIC' else 1.0
    tam = max((max(o.dimensions) for o in mallas()), default=0)
    if f * tam > 2000 or f <= 0:   # valor imposible -> 1 unidad = 1 mm
        f = 1.0
    return f


def volumen_cm3(o, f):
    dg = bpy.context.evaluated_depsgraph_get()
    bm = _bm_de(o, dg); bm.transform(o.matrix_world)
    v = bm.calc_volume(signed=False); bm.free()
    return v * (f ** 3) / 1000.0


def dims_mm(o, f):
    d = o.dimensions
    return [round(d.x * f, 1), round(d.y * f, 1), round(d.z * f, 1)]


def centrar_en_origen(o):
    bb = [o.matrix_world @ Vector(c) for c in o.bound_box]
    o.location.x -= (min(v.x for v in bb) + max(v.x for v in bb)) / 2
    o.location.y -= (min(v.y for v in bb) + max(v.y for v in bb)) / 2
    o.location.z -= min(v.z for v in bb)


def pasador_mecha(o, f, bombon):
    """Velas: une al modelo un cilindro fino en el eje de la mecha que sale por la punta de la vela.
    Al verter la silicona deja un agujero recto por el que se pasa la mecha."""
    D, DENTRO, FUERA = 2.0, 3.0, 10.0            # mm: diámetro, cuánto entra en la vela y cuánto sobresale
    bb = [o.matrix_world @ Vector(c) for c in o.bound_box]
    x0, x1 = min(v.x for v in bb), max(v.x for v in bb)
    y0, y1 = min(v.y for v in bb), max(v.y for v in bb)
    ztop = max(v.z for v in bb)
    cx = (x0 + x1) / 2
    if bombon.get("vela_posicion") == "de_pie":   # de pie: la trasera plana está en y máx.; la mecha va por el centro del grosor del cuerpo
        cuerpo = float(bombon.get("alto_cuerpo_mm") or (y1 - y0) * f)
        cy = y1 - min(cuerpo, (y1 - y0) * f) / 2 / f
    else:                                          # tumbada: por el centro de la cara
        cy = (y0 + y1) / 2
    largo = (DENTRO + FUERA) / f
    me = bpy.data.meshes.new("pasador_mecha"); bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=D / 2 / f, radius2=D / 2 / f, depth=largo)
    bmesh.ops.translate(bm, verts=bm.verts, vec=(cx, cy, ztop - DENTRO / f + largo / 2))
    bm.to_mesh(me); bm.free()
    pin = bpy.data.objects.new("pasador_mecha", me); bpy.context.scene.collection.objects.link(pin)
    m = o.modifiers.new("mecha", 'BOOLEAN'); m.operation = 'UNION'; m.object = pin
    for solver in ('MANIFOLD', 'EXACT'):
        try:
            m.solver = solver; break
        except Exception:
            pass
    dg = bpy.context.evaluated_depsgraph_get()
    nueva = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    o.modifiers.remove(m); vieja = o.data; o.data = nueva; bpy.data.meshes.remove(vieja)
    bpy.data.objects.remove(pin, do_unlink=True)
    log("   pasador de mecha:", f"Ø{D} mm, sobresale {FUERA} mm", "| solver", solver,
        "| eje", (round(cx * f, 1), round(cy * f, 1)), "| vértices", len(o.data.vertices))


def hacer_grid(o, filas, cols, sep_mm, f):
    """Repite la malla del logo en filas x columnas dentro del mismo objeto."""
    if filas * cols <= 1:
        return
    me = o.data
    xs = [v.co.x for v in me.vertices]; ys = [v.co.y for v in me.vertices]
    sep = sep_mm / f
    px = (max(xs) - min(xs)) + sep / max(o.scale.x, 1e-9)
    py = (max(ys) - min(ys)) + sep / max(o.scale.y, 1e-9)
    n0 = len(me.vertices)
    bm = bmesh.new()
    for r in range(filas):
        for c in range(cols):
            tmp = me.copy()
            tmp.transform(Matrix.Translation(((c - (cols - 1) / 2) * px,
                                              (r - (filas - 1) / 2) * py, 0)))
            bm.from_mesh(tmp); bpy.data.meshes.remove(tmp)
    bm.to_mesh(me); bm.free(); me.update()
    log(f"   grid {filas}x{cols}: vertices {n0} -> {len(me.vertices)} "
        f"(esperado {n0 * filas * cols})")


def render(objs, ruta, color, desde_abajo=False, voltear=False):
    sc = bpy.context.scene
    guardadas = {o.name: o.matrix_world.copy() for o in objs}
    if voltear:  # molde boca arriba: girado 180° sobre X, como apoyado en la mesa con las cavidades a la vista
        pts0 = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
        c0 = sum(pts0, Vector()) / len(pts0)
        giro = Matrix.Translation(c0) @ Matrix.Rotation(3.141592653589793, 4, "X") @ Matrix.Translation(-c0)
        for o in objs:
            o.matrix_world = giro @ o.matrix_world
        bpy.context.view_layer.update()
    oculto = {o.name: o.hide_render for o in sc.objects}
    for o in sc.objects:
        o.hide_render = o not in objs
    pts = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
    mn = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    mx = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    ctr = (mn + mx) / 2
    t = max(mx.x - mn.x, mx.y - mn.y, mx.z - mn.z)
    cd = bpy.data.cameras.new("cam_prev"); cam = bpy.data.objects.new("cam_prev", cd)
    sc.collection.objects.link(cam)
    cd.type = 'ORTHO'; cd.ortho_scale = t * 1.5
    cd.clip_start = t * 0.01; cd.clip_end = t * 50
    if voltear:      # cavidades hacia arriba y el agarre abajo a la izquierda
        cam.location = ctr + Vector((t * 1.0, t * 1.4, t * 1.6))
    elif desde_abajo:
        cam.location = ctr + Vector((-t * 1.0, t * 1.4, -t * 1.6))
    else:
        cam.location = ctr + Vector((t * 1.0, -t * 1.4, t * 1.6))
    cam.rotation_euler = (ctr - cam.location).to_track_quat('-Z', 'Y').to_euler()
    sc.camera = cam
    sc.render.engine = 'BLENDER_WORKBENCH'
    sh = sc.display.shading
    sh.light = 'STUDIO'; sh.color_type = 'SINGLE'; sh.single_color = color
    sh.show_cavity = True; sh.show_shadows = False
    sc.render.resolution_x = 1200; sc.render.resolution_y = 900
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = 'PNG'
    sc.render.filepath = ruta
    try:
        bpy.ops.render.render(write_still=True)
        log("   render:", os.path.basename(ruta))
    except Exception as e:
        log("   ERROR render:", repr(e)[:400])
    for o in sc.objects:
        if o.name in oculto:
            o.hide_render = oculto[o.name]
    bpy.data.objects.remove(cam); bpy.data.cameras.remove(cd)
    for o in objs:
        o.matrix_world = guardadas[o.name]


def presupuesto(vol_sil, vol_caja, dims_caja):
    g_sil = vol_sil * P["densidad_silicona_g_cm3"] * (1 + P["merma_silicona"])
    g_fil = vol_caja * P["densidad_filamento_g_cm3"] * P["factor_relleno_caja"]
    c_sil = g_sil / 1000 * P["silicona_eur_kg"]
    c_fil = g_fil / 1000 * P["filamento_eur_kg"]
    materiales = c_sil + c_fil
    precio_molde = max(materiales * P["multiplicador_materiales"] + P["tarifa_diseno_eur"],
                       P["precio_minimo_eur"])
    peso = g_sil + P["peso_embalaje_g"]
    avisos = []
    envio = P["envio_hasta_1kg_eur"]
    if peso > 1000:
        avisos.append(f"Paquete de {peso:.0f} g: supera 1 kg, revisar envío")
    lim = P["limite_impresora_mm"]
    if dims_caja[0] > lim or dims_caja[1] > lim:
        avisos.append(f"Caja {dims_caja[0]}x{dims_caja[1]} mm supera la impresora ({lim} mm)")
    return {
        "silicona_g": round(g_sil, 1), "filamento_caja_g": round(g_fil, 1),
        "coste_silicona_eur": round(c_sil, 2), "coste_filamento_eur": round(c_fil, 2),
        "coste_materiales_eur": round(materiales, 2),
        "precio_molde_eur": round(precio_molde, 2),
        "envio_eur": envio, "peso_paquete_g": round(peso),
        "total_eur": round(precio_molde + envio, 2),
        "avisos": avisos,
    }


# ---------- flujo ----------
def plan():
    yield 2.0
    t_inicio = time.time()
    log("Pedido", job["id"], "| Blender", bpy.app.version_string,
        "| vista 3D:", bool(ctx3d()))
    estado = "error"; datos = {}
    try:
        call("new_project"); yield 1.0
        # Velas: "Silicona · Caja adaptada" (ADAPTED_BOX). Bombones, tabletas y jabones: bandeja (TRAY_MOLD)
        TIPO = job.get("tipo_molde") or "TRAY_MOLD"
        if TIPO not in ("TRAY_MOLD", "ADAPTED_BOX"):
            TIPO = "TRAY_MOLD"
        log("   tipo de molde:", TIPO, "| pieza:", job.get("pieza", "estandar"))
        call("select_mold_type", mold_type=TIPO); yield 1.0
        if job.get("stl"):
            # Placa de bombones ya diseñada en la web (motor de Pastelería 2.0): se importa tal cual
            previos = {x.name for x in bpy.context.scene.objects}
            log(">> importar STL", os.path.basename(job["stl"]))
            c = ctx3d()
            if c:
                with bpy.context.temp_override(**c):
                    bpy.ops.wm.stl_import(filepath=job["stl"])
            else:
                bpy.ops.wm.stl_import(filepath=job["stl"])
            yield 1.0
            nuevos = [x for x in mallas() if x.name not in previos]
            if not nuevos:
                raise RuntimeError("No se pudo importar el STL del bombón")
            o = nuevos[0]; o.name = "bombones"
            f = mm_por_unidad()
            log("   mm por unidad:", f, "| bombón:", dims_mm(o, f), "|", len(o.data.vertices), "vértices")
            if job.get("pieza") == "vela":
                pasador_mecha(o, f, job.get("bombon") or {})
                activar(o)
            hacer_grid(o, int(job["filas"]), int(job["columnas"]), float(job["separacion_mm"]), f)
        else:
            call("image_to_3d_logo", filepath=job["imagen"],
                 output_width=float(job["ancho_mm"]), extrusion_depth=float(job["relieve_mm"]))
            yield 1.0
            if not mallas():
                raise RuntimeError("No se generó la pieza a partir de la imagen")
            o = mallas()[-1]
            f = mm_por_unidad()
            log("   mm por unidad:", f, "| pieza:", dims_mm(o, f))
            hacer_grid(o, int(job["filas"]), int(job["columnas"]), float(job["separacion_mm"]), f)
        centrar_en_origen(o); activar(o)

        antes = sig(); t = time.time()
        call("auto_box" if TIPO == "ADAPTED_BOX" else "flat_auto_box")
        # Moldboxer trabaja por fases (y con piezas grandes tarda): se espera a que existan las piezas finales
        # y la escena quede quieta 15 s. Caja adaptada: paredes (box_part_*) y base; bandeja: silicona y caja.
        ok, t1, ultimo, desde = False, time.time(), None, 0
        while time.time() - t1 < 1200:
            s = sig(); nombres = [n for n, *_ in s]
            if TIPO == "ADAPTED_BOX":
                listo = any(n.startswith("box_part") for n in nombres) and "master_base" in nombres
            else:
                listo = any("silicone_mold" in n.lower() for n in nombres) and any("box" in n.lower() for n in nombres)
            if s != ultimo:
                ultimo, desde = s, time.time()
            elif listo and time.time() - desde >= 15:
                ok = True; break
            yield 1.0
        log(f"   bandeja terminada: {ok} ({time.time() - t:.0f}s)")
        if not ok:
            raise RuntimeError("Moldboxer no terminó la bandeja a tiempo")

        log("   objetos:", [(x.name, len(x.data.vertices)) for x in mallas()])
        patron, sil, caja = buscar("patron") or buscar("master"), buscar("silicone_mold"), buscar("box")
        for n, x in (("patron", patron), ("silicone_mold", sil), ("box", caja)):
            log(f"   {n}: {x.name if x else 'NO ENCONTRADO'}")
        if not (sil and caja):
            raise RuntimeError("Faltan objetos del molde")

        f = mm_por_unidad()
        v_sil, v_caja = volumen_cm3(sil, f), volumen_cm3(caja, f)
        d_caja = dims_mm(caja, f)
        if TIPO == "ADAPTED_BOX":
            # Caja adaptada: se imprimen varias piezas (paredes, base con el modelo de la vela y cierres)
            impresas = [x for x in mallas() if x.name.startswith(("box_part", "master_base")) or "lockers" in x.name]
            v_caja = sum(volumen_cm3(x, f) for x in impresas)
            pts = [x.matrix_world @ Vector(c) for x in impresas if x.name.startswith(("box_part", "master_base")) for c in x.bound_box]
            if pts:
                d_caja = [round((max(getattr(v, a) for v in pts) - min(getattr(v, a) for v in pts)) * f, 1) for a in "xyz"]
            log("   piezas impresas:", [x.name for x in impresas])
        log(f"   volumen silicona {v_sil:.2f} cm3 | caja {v_caja:.2f} cm3 | caja {d_caja} mm")

        activar(caja)
        call("export_stl", filepath=STL + os.sep)
        t0 = time.time()
        # la caja adaptada exporta varias piezas: esperar a que el número de archivos deje de cambiar
        def n_stl():
            return sum(len(fs) for _, _, fs in os.walk(STL))
        ultimo, quieto = -1, 0
        while time.time() - t0 < 180:
            n = n_stl()
            quieto = quieto + 1 if (n == ultimo and n > 0) else 0
            ultimo = n
            if quieto >= 8:
                break
            yield 1.0
        log("   archivos exportados:", [os.path.relpath(os.path.join(r, x), STL) for r, _, fs in os.walk(STL) for x in fs])

        render([sil], os.path.join(OUT, "preview_molde_arriba.png"), (0.78, 0.66, 0.92))
        render([sil], os.path.join(OUT, "preview_molde_abajo.png"), (0.78, 0.66, 0.92),
               voltear=True)
        if patron:
            render([patron], os.path.join(OUT, "preview_bombon.png"), (0.36, 0.21, 0.13))

        datos = {
            "cavidades": int(job["filas"]) * int(job["columnas"]),
            "medidas_caja_mm": d_caja,
            "medidas_molde_mm": dims_mm(sil, f),
            "volumen_silicona_cm3": round(v_sil, 2),
            "volumen_caja_cm3": round(v_caja, 2),
            "presupuesto": _presupuesto_ext(v_sil, v_caja, d_caja),
            "archivos_stl": sorted(os.path.relpath(os.path.join(r, x), STL).replace(os.sep, "/") for r, _, fs in os.walk(STL) for x in fs),
        }
        estado = "ok"
    except Exception as e:
        log("FALLO:", repr(e)[:600]); datos["error"] = str(e)

    resultado = {"id": job["id"], "estado": estado, "entrada": job,
                 "segundos": round(time.time() - t_inicio), **datos}
    json.dump(resultado, open(os.path.join(OUT, "pedido.json"), "w", encoding="utf-8"),
              ensure_ascii=False, indent=2)
    log("pedido.json escrito | estado:", estado)
    try:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "pedido.blend"), copy=True)
    except Exception as e:
        log("   no se pudo guardar .blend:", e)
    log("FIN")
    bpy.ops.wm.quit_blender()


gen = plan()


def tick():
    try:
        return next(gen)
    except StopIteration:
        return None
    except Exception as e:
        log("FALLO en temporizador:", repr(e)[:600]); return None


bpy.app.timers.register(tick, first_interval=3.0, persistent=True)


def _bm_de(o, dg):
    bm = bmesh.new()
    try:
        bm.from_object(o, dg)
    except Exception as e:
        log(f"   from_object falló en {o.name}, uso la malla base ({e})")
    if len(bm.verts) == 0 and o.data is not None:
        bm.from_mesh(o.data)
    log(f"   {o.name}: {len(bm.verts)} vértices para calcular volumen")
    return bm


def _presupuesto_ext(v_sil, v_caja, d_caja):
    import importlib.util
    ruta = os.path.join(os.path.dirname(job["precios"]), "presupuesto.py")
    spec = importlib.util.spec_from_file_location("presupuesto", ruta)
    mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
    return mod.calcular(v_sil, v_caja, d_caja, P, job.get("unidades", 1), job.get("zona", "ES-CN"), job.get("linea", "chocolate"))
