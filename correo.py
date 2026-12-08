"""Avisos por email de Bobmoulds (Gmail con contraseña de aplicación).

Configuración en correo.json (junto a este archivo):
  usuario             cuenta Gmail que envía (p. ej. bobsanchezperez@gmail.com)
  contrasena_app      contraseña de aplicación de 16 letras (myaccount.google.com/apppasswords)
  aviso_a             a quién llega el aviso de cada solicitud (normalmente tú)
  remitente_nombre    nombre que verá el cliente ("Bobmoulds")
  confirmar_cliente   true = el cliente recibe confirmación con su referencia

Probar:  python correo.py      (envía un correo de prueba a aviso_a)
"""
import json
import smtplib
import ssl
import threading
from email.message import EmailMessage
from email.utils import formataddr
from pathlib import Path

AQUI = Path(__file__).resolve().parent
CFG = AQUI / "correo.json"
DEFECTO = {"usuario": "", "contrasena_app": "", "aviso_a": "", "remitente_nombre": "Bobmoulds",
           "confirmar_cliente": True}


def config():
    c = dict(DEFECTO)
    try:
        c.update(json.loads(CFG.read_text(encoding="utf-8-sig")))
    except Exception:
        pass
    c["contrasena_app"] = str(c.get("contrasena_app", "")).replace(" ", "")
    return c


def configurado():
    c = config()
    return bool(c["usuario"] and c["contrasena_app"] and c["aviso_a"])


def _enviar(msg, c):
    with smtplib.SMTP_SSL("smtp.gmail.com", 465, context=ssl.create_default_context(), timeout=30) as s:
        s.login(c["usuario"], c["contrasena_app"])
        s.send_message(msg)


def _adjuntar(msg, carpeta, nombres):
    for n in nombres:
        p = carpeta / n
        if p.is_file() and p.stat().st_size < 5 * 1024 * 1024:
            sub = "png" if p.suffix == ".png" else "jpeg"
            msg.add_attachment(p.read_bytes(), maintype="image", subtype=sub, filename=n)


def _eur(x):
    try:
        return f"{float(x):.2f} €".replace(".", ",")
    except (TypeError, ValueError):
        return "—"


def _textos(sol, ped, carpeta):
    digital = sol.get("modalidad") == "digital"
    modalidad = "Solo el diseño (archivos STL)" if digital else "Molde de silicona fabricado"
    imp = sol.get("impresora") or {}
    impresora = ""
    if digital and imp:
        cama = imp.get("cama_mm") or []
        cama = " × ".join(f"{float(x):g}" for x in cama[:2]) if cama else "?"
        impresora = f"Impresora: {imp.get('modelo', '?')} · cama {cama} mm · " \
                    f"{'la caja cabe' if imp.get('cabe') else 'OJO: la caja NO cabe'}\n"
    m = ped.get("medidas_molde_mm") or []
    medidas = f"{m[0]} × {m[1]} mm" if len(m) >= 2 else "—"
    linea = (ped.get("entrada") or {}).get("linea", "chocolate")
    resumen = (f"Referencia: {sol['id']}\n"
               + (f"Línea: {'Jabón y vela' if linea == 'jabon' else linea}\n" if linea != "chocolate" else "") +
               f"Modalidad: {modalidad}\n{impresora}"
               f"Cavidades: {ped.get('cavidades', '—')} · molde {medidas}\n"
               f"Unidades: {sol.get('unidades') or 1} · envío: {sol.get('zona') or '—'}\n"
               f"Total mostrado: {_eur(sol.get('total_mostrado_eur'))}\n")
    aviso = ("Nueva solicitud en Bobmoulds" + (" (DEMO)" if sol.get("demo") else "") + "\n\n"
             f"Cliente: {sol['nombre']}\nEmail: {sol['email']}\nTeléfono: {sol.get('telefono') or '—'}\n"
             + (f"Invitado de la demo: {sol['invitado']}\n" if sol.get("invitado") and sol["invitado"] != "local" else "")
             + f"\n{resumen}\nNotas del cliente:\n{sol.get('notas') or '—'}\n\n"
             f"Carpeta del pedido:\n{carpeta}\n")
    cliente = (f"Hola {sol['nombre']}:\n\n"
               "Hemos recibido tu solicitud en Bobmoulds. Gracias por confiar en nosotros.\n\n"
               f"{resumen}\n"
               + ("Revisamos tu diseño y te enviamos los archivos STL listos para imprimir en tu impresora."
                  if digital else
                  "Revisamos tu diseño y te escribimos con la confirmación del precio final y el plazo de fabricación.")
               + "\nSi quieres cambiar algo, responde a este correo indicando tu referencia.\n\n"
               + ("Esto es una demo privada: no se ha hecho ningún cargo.\n\n" if sol.get("demo") else "")
               + "Un saludo,\nBobmoulds\n")
    return aviso, cliente


