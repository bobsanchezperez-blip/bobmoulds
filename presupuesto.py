"""Presupuesto Bobmoulds.

Lo usa mbx_job.py (dentro de Blender) y también se puede ejecutar solo para
recalcular un pedido ya generado, sin volver a abrir Blender:
    python presupuesto.py ruta\\pedido.json [unidades] [zona]
Zonas: ES, EU1, EU2, AM, AS-OC, AF
"""
import json
import os
import sys

ZONAS = {"ES-CN": "Canarias", "ES-PEN": "España peninsular", "ES-BAL": "Baleares", "ES-CM": "Ceuta y Melilla",
         "ES": "España", "EU1": "UE zona 1", "EU2": "Europa zona 2",
         "AM": "América", "AS-OC": "Asia y Oceanía", "AF": "África"}


def _envio(P, zona, peso_g):
    tabla = (P.get("envio") or {}).get(zona) or []
    for tramo in sorted(tabla, key=lambda t: t["hasta_g"]):
        if peso_g <= tramo["hasta_g"]:
            return tramo["eur"]
    return None


def calcular(v_sil_cm3, v_caja_cm3, dims_caja, P, unidades=1, zona="ES-CN", linea="chocolate"):
    # Cada línea puede cambiar precios (p. ej. silicona de estaño para jabón y vela) en precios.json → "lineas"
    ajustes = {k: v for k, v in (P.get("lineas", {}).get(linea) or {}).items() if v is not None and not k.startswith("_")}
    sil_pendiente = linea != "chocolate" and "silicona_eur_kg" not in ajustes
    P = {**P, **ajustes}
    unidades = max(int(unidades), 1)
    h = P["tarifa_hora_eur"]

    # Diseño / puesta en marcha: una vez por diseño (revisión + caja impresa)
    g_fil = v_caja_cm3 * P["densidad_filamento_g_cm3"] * P["factor_relleno_caja"]
    c_fil = g_fil / 1000 * P["filamento_eur_kg"]
    h_maq = g_fil / P["gramos_por_hora_impresion"]
    c_maq = h_maq * P["coste_hora_maquina_eur"]
    coste_diseno = P["horas_diseno"] * h + c_fil + c_maq

    # Cada molde: mano de obra + embalaje (la silicona se cobra aparte)
    g_sil = v_sil_cm3 * P["densidad_silicona_g_cm3"] * (1 + P["merma_silicona"])
    c_sil = g_sil / 1000 * P["silicona_eur_kg"]
    coste_molde = (P["horas_por_molde"] * h + P["embalaje_eur"]) * (1 + P["merma_fallos"])

    m = 1 + P["margen_beneficio"]
    precio_diseno = max(coste_diseno * m, P["precio_minimo_diseno_eur"])
    precio_trabajo_molde = coste_molde * m
    # Silicona: se cobra al factor indicado sobre su coste (2.0 = 200 %) y se suma
    precio_silicona = c_sil * P.get("factor_precio_silicona", 2.0)
    # Mínimo sobre el precio total de cada molde (trabajo + silicona)
    precio_molde = max(precio_trabajo_molde + precio_silicona, P["precio_minimo_molde_eur"])

    peso = g_sil * unidades + P["peso_embalaje_g"]
    envio = _envio(P, zona, peso)

    avisos = []
    if sil_pendiente:
        avisos.append("Precio orientativo: la silicona de este molde se confirma al revisar tu pedido.")
    if envio is None:
        avisos.append(f"Envío a {ZONAS.get(zona, zona)} ({peso:.0f} g) sin tarifa en "
                      f"precios.json: calcular aparte")
    lim = P["limite_impresora_mm"]
    if dims_caja[0] > lim or dims_caja[1] > lim:
        avisos.append(f"Caja {dims_caja[0]}x{dims_caja[1]} mm supera la impresora ({lim} mm)")

    subtotal = precio_diseno + precio_molde * unidades + (envio or 0)
    comision = subtotal * P["comision_pago_pct"] + P["comision_pago_fija_eur"]
    total = subtotal + comision

    # Solo el diseño: archivos STL para que el cliente imprima y cuele él mismo (sin materiales ni envío)
    precio_digital = P.get("precio_solo_diseno_eur", 30.0)
    comision_digital = precio_digital * P["comision_pago_pct"] + P["comision_pago_fija_eur"]

    return {
        "solo_diseno": {
            "precio_eur": round(precio_digital, 2),
            "comision_pago_eur": round(comision_digital, 2),
            "total_eur": round(precio_digital + comision_digital, 2),
            "coste_tiempo_eur": round(P.get("horas_solo_diseno", 0.75) * h, 2),
        },
        "unidades": unidades,
        "zona": zona,
        "precio_diseno_eur": round(precio_diseno, 2),
        "precio_molde_eur": round(precio_molde, 2),
        "precio_trabajo_molde_eur": round(precio_trabajo_molde, 2),
        "precio_silicona_eur": round(precio_silicona, 2),
        "moldes_eur": round(precio_molde * unidades, 2),
        "envio_eur": envio,
        "comision_pago_eur": round(comision, 2),
        "total_eur": round(total, 2),
        "total_es_provisional": envio is None,
        "peso_paquete_g": round(peso),
        "desglose": {
            "silicona_g_por_molde": round(g_sil, 1),
            "coste_silicona_eur": round(c_sil, 2),
            "filamento_caja_g": round(g_fil, 1),
            "coste_filamento_eur": round(c_fil, 2),
            "horas_impresion": round(h_maq, 1),
            "coste_maquina_eur": round(c_maq, 2),
            "coste_diseno_eur": round(coste_diseno, 2),
            "coste_trabajo_molde_eur": round(coste_molde, 2),
            "tarifa_hora_eur": h,
        },
        "avisos": avisos,
        "linea": linea,
    }


if __name__ == "__main__":
    ruta = sys.argv[1]
    ped = json.load(open(ruta, encoding="utf-8-sig"))
    ent = ped["entrada"]
    P = json.load(open(ent["precios"], encoding="utf-8-sig"))
    unidades = int(sys.argv[2]) if len(sys.argv) > 2 else ent.get("unidades", 1)
    zona = sys.argv[3] if len(sys.argv) > 3 else ent.get("zona", "ES-CN")
    ped["presupuesto"] = calcular(ped["volumen_silicona_cm3"], ped["volumen_caja_cm3"],
                                  ped["medidas_caja_mm"], P, unidades, zona)
    json.dump(ped, open(ruta, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    print(json.dumps(ped["presupuesto"], ensure_ascii=False, indent=2))
