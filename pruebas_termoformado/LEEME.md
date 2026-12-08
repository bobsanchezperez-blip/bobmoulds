# Pruebas de termoformado (Vaquform DT2) · Bobmoulds

Positivos para imprimir y termoformar encima, para comparar con el molde de silicona.
Bombón de origen: pedido de la demo `20261130_125242_401811adbd054c68` (cuadrado 30 × 30 mm, alto 9,5 mm, relieve 1,5 mm, desmoldeo 8°).

## Archivos

| Archivo | Qué es | Medidas |
| --- | --- | --- |
| `A_bandeja_2x3_sin_agujeros.stl` | 6 bombones sobre placa de 3 mm, sin agujeros | 130,6 × 92,4 × 12,5 mm |
| `B_bandeja_2x3_con_agujeros.stl` | Igual, con agujeros de vacío de 1,2 mm: 4 alrededor de cada bombón y 6 en la cara, en el fondo junto al relieve | 130,6 × 92,4 × 12,5 mm |
| `C_prueba_rapida_1_bombon_con_agujeros.stl` | 1 bombón con agujeros, para afinar tiempos con poca lámina | 54,2 × 54,2 × 12,5 mm |
| `A_…_borde2mm.stl`, `B_…_borde2mm.stl`, `C_…_borde2mm.stl` | Las mismas tres piezas con el **borde superior redondeado 2 mm** (arista entre cara y laterales) | Mismas medidas |
| `bombon_origen_borde2mm.stl` | El bombón con el borde redondeado, generado con el motor de la web | 30,2 × 30,2 × 9,5 mm |
| `perfil_borde.png` | Corte del canto: arista viva frente a redondeo de 2 mm | — |
| `bombon_origen.stl` | El bombón de la web del que salen los tres | 30 × 30 × 9,5 mm |
| `generar.py` | Script que crea los positivos (cambia `SEP`, `MARGEN`, `PLACA`, `D`, `FILAS`, `COLS`) | — |
| `vista_positivos.png` | Vista desde arriba de A y B | — |

Todos son mallas cerradas, con la placa apoyada en z = 0 y la cara del logo hacia arriba. El chocolate copia el positivo tal cual: no hay que invertir nada.

## Impresión

- Imprímelos en **PLA y en PETG** para ver cuál aguanta el calor de la lámina (VFlex se forma a 105 °C) sin deformarse.
- Capa fina (0,12 mm) para que el relieve salga limpio. Sin soportes.
- Si los agujeros de 1,2 mm se cierran al imprimir, repásalos con una broca de 1 mm.

## Prueba

1. Láminas: VFlex 1 mm, VFlex 1,5 mm y PETG.
   Compara también arista viva y borde redondeado: el redondeo reparte mejor el estiramiento de la lámina en el canto.
2. Primero C para ajustar el perfil de calor; luego A y B con la misma lámina.
3. Anota en cada molde:
   - [ ] detalle del logo (A frente a B: ¿ayudan los agujeros?)
   - [ ] desmoldeo y brillo del chocolate
   - [ ] tiradas que aguanta antes de deformarse o rajarse
   - [ ] tiempo total y coste de lámina frente al molde de silicona
   - [ ] si el positivo se deformó (PLA / PETG)
4. Antes de vender: certificados de contacto con alimentos de VFlex válidos para la UE (pedirlos a Vaquform).

## Regenerar con otro bombón

Sustituye `bombon.stl` por el `bombones.stl` de cualquier pedido (carpeta `pedidos/<id>/`) y ejecuta `python generar.py <bombon.stl> <sufijo>` (necesita `trimesh`, `manifold3d`, `scipy` y `rtree`).
