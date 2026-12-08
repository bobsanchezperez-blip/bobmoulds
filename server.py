"""Bobmoulds - servidor web local.

Sirve la landing (web/index.html) y conecta con el worker de Blender + Moldboxer.
Arranque (con el Python de Blender o cualquier Python 3.9+):
    python server.py            -> http://localhost:8787
Variables opcionales:
    BOBMOULDS_PORT      puerto (8787)
    BOBMOULDS_BLENDER   ruta a blender.exe (si no, se busca en Descargas)

API:
    POST /api/pedido                      JSON {imagen_base64, nombre_archivo, ancho_mm, relieve_mm,
                                                 filas, columnas, unidades, zona, derechos}
    GET  /api/pedido/<id>[?unidades=&zona=]   estado + presupuesto (recalcula si se pasan)
    POST /api/pedido/<id>/solicitar       JSON {nombre, email, telefono, notas}
    GET  /pedidos/<id>/<preview>.png      imágenes de vista previa
"""
import base64
import importlib.util
import json
import os
import queue
import re
import secrets
import subprocess
import sys
import threading
import time
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent))
import correo  # noqa: E402  avisos por email (correo.json)

AQUI = Path(__file__).resolve().parent
WEB = AQUI / "web"
PEDIDOS = AQUI / "pedidos"
PRECIOS = AQUI / "precios.json"
JOB_PY = AQUI / "mbx_job.py"
PUERTO = int(os.environ.get("BOBMOULDS_PORT", "8787"))