def avisar_solicitud(carpeta, sol, log=print):
    """Envía (en segundo plano) el aviso a ti y la confirmación al cliente. Nunca rompe la web."""
    def trabajo():
        c = config()
        if not (c["usuario"] and c["contrasena_app"] and c["aviso_a"]):
            log("Correo sin configurar (correo.json): no se envían avisos")
            return
        try:
            ped = json.loads((carpeta / "pedido.json").read_text(encoding="utf-8"))
        except Exception:
            ped = {}
        aviso, cliente = _textos(sol, ped, carpeta)
        remitente = formataddr((c["remitente_nombre"], c["usuario"]))
        try:
            m = EmailMessage()
            m["Subject"] = f"{'[DEMO] ' if sol.get('demo') else ''}Nueva solicitud · {sol['nombre']} · {_eur(sol.get('total_mostrado_eur'))}"
            m["From"], m["To"], m["Reply-To"] = remitente, c["aviso_a"], sol["email"]
            m.set_content(aviso)
            _adjuntar(m, carpeta, ["preview_bombon.png", "preview_molde_abajo.png", "vista.jpg"])
            _enviar(m, c)
            log("Aviso enviado a", c["aviso_a"])
        except Exception as e:
            log("ERROR enviando aviso:", e)
        if c.get("confirmar_cliente"):
            try:
                m = EmailMessage()
                m["Subject"] = f"Bobmoulds · hemos recibido tu solicitud ({sol['id']})"
                m["From"], m["To"], m["Reply-To"] = remitente, sol["email"], c["aviso_a"]
                m.set_content(cliente)
                _adjuntar(m, carpeta, ["preview_bombon.png", "preview_molde_abajo.png"])
                _enviar(m, c)
                log("Confirmación enviada a", sol["email"])
            except Exception as e:
                log("ERROR enviando confirmación:", e)
    threading.Thread(target=trabajo, daemon=True).start()


def avisar_consulta(carpeta, con, log=print):
    """Consulta de otro tipo de molde: aviso a ti (con la referencia adjunta) y copia al cliente."""
    def trabajo():
        c = config()
        if not (c["usuario"] and c["contrasena_app"] and c["aviso_a"]):
            log("Correo sin configurar (correo.json): no se envían avisos")
            return
        remitente = formataddr((c["remitente_nombre"], c["usuario"]))
        lineas = [f"Tipo: {con['tipo_texto']}", f"Medidas: {con.get('medidas') or '—'}",
                  f"Moldes: {con.get('cantidad') or '—'}", "", "Idea:", con["descripcion"], "",
                  f"Nombre: {con['nombre']}", f"Email: {con['email']}", f"Referencia: {con.get('referencia') or 'ninguna'}",
                  f"Carpeta: {carpeta}", f"Invitado: {con.get('invitado') or '—'}"]
        try:
            m = EmailMessage()
            m["Subject"] = f"{'[DEMO] ' if con.get('demo') else ''}Consulta de molde · {con['tipo_texto']} · {con['nombre']}"
            m["From"], m["To"], m["Reply-To"] = remitente, c["aviso_a"], con["email"]
            m.set_content("Nueva consulta de otro tipo de molde\n\n" + "\n".join(lineas))
            ref = con.get("referencia")
            p = carpeta / ref if ref else None
            if p and p.is_file() and p.stat().st_size < 8 * 1024 * 1024:
                tipos = {".png": ("image", "png"), ".jpg": ("image", "jpeg"), ".jpeg": ("image", "jpeg"), ".webp": ("image", "webp"),
                         ".pdf": ("application", "pdf"), ".stl": ("model", "stl")}
                mt, st = tipos.get(p.suffix.lower(), ("application", "octet-stream"))
                m.add_attachment(p.read_bytes(), maintype=mt, subtype=st, filename=p.name)
            _enviar(m, c)
            log("Aviso de consulta enviado a", c["aviso_a"])
        except Exception as e:
            log("ERROR enviando aviso de consulta:", e)
        if c.get("confirmar_cliente"):
            try:
                m = EmailMessage()
                m["Subject"] = f"Bobmoulds · hemos recibido tu consulta ({con['id']})"
                m["From"], m["To"], m["Reply-To"] = remitente, con["email"], c["aviso_a"]
                m.set_content(f"Hola, {con['nombre']}:\n\nHemos recibido tu consulta sobre: {con['tipo_texto']}.\n"
                              f"La revisamos y te escribimos con una propuesta y un precio.\n\nLo que nos has contado:\n{con['descripcion']}\n\n"
                              f"Referencia de tu consulta: {con['id']}\n\nUn saludo,\nBobmoulds")
                _enviar(m, c)
                log("Copia de consulta enviada a", con["email"])
            except Exception as e:
                log("ERROR enviando copia de consulta:", e)
    threading.Thread(target=trabajo, daemon=True).start()


if __name__ == "__main__":
    c = config()
    if not configurado():
        print("Falta configurar correo.json (usuario, contrasena_app, aviso_a).")
        raise SystemExit(1)
    m = EmailMessage()
    m["Subject"] = "Bobmoulds · correo de prueba"
    m["From"], m["To"] = formataddr((c["remitente_nombre"], c["usuario"])), c["aviso_a"]
    m.set_content("Si lees esto, los avisos de Bobmoulds funcionan.")
    try:
        _enviar(m, c)
        print("OK: correo de prueba enviado a", c["aviso_a"])
    except smtplib.SMTPAuthenticationError:
        print("Gmail ha rechazado el usuario o la contraseña de aplicación. Revisa correo.json.")
        raise SystemExit(1)
