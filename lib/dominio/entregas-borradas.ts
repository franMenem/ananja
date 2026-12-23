/**
 * "Entregas eliminadas o corregidas" (0096): de la foto guardada en
 * `entregas_borradas` a los dos renglones que se muestran. Las fotos son
 * `jsonb`: lo que no tenga la forma esperada se muestra sin detalle.
 */

import { textoBotellas } from "@/lib/dominio/corregir-entrega";
import { fechaDeTabla, formatDiaMesHora } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";

export interface FotoEntrega {
  id: string;
  accion: string;
  tipo: string;
  fecha: string;
  fecha_despues: string | null;
  items: unknown;
  items_despues: unknown;
  borrada_por: string | null;
  borrada_at: string;
}

export interface EntregaBorradaVista {
  id: string;
  /** "1 oct · Entrega · 3 × Botella 500 ml" */
  titulo: string;
  /** "Corregida por Fulana el …: 3 → 2 botellas" */
  detalle: string;
}

type Item = { id: string | null; productoId: string; loteId: string; cantidad: number; cobrado: number | null };

/** `null` si la foto no se entiende. */
function leerItems(crudo: unknown): Item[] | null {
  if (!Array.isArray(crudo) || crudo.length === 0) return null;
  const items: Item[] = [];
  for (const it of crudo) {
    const o = (it ?? {}) as Record<string, unknown>;
    if (typeof o.producto_id !== "string" || typeof o.cantidad !== "number") return null;
    items.push({
      id: typeof o.item_id === "string" ? o.item_id : null,
      productoId: o.producto_id,
      loteId: typeof o.lote_id === "string" ? o.lote_id : "",
      cantidad: o.cantidad,
      cobrado: typeof o.costo_ananja_unitario_centavos === "number" ? o.costo_ananja_unitario_centavos : null,
    });
  }
  return items;
}

/** "le cobrás $5.400 → $6.000", de los renglones que siguen siendo el mismo
 * tamaño y pedido. Con más de un tamaño dice de cuál. */
function cambiosDePrecio(antes: Item[], despues: Item[], nombres: ReadonlyMap<string, string>): string[] {
  const variosTamanos = new Set(antes.map((i) => i.productoId)).size > 1;
  const textos = antes.flatMap((a) => {
    const d = despues.find((x) => x.id !== null && x.id === a.id);
    if (!d || d.productoId !== a.productoId || d.loteId !== a.loteId) return [];
    if (d.cobrado === null || d.cobrado === a.cobrado) return [];
    const de = variosTamanos ? ` ${nombres.get(a.productoId) ?? "un tamaño"}` : "";
    const viejo = a.cobrado === null ? "sin precio" : formatCentavos(a.cobrado);
    return [`le cobrás${de} ${viejo} → ${formatCentavos(d.cobrado)}`];
  });
  return [...new Set(textos)];
}

export function armarEntregasBorradas(
  fotos: readonly FotoEntrega[],
  contexto: {
    nombrePorProducto: ReadonlyMap<string, string>;
    nombrePorVendedor: ReadonlyMap<string, string>;
    hoy: string;
  },
): EntregaBorradaVista[] {
  const { nombrePorProducto, nombrePorVendedor, hoy } = contexto;
  const describir = (items: Item[]) =>
    textoBotellas(items.map((i) => ({ cantidad: i.cantidad, nombre: nombrePorProducto.get(i.productoId) ?? null })));
  const total = (items: Item[]) => items.reduce((acc, i) => acc + i.cantidad, 0);
  const huella = (items: Item[]) =>
    items.map((i) => `${i.productoId}|${i.loteId}|${i.cantidad}`).sort().join(",");

  return fotos.map((f) => {
    const antes = leerItems(f.items);
    const titulo = [
      fechaDeTabla(f.fecha, hoy),
      f.tipo === "devolucion" ? "Devolución" : "Entrega",
      ...(antes ? [describir(antes)] : []),
    ].join(" · ");

    const quien = f.borrada_por ? (nombrePorVendedor.get(f.borrada_por) ?? "alguien") : "alguien fuera de la app";
    const corregida = f.accion === "corregida";
    let detalle = `${corregida ? "Corregida" : "Eliminada"} por ${quien} el ${formatDiaMesHora(f.borrada_at)}`;

    if (corregida) {
      const cambios: string[] = [];
      const despues = leerItems(f.items_despues);
      if (antes && despues && huella(antes) !== huella(despues)) {
        if (total(antes) !== total(despues)) cambios.push(`${total(antes)} → ${total(despues)} botellas`);
        else if (describir(antes) !== describir(despues)) cambios.push(`ahora ${describir(despues)}`);
        else cambios.push("cambió de pedido");
      }
      if (antes && despues) cambios.push(...cambiosDePrecio(antes, despues, nombrePorProducto));
      if (f.fecha_despues && f.fecha_despues !== f.fecha) {
        cambios.push(`fecha ${fechaDeTabla(f.fecha, hoy)} → ${fechaDeTabla(f.fecha_despues, hoy)}`);
      }
      if (cambios.length > 0) detalle += `: ${cambios.join(", ")}`;
    }

    return { id: f.id, titulo, detalle };
  });
}