MAX_IMAGEN = 8 * 1024 * 1024
MAX_STL = 48 * 1024 * 1024
MAX_BODY = 80 * 1024 * 1024
TIPOS_WEB = {".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".html": "text/html; charset=utf-8",
             ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp"}
ESTATICOS = {"bombon_relieve.js": "text/javascript; charset=utf-8", "three.module.js": "text/javascript; charset=utf-8",
             "app.js": "text/javascript; charset=utf-8"}
EXT_OK = {".png", ".jpg", ".jpeg", ".svg", ".bmp", ".webp"}
PREVIEWS = {"vista.jpg", "preview_bombon.png", "preview_molde_arriba.png", "preview_molde_abajo.png", "logo.png",
            "logo.jpg", "logo.jpeg", "logo.svg", "logo.bmp", "logo.webp"}
ZONAS = {"ES-CN", "ES-PEN", "ES-BAL", "ES-CM", "ES", "EU1", "EU2", "AM", "AS-OC", "AF"}  # ES: pedidos antiguos
RE_ID = re.compile(r"^\d{8}_\d{6}_[a-f0-9]{6,16}$")
DEMO_CFG = AQUI / "demo.json"
LINEAS = AQUI / "lineas.json"   # una configuración por línea de producto (chocolate, jabón y vela…)
_ritmo = {}  # ip -> [marcas de tiempo de pedidos]

LIMITES = {  # campo: (min, max, tipo)
    "ancho_mm": (10, 230, float),
    "relieve_mm": (0.5, 8, float),
    "filas": (1, 6, int),
    "columnas": (1, 6, int),
    "unidades": (1, 20, int),
}

cola = queue.Queue()
estado_cola = {"actual": None, "pendientes": []}
lock = threading.Lock()


# ---------------- utilidades ----------------
_GZ = {}


def gzip_cache(ruta, data):
    import gzip
    clave = (str(ruta), os.path.getmtime(ruta))
    if clave not in _GZ:
        _GZ[clave] = gzip.compress(data, 6)
    return _GZ[clave]


def buscar_blender():
    env = os.environ.get("BOBMOULDS_BLENDER")
    if env and Path(env).exists():
        return Path(env)
    base = Path.home() / "Downloads" / "MoldboxerBlender" / "Moldboxer Blender"
    for p in [base / "blender.exe", *base.rglob("blender.exe")] if base.exists() else []:
        if p.exists():
            return p
    return None


def cargar_presupuesto():
    spec = importlib.util.spec_from_file_location("presupuesto", AQUI / "presupuesto.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def leer_json(ruta):
    with open(ruta, encoding="utf-8-sig") as f:
        return json.load(f)


def escribir_json(ruta, data):
    tmp = Path(str(ruta) + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp, ruta)


def log(*a):
    print(datetime.now().strftime("%H:%M:%S"), *a, flush=True)


# ---------------- worker (un Blender a la vez) ----------------
def procesar(pid):
    carpeta = PEDIDOS / pid
    job_path = carpeta / "job.json"
    blender = buscar_blender()
    if not blender:
        escribir_json(carpeta / "pedido.json",
                      {"id": pid, "estado": "error", "error": "No se encuentra blender.exe"})
        return
    log("Procesando", pid)
    t = time.time()
    try:
        subprocess.run([str(blender), "--python", str(JOB_PY), "--", str(job_path)],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=900)
    except subprocess.TimeoutExpired:
        escribir_json(carpeta / "pedido.json",
                      {"id": pid, "estado": "error", "error": "Tiempo agotado generando el molde"})
    if not (carpeta / "pedido.json").exists():
        escribir_json(carpeta / "pedido.json",
                      {"id": pid, "estado": "error", "error": "Blender se cerró sin resultado"})
    log("Terminado", pid, f"{time.time() - t:.0f}s")
    # Ecosistema BrainSpark: el molde nuevo aparece en la sala VR de Pastelería 2.0 y en Obsidian
    try:
        sync = AQUI / "sincronizar_ecosistema.py"
        if sync.exists():
            subprocess.Popen([sys.executable, "-B", str(sync), pid], cwd=str(AQUI), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                             creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except OSError as e:
        log("No se pudo sincronizar el ecosistema:", e)


def bucle_worker():
    while True:
        pid = cola.get()
        with lock:
            estado_cola["actual"] = pid
            if pid in estado_cola["pendientes"]:
                estado_cola["pendientes"].remove(pid)
        try:
            procesar(pid)
        except Exception as e:  # no tumbar el servidor
            log("ERROR worker", pid, e)
        finally:
            with lock:
                estado_cola["actual"] = None
            cola.task_done()


# ---------------- lógica de pedidos ----------------
def tipo_molde(d):
    """Tipo de molde de Moldboxer: velas y piezas propias en STL (salvo que se pida bandeja) con caja adaptada;
    bombones, tabletas y jabones diseñados en la web, con bandeja."""
    b = d.get("bombon") or {}
    if d.get("pieza") == "vela":
        return "ADAPTED_BOX"
    if b.get("forma") == "stl":
        return "TRAY_MOLD" if b.get("stl_molde") == "bandeja" else "ADAPTED_BOX"
    return "TRAY_MOLD"


def validar(datos):
    errores, limpio = [], {}
    for campo, (mn, mx, tipo) in LIMITES.items():
        try:
            v = tipo(datos.get(campo))
        except (TypeError, ValueError):
            errores.append(f"{campo} no válido"); continue
        if not (mn <= v <= mx):
            errores.append(f"{campo} debe estar entre {mn} y {mx}")
        limpio[campo] = v
    linea = str(datos.get("linea") or "chocolate")
    if linea not in lineas():
        errores.append("línea de producto no válida")
    limpio["linea"] = linea
    # Tipo de pieza: las velas usan "Silicona · Caja adaptada" de Moldboxer; el resto, bandeja
    pieza = str(datos.get("pieza") or "estandar")
    limpio["pieza"] = pieza if pieza in ("vela", "estandar") else "estandar"
    zona = str(datos.get("zona", "ES-CN"))
    if zona not in ZONAS:
        errores.append("zona no válida")
    limpio["zona"] = zona
    if not datos.get("derechos"):
        errores.append("Debes confirmar que tienes derechos sobre la imagen")
    nombre = str(datos.get("nombre_archivo", "logo.png"))
    ext = Path(nombre).suffix.lower()
    if ext not in EXT_OK:
        errores.append("Formato de imagen no admitido (PNG, JPG, SVG, BMP o WEBP)")
    limpio["ext"] = ".jpg" if ext == ".jpeg" else ext
    try:
        b64 = str(datos.get("imagen_base64", ""))
        if "," in b64[:100]:
            b64 = b64.split(",", 1)[1]
        img = base64.b64decode(b64, validate=True)
    except Exception:
        img = b""
    if not img:
        errores.append("Falta la imagen")
    elif len(img) > MAX_IMAGEN:
        errores.append("La imagen supera 8 MB")
    limpio["imagen"] = img
    # Placa de bombones diseñada en el navegador (STL binario) + vista 3D (JPG), opcionales
    limpio["stl"] = limpio["vista"] = None
    if datos.get("stl_base64"):
        try:
            stl = base64.b64decode(str(datos["stl_base64"]).split(",", 1)[-1], validate=True)
        except Exception:
            stl = b""
        n = int.from_bytes(stl[80:84], "little") if len(stl) >= 84 else -1
        if len(stl) < 134 or len(stl) != 84 + 50 * n or len(stl) > MAX_STL:
            errores.append("El modelo 3D del bombón no es válido")
        limpio["stl"] = stl
        try:
            v = base64.b64decode(str(datos.get("vista_base64", "")).split(",", 1)[-1], validate=True)
            limpio["vista"] = v if v.startswith(b"\xff\xd8\xff") and len(v) < MAX_IMAGEN else None
        except Exception:
            pass
    b = datos.get("bombon")
    limpio["bombon"] = {k: b[k] for k in list(b)[:30] if isinstance(b[k], (int, float, str, bool))} if isinstance(b, dict) else None
    return errores, limpio


INVITADOS_TXT = AQUI / "invitados.txt"
INVITACIONES = AQUI / "invitaciones.json"   # token -> email (se conserva entre reinicios)
_inv = {}


def cargar_invitaciones():
    """Un enlace personal por cada email de invitados.txt. Quitar un email = revocar su enlace."""
    global _inv
    emails = []
    if INVITADOS_TXT.exists():
        for l in INVITADOS_TXT.read_text(encoding="utf-8-sig").splitlines():
            l = l.strip()
            if l and not l.startswith("#") and "@" in l:
                emails.append(l.lower())
    previas = {}
    try:
        previas = leer_json(INVITACIONES)
    except Exception:
        pass
    por_email = {e: t for t, e in previas.items()}
    _inv = {}
    for e in emails:
        _inv[por_email.get(e) or secrets.token_urlsafe(12)] = e
    escribir_json(INVITACIONES, _inv)
    return _inv


def lineas():
    try:
        return leer_json(LINEAS)
    except Exception:
        return {"chocolate": {"nombre": "Chocolate", "ruta": "/cerebro", "alimentario": True}}


def config_demo():
    try:
        c = leer_json(DEMO_CFG)
    except Exception:
        c = {}
    return {"demo": bool(c.get("demo", False)), "max_cola": int(c.get("max_cola", 3)),
            "max_pedidos_hora": int(c.get("max_pedidos_hora", 6)),
            "aviso": str(c.get("aviso", "Demo privada para invitados · precios orientativos · no se cobra nada"))[:200]}


def limitar(ip):
    """Protege tu PC y el servidor de Moldboxer: cola máxima y pedidos por hora por visitante."""
    c = config_demo()
    with lock:
        en_cola = len(estado_cola["pendientes"]) + (1 if estado_cola["actual"] else 0)
    if en_cola >= c["max_cola"]:
        return "Ahora mismo hay varios moldes generándose. Vuelve a intentarlo en unos minutos."
    ahora = time.time()
    marcas = [t for t in _ritmo.get(ip, []) if ahora - t < 3600]
    if len(marcas) >= c["max_pedidos_hora"]:
        return "Has alcanzado el máximo de pruebas por hora en la demo. Inténtalo más tarde."
    marcas.append(ahora); _ritmo[ip] = marcas
    return None


def crear_pedido(datos, ip="local", invitado=""):
    if ip != "local":
        aviso = limitar(ip)
        if aviso:
            return 429, {"ok": False, "errores": [aviso]}
    errores, d = validar(datos)
    if errores:
        return 400, {"ok": False, "errores": errores}
    pid = datetime.now().strftime("%Y%m%d_%H%M%S") + "_" + secrets.token_hex(8)
    carpeta = PEDIDOS / pid
    carpeta.mkdir(parents=True, exist_ok=True)
    img_path = carpeta / ("logo" + d["ext"])
    img_path.write_bytes(d["imagen"])
    stl_path = None
    if d["stl"]:
        stl_path = carpeta / "bombones.stl"
        stl_path.write_bytes(d["stl"])
    if d["vista"]:
        (carpeta / "vista.jpg").write_bytes(d["vista"])
    job = {
        "id": pid, "imagen": str(img_path),
        "ancho_mm": d["ancho_mm"], "relieve_mm": d["relieve_mm"],
        "filas": d["filas"], "columnas": d["columnas"], "separacion_mm": 8,
        "unidades": d["unidades"], "zona": d["zona"], "linea": d.get("linea", "chocolate"),
        "salida": str(carpeta), "precios": str(PRECIOS),
        "origen": "web", "creado": datetime.now().isoformat(timespec="seconds"),
        "demo": config_demo()["demo"], "invitado": invitado,
        "pieza": d.get("pieza", "estandar"),
        "tipo_molde": tipo_molde(d),
    }
    if stl_path:
        job["stl"] = str(stl_path)
        job["separacion_mm"] = 6
    if d["bombon"]:
        job["bombon"] = d["bombon"]
    escribir_json(carpeta / "job.json", job)
    with lock:
        estado_cola["pendientes"].append(pid)
    cola.put(pid)
    log("Nuevo pedido", pid, f"{d['filas']}x{d['columnas']}", d["zona"])
    return 202, {"ok": True, "id": pid}


def estado_pedido(pid, qs):
    carpeta = PEDIDOS / pid
    if not RE_ID.match(pid) or not carpeta.is_dir():
        return 404, {"ok": False, "error": "Pedido no encontrado"}
    ped_path = carpeta / "pedido.json"
    with lock:
        if estado_cola["actual"] == pid:
            return 200, {"ok": True, "id": pid, "estado": "procesando"}
        if pid in estado_cola["pendientes"]:
            pos = estado_cola["pendientes"].index(pid) + (1 if estado_cola["actual"] else 0)
            return 200, {"ok": True, "id": pid, "estado": "en_cola", "por_delante": pos}
    if not ped_path.exists():
        return 200, {"ok": True, "id": pid, "estado": "en_cola", "por_delante": 0}
    ped = leer_json(ped_path)
    if ped.get("estado") != "ok":
        return 200, {"ok": True, "id": pid, "estado": "error",
                     "error": ped.get("error", "No se pudo generar el molde")}
    pres = ped.get("presupuesto")
    unidades, zona = qs.get("unidades", [None])[0], qs.get("zona", [None])[0]
    if unidades or zona:
        try:
            mod = cargar_presupuesto()
            u = int(unidades) if unidades else ped["entrada"].get("unidades", 1)
            z = zona if zona in ZONAS else ped["entrada"].get("zona", "ES-CN")
            u = min(max(u, 1), LIMITES["unidades"][1])
            pres = mod.calcular(ped["volumen_silicona_cm3"], ped["volumen_caja_cm3"],
                                ped["medidas_caja_mm"], leer_json(PRECIOS), u, z,
                                ped["entrada"].get("linea", "chocolate"))
        except Exception as e:
            log("ERROR recalculando", pid, e)
    imagenes = {n.replace(".png", ""): f"/pedidos/{pid}/{n}"
                for n in ("preview_bombon.png", "preview_molde_arriba.png", "preview_molde_abajo.png")
                if (carpeta / n).exists()}
    if (carpeta / "vista.jpg").exists():  # la vista 3D del navegador muestra mejor el bombón
        imagenes["preview_bombon"] = f"/pedidos/{pid}/vista.jpg"
    return 200, {
        "ok": True, "id": pid, "estado": "ok",
        "cavidades": ped.get("cavidades"),
        "medidas_molde_mm": ped.get("medidas_molde_mm"),
        "medidas_caja_mm": ped.get("medidas_caja_mm"),
        "presupuesto": pres, "imagenes": imagenes,
        "solicitado": (carpeta / "solicitud.json").exists(),
    }


def _impresora(d):
    if not isinstance(d, dict):
        return None
    cama = d.get("cama_mm")
    cama = [float(v) for v in cama[:3] if isinstance(v, (int, float))] if isinstance(cama, list) else None
    return {"modelo": str(d.get("modelo", ""))[:80], "cama_mm": cama,
            "cabe": d.get("cabe") if isinstance(d.get("cabe"), bool) else None}


def solicitar(pid, datos, invitado=""):
    carpeta = PEDIDOS / pid
    if not RE_ID.match(pid) or not (carpeta / "pedido.json").exists():
        return 404, {"ok": False, "error": "Pedido no encontrado"}
    nombre = str(datos.get("nombre", "")).strip()[:120]
    email = str(datos.get("email", "")).strip()[:160]
    telefono = str(datos.get("telefono", "")).strip()[:40]
    notas = str(datos.get("notas", "")).strip()[:2000]
    if not nombre or not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
        return 400, {"ok": False, "errores": ["Indica tu nombre y un email válido"]}
    unidades = datos.get("unidades")
    zona = datos.get("zona") if datos.get("zona") in ZONAS else None
    sol = {
        "id": pid, "nombre": nombre, "email": email, "telefono": telefono, "notas": notas,
        "modalidad": "digital" if datos.get("modalidad") == "digital" else "fisico",
        "impresora": _impresora(datos.get("impresora")),
        "unidades": unidades, "zona": zona, "total_mostrado_eur": datos.get("total_eur"),
        "fecha": datetime.now().isoformat(timespec="seconds"), "estado": "pendiente_revision",
        "demo": config_demo()["demo"], "invitado": invitado,
    }
    escribir_json(carpeta / "solicitud.json", sol)
    log("SOLICITUD", pid, nombre, email)
    correo.avisar_solicitud(carpeta, sol, log)
    return 200, {"ok": True}


TIPOS_CONSULTA = {"vela": "Vela con forma o figura 3D", "tarta": "Tarta, entremet o postre de restaurante",
                  "hielo": "Hielo con logo para cócteles", "galleta": "Sello o cortador para galletas y fondant",
                  "jabon_especial": "Jabón o bomba de baño especial", "resina_yeso": "Resina, yeso o cerámica", "otro": "Otro"}
EXT_REF = {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "application/pdf": ".pdf",
           "model/stl": ".stl", "application/sla": ".stl", "application/vnd.ms-pki.stl": ".stl", "application/octet-stream": ".bin"}
_ritmo_consultas = {}


def consulta(datos, ip, invitado=""):
    """Consulta de otro tipo de molde (velas, tartas, hielo…): se guarda en pedidos/_consultas y se avisa por email."""
    ahora = time.time()
    marcas = [t for t in _ritmo_consultas.get(ip, []) if ahora - t < 3600]
    if len(marcas) >= 5:
        return 429, {"ok": False, "errores": ["Has enviado varias consultas seguidas. Inténtalo dentro de un rato."]}
    tipo = datos.get("tipo")
    desc = str(datos.get("descripcion", "")).strip()[:3000]
    nombre = str(datos.get("nombre", "")).strip()[:120]
    email = str(datos.get("email", "")).strip()[:160]
    errs = []
    if tipo not in TIPOS_CONSULTA: errs.append("Elige el tipo de molde que necesitas.")
    if len(desc) < 10: errs.append("Cuéntanos tu idea en unas palabras.")
    if not nombre or not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email): errs.append("Indica tu nombre y un email válido.")
    if errs:
        return 400, {"ok": False, "errores": errs}
    cid = datetime.now().strftime("%Y%m%d_%H%M%S") + "_" + secrets.token_hex(3)
    carpeta = PEDIDOS / "_consultas" / cid
    carpeta.mkdir(parents=True, exist_ok=True)
    ref = None
    b64 = datos.get("referencia_base64")
    if isinstance(b64, str) and b64.startswith("data:") and "," in b64:
        cab, cuerpo = b64.split(",", 1)
        mime = cab[5:].split(";")[0].lower()
        try:
            crudo = base64.b64decode(cuerpo, validate=False)
        except Exception:
            crudo = b""
        if 0 < len(crudo) <= MAX_IMAGEN:
            nombre_ref = re.sub(r"[^A-Za-z0-9_.-]", "_", str(datos.get("referencia_nombre") or "referencia"))[:80]
            ext = Path(nombre_ref).suffix.lower() if Path(nombre_ref).suffix.lower() in (".png", ".jpg", ".jpeg", ".webp", ".pdf", ".stl") else EXT_REF.get(mime, ".bin")
            ref = "referencia" + ext
            (carpeta / ref).write_bytes(crudo)
    cantidad = datos.get("cantidad")
    c = {"id": cid, "tipo": tipo, "tipo_texto": TIPOS_CONSULTA[tipo], "descripcion": desc,
         "medidas": str(datos.get("medidas", "")).strip()[:120],
         "cantidad": int(cantidad) if isinstance(cantidad, (int, float)) and 0 < cantidad <= 500 else None,
         "nombre": nombre, "email": email, "referencia": ref, "linea": str(datos.get("linea", ""))[:20],
         "fecha": datetime.now().isoformat(timespec="seconds"), "estado": "pendiente",
         "demo": config_demo()["demo"], "invitado": invitado}
    escribir_json(carpeta / "consulta.json", c)
    marcas.append(ahora); _ritmo_consultas[ip] = marcas
    log("CONSULTA", cid, c["tipo"], nombre, email)
    correo.avisar_consulta(carpeta, c, log)
    return 200, {"ok": True, "id": cid}


# ---------------- HTTP ----------------
class Handler(BaseHTTPRequestHandler):
    server_version = "Bobmoulds/1.0"

    def log_message(self, fmt, *args):  # silencioso: ya registramos lo importante
        pass

    def _json(self, code, data):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self._enviar(body)

    def _remoto(self):
        """Peticiones que llegan por el túnel de Cloudflare (las locales no llevan esta cabecera)."""
        return bool(self.headers.get("CF-Connecting-IP"))

    def _invitado(self):
        """Invitación por cookie o, si el navegador la bloquea, por ?i=… en la dirección."""
        if not self._remoto():
            return "local"
        for trozo in (self.headers.get("Cookie") or "").split(";"):
            k, _, v = trozo.strip().partition("=")
            if k == "bm_inv" and v in _inv:
                return _inv[v]
        t = (parse_qs(urlparse(self.path).query).get("i") or [""])[0]
        return _inv.get(t)

    def _sin_invitacion(self):
        html = ("<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'>"
                "<title>Bobmoulds · demo privada</title><body style='font:16px Inter,system-ui,sans-serif;"
                "background:#f6ece3;color:#1f1813;display:grid;place-items:center;min-height:100vh;margin:0'>"
                "<div style='max-width:420px;padding:32px;text-align:center'><h1 style='font-size:26px'>Bobmoulds</h1>"
                "<p>Esta demo es solo por invitación.</p><p style='color:#6b5a4c'>Abre el enlace personal que te "
                "enviamos por email. Si no lo tienes, pídeselo a quien te invitó.</p></div>").encode("utf-8")
        self.send_response(403)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(html)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(html)

    def _archivo(self, ruta, tipo):
        try:
            data = Path(ruta).read_bytes()
        except OSError:
            return self._json(404, {"ok": False, "error": "No encontrado"})
        gz = False
        # Texto grande (three.module.js pesa 1,3 MB): comprimido llega entero y mucho más rápido
        if len(data) > 20_000 and ("javascript" in tipo or "html" in tipo) and "gzip" in (self.headers.get("Accept-Encoding") or ""):
            data, gz = gzip_cache(ruta, data), True
        self.send_response(200)
        self.send_header("Content-Type", tipo)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        if gz:
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
        self.end_headers()
        self._enviar(data)

    def _enviar(self, data):
        for i in range(0, len(data), 64 * 1024):  # en trozos: algunos equipos Windows cortan envíos grandes
            self.wfile.write(data[i:i + 64 * 1024])
        try:
            self.wfile.flush()
        except Exception:
            pass

    def _leer_body(self):
        n = int(self.headers.get("Content-Length") or 0)
        if n <= 0 or n > MAX_BODY:
            return None
        try:
            return json.loads(self.rfile.read(n).decode("utf-8"))
        except Exception:
            return None

    def do_GET(self):
        u = urlparse(self.path)
        partes = [p for p in u.path.split("/") if p]
        if len(partes) == 2 and partes[0] == "i":
            if partes[1] not in _inv:
                return self._sin_invitacion()
            log("Invitado entra:", _inv[partes[1]])
            self.send_response(302)
            self.send_header("Set-Cookie", f"bm_inv={partes[1]}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax")
            self.send_header("Location", f"/cerebro?i={partes[1]}")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            return
        estatico = (len(partes) == 1 and Path(partes[0]).suffix.lower() in TIPOS_WEB
                    and Path(partes[0]).suffix.lower() != ".html")
        if not estatico and self._invitado() is None:
            if partes[:1] == ["api"]:
                return self._json(403, {"ok": False, "error": "Demo solo por invitación"})
            return self._sin_invitacion()
        if u.path in ("/", "/index.html"):
            return self._archivo(WEB / "index.html", "text/html; charset=utf-8")
        if u.path in ("/cerebro", "/cerebro.html") or any(u.path == l.get("ruta") for l in lineas().values()):
            return self._archivo(WEB / "cerebro.html", "text/html; charset=utf-8")
        if len(partes) == 1 and re.fullmatch(r"[A-Za-z0-9_.-]+", partes[0]) and (WEB / partes[0]).is_file():
            tipo = TIPOS_WEB.get(Path(partes[0]).suffix.lower())
            if tipo:
                return self._archivo(WEB / partes[0], tipo)
        if len(partes) == 3 and partes[:2] == ["api", "pedido"]:
            return self._json(*estado_pedido(partes[2], parse_qs(u.query)))
        if len(partes) == 3 and partes[0] == "pedidos" and RE_ID.match(partes[1]) \
                and partes[2] in PREVIEWS:
            tipos = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
                     ".svg": "image/svg+xml", ".bmp": "image/bmp", ".webp": "image/webp"}
            return self._archivo(PEDIDOS / partes[1] / partes[2],
                                 tipos.get(Path(partes[2]).suffix, "application/octet-stream"))
        if u.path == "/api/config":
            c = config_demo()
            return self._json(200, {"ok": True, "demo": c["demo"], "aviso": c["aviso"], "lineas": lineas()})
        if u.path == "/api/salud":
            return self._json(200, {"ok": True, "blender": bool(buscar_blender()),
                                    "en_cola": len(estado_cola["pendientes"])})
        return self._json(404, {"ok": False, "error": "No encontrado"})

    def do_POST(self):
        u = urlparse(self.path)
        partes = [p for p in u.path.split("/") if p]
        datos = self._leer_body()
        if datos is None:
            return self._json(400, {"ok": False, "errores": ["Petición no válida o demasiado grande"]})
        invitado = self._invitado()
        if invitado is None:
            return self._json(403, {"ok": False, "errores": ["Esta demo es solo por invitación: abre tu enlace personal."]})
        ip = self.headers.get("CF-Connecting-IP") or "local"
        if partes == ["api", "pedido"]:
            return self._json(*crear_pedido(datos, ip, invitado))
        if partes == ["api", "consulta"]:
            return self._json(*consulta(datos, ip, invitado))
        if len(partes) == 4 and partes[:2] == ["api", "pedido"] and partes[3] == "solicitar":
            return self._json(*solicitar(partes[2], datos, invitado))
        return self._json(404, {"ok": False, "error": "No encontrado"})


def main():
    PEDIDOS.mkdir(exist_ok=True)
    bl = buscar_blender()
    print("=" * 60)
    print(" Bobmoulds - servidor web (v6: clásica + cerebro + demo por invitación)")
    print(f" Web:      http://localhost:{PUERTO}")
    print(f" Blender:  {bl if bl else 'NO ENCONTRADO (revisa BOBMOULDS_BLENDER)'}")
    print(f" Pedidos:  {PEDIDOS}")
    print(f" Modo demo: {'SÍ' if config_demo()['demo'] else 'no'} (demo.json)")
    print(" Ctrl+C para parar")
    print("=" * 60, flush=True)
    print(f" Avisos email: {'SÍ -> ' + correo.config()['aviso_a'] if correo.configurado() else 'no (rellena correo.json)'}")
    print(f" Invitados: {len(cargar_invitaciones())} (invitados.txt -> invitaciones.json)")
    threading.Thread(target=bucle_worker, daemon=True).start()
    srv = ThreadingHTTPServer(("127.0.0.1", PUERTO), Handler)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        print("\nParado.")


if __name__ == "__main__":
    main()
