/**
 * Un solo hilo cronológico de movimientos de una revendedora — entregas,
 * devoluciones y ventas — para `/revendedores/[id]` (rediseño "de 10
 * bloques a 5", 2026-09-16). Antes eran dos listas separadas ("Entregas" y
 * "Ventas"); acá se fusionan, más recientes primero, con el mismo
 * comparador que usa el historial de `/plata` (`compararPorFechaDesc`).
 * Función pura, sin Supabase.
 */

import { compararPorFechaDesc } from "@/lib/fechas";
import type { Enums } from "@/lib/types";
import { normalizarTipoEntrega, type TipoEntrega } from "@/lib/dominio/tipo-entrega";

export type MedioPago = Enums<"medio_pago">;

export interface ItemMovimientoEntrega {
  productoId: string;
  cantidad: number;
  /** Le cobrás por botella — `null` si el ítem no tiene costo aprobado
   * (entregas de antes de 0040, o sin lote). */
  costoCentavos: number | null;
  /** Foto del costo Ananja del lote en la entrega
   * (`entrega_items.costo_lote_unitario_centavos`, 0044) — `null` si no
   * salió de un lote con costo. */
  costoLoteCentavos: number | null;
  /** Lote de producción del que salieron (o al que volvieron) estas
   * botellas — `null` en ítems viejos sin lote asignado. */
  loteId: string | null;
  /** `lotes_produccion.fecha` de `loteId` ("yyyy-mm-dd"), para rotularlo
   * "Lote del D/M" — `null` si no hay lote o no se pudo leer su fecha. */
  loteFecha: string | null;
  /** Id del ítem, y sus botellas ya vendidas (en total y en el cierre de una
   * feria). Sin `vendidas` = no se sabe. */
  id?: string;
  vendidas?: number;
  vendidasEnFeria?: number;
}

export interface MovimientoEntrega {
  tipo: TipoEntrega;
  /** La generó el sistema (0073): la entrega que se anota sola cuando
   * "agarra directo del depósito" y vende botellas que no tenía, o la
   * devolución que la compensa al eliminar esa venta. */
  automatica: boolean;
  id: string;
  fecha: string;
  createdAt: string;
  items: ItemMovimientoEntrega[];
}

/** De qué lote salieron `cantidad` botellas de una venta (`loteId` null = sin pedido). */
export interface LoteDeVenta {
  loteId: string | null;
  cantidad: number;
}

export interface MovimientoVenta {
  tipo: "venta";
  id: string;
  grupoId: string;
  /** Es el primer movimiento de su `grupoId` (el que lleva el ancla "sin
   * precio", el formulario de precio y las acciones del grupo). Siempre
   * `true` salvo que un mismo grupo tenga más de un producto. */
  primeroDelGrupo: boolean;
  /** Desglose por lote (una venta puede salir de más de uno por FIFO). */
  lotes: LoteDeVenta[];
  fecha: string;
  createdAt: string;
  productoId: string;
  cantidad: number;
  /** `null` = todavía no se sabe a cuánto la vendió. */
  precioVentaCentavos: number | null;
  medioPago: MedioPago | null;
  /** La cargó un admin en su nombre, no ella. */
  cargadaPorAdmin: boolean;
}

export type MovimientoRevendedor = MovimientoEntrega | MovimientoVenta;

export interface EntregaParaMovimiento {
  id: string;
  fecha: string;
  created_at: string;
  tipo: string;
  /** Opcional para quien arma filas a mano (tests): sin dato = manual. */
  automatica?: boolean;
}

export interface EntregaItemParaMovimiento {
  id?: string;
  entrega_id: string;
  producto_id: string;
  cantidad: number;
  costo_ananja_unitario_centavos: number | null;
  costo_lote_unitario_centavos: number | null;
  lote_id: string | null;
}

/** `entregas_revendedor` + `entrega_items` (filas crudas de Supabase) → un
 * movimiento por entrega, con sus ítems adentro. `fechaPorLote` (id de lote
 * → su fecha) rotula cada ítem con su lote. */
export function entregasComoMovimientos(
  entregas: EntregaParaMovimiento[],
  items: EntregaItemParaMovimiento[],
  fechaPorLote: ReadonlyMap<string, string> = new Map(),
  /** `ventasPorItem(...)`; `null` si no se pudieron leer las ventas. */
  vendido: ReadonlyMap<string, { vendidas: number; enFeria: number }> | null = null,
): MovimientoEntrega[] {
  const itemsPorEntrega = new Map<string, ItemMovimientoEntrega[]>();
  for (const item of items) {
    const lista = itemsPorEntrega.get(item.entrega_id) ?? [];
    lista.push({
      productoId: item.producto_id,
      cantidad: item.cantidad,
      costoCentavos: item.costo_ananja_unitario_centavos,
      costoLoteCentavos: item.costo_lote_unitario_centavos,
      loteId: item.lote_id,
      loteFecha: item.lote_id ? (fechaPorLote.get(item.lote_id) ?? null) : null,
      ...(item.id !== undefined && { id: item.id }),
      ...(item.id !== undefined &&
        vendido !== null && {
          vendidas: vendido.get(item.id)?.vendidas ?? 0,
          vendidasEnFeria: vendido.get(item.id)?.enFeria ?? 0,
        }),
    });
    itemsPorEntrega.set(item.entrega_id, lista);
  }
  return entregas.map((e) => ({
    tipo: normalizarTipoEntrega(e.tipo),
    automatica: e.automatica === true,
    id: e.id,
    fecha: e.fecha,
    createdAt: e.created_at,
    items: itemsPorEntrega.get(e.id) ?? [],
  }));
}

export interface VentaParaMovimiento {
  id: string;
  grupo_id: string;
  fecha: string;
  created_at: string;
  producto_id: string;
  cantidad: number;
  precio_venta_centavos: number | null;
  medio_pago: MedioPago | null;
  registrada_por: string | null;
  /** Lote copiado del ítem de entrega al vender (null en ventas viejas). */
  lote_id?: string | null;
  entrega_item_id?: string | null;
}

/**
 * `ventas_revendedor` (filas crudas, ya ordenadas) → un movimiento por venta
 * y producto. Una venta que salió de dos entregas son dos filas con el mismo
 * `grupo_id` (0040_revendedores_pagos_precios.sql § 2): se suman en un solo
 * movimiento, con el desglose por lote en `lotes`. Con las RPC vigentes un
 * grupo tiene un solo producto; por si algún día tiene más, se agrupa por
 * `grupo_id + producto_id` y solo el primero del grupo es `primeroDelGrupo`.
 *
 * El lote de cada fila es `lote_id ?? lote del ítem de entrega`
 * (`loteDeItem`: id de `entrega_items` → su `lote_id`), o null.
 */
export function ventasComoMovimientos(
  ventas: VentaParaMovimiento[],
  loteDeItem: ReadonlyMap<string, string | null> = new Map(),
): MovimientoVenta[] {
  // Fecha, hora e id del grupo = los de su primera fila: así todos los
  // movimientos del grupo caen juntos al ordenar por fecha.
  const primeraDelGrupo = new Map<string, VentaParaMovimiento>();
  for (const v of ventas) {
    if (!primeraDelGrupo.has(v.grupo_id)) primeraDelGrupo.set(v.grupo_id, v);
  }
  const porClave = new Map<string, MovimientoVenta>();
  for (const v of ventas) {
    const loteId = v.lote_id ?? (v.entrega_item_id ? (loteDeItem.get(v.entrega_item_id) ?? null) : null);
    const clave = `${v.grupo_id}|${v.producto_id}`;
    const existente = porClave.get(clave);
    if (existente) {
      existente.cantidad += v.cantidad;
      const lote = existente.lotes.find((l) => l.loteId === loteId);
      if (lote) lote.cantidad += v.cantidad;
      else existente.lotes.push({ loteId, cantidad: v.cantidad });
      continue;
    }
    const primera = primeraDelGrupo.get(v.grupo_id) ?? v;
    porClave.set(clave, {
      tipo: "venta",
      id: primera.id,
      grupoId: v.grupo_id,
      primeroDelGrupo: false,
      lotes: [{ loteId, cantidad: v.cantidad }],
      fecha: primera.fecha,
      createdAt: primera.created_at,
      productoId: v.producto_id,
      cantidad: v.cantidad,
      precioVentaCentavos: v.precio_venta_centavos,
      medioPago: v.medio_pago,
      cargadaPorAdmin: v.registrada_por !== null,
    });
  }
  // Dentro de un grupo, por producto_id: el primero es también el primero
  // que se ve al fusionar (el orden es estable a igual fecha y hora).
  const salida: MovimientoVenta[] = [];
  const porGrupo = new Map<string, MovimientoVenta[]>();
  for (const m of porClave.values()) {
    const lista = porGrupo.get(m.grupoId) ?? [];
    lista.push(m);
    porGrupo.set(m.grupoId, lista);
  }
  for (const lista of porGrupo.values()) {
    lista.sort((a, b) => a.productoId.localeCompare(b.productoId));
    lista[0].primeroDelGrupo = true;
    // Un movimiento que no es el primero no comparte `id` con él (se usa de clave y de ruta).
    for (const m of lista.slice(1)) {
      m.id = ventas.find((v) => v.grupo_id === m.grupoId && v.producto_id === m.productoId)?.id ?? m.id;
    }
    salida.push(...lista);
  }
  return salida;
}

/**
 * Rótulo corto de los lotes de una venta para el renglón ancho: "· Pedido
 * del 3/11", "· sin pedido", "· 2 pedidos", "· Pedido del 3/11 + sin pedido"…
 * `rotular` arma "Pedido del D/M" (o "Pedido sin fecha") para un lote.
 */
export function sufijoLotesDeVenta(lotes: LoteDeVenta[], rotular: (loteId: string) => string): string {
  const conLote = lotes.filter((l): l is { loteId: string; cantidad: number } => l.loteId !== null);
  const haySinPedido = lotes.some((l) => l.loteId === null);
  if (conLote.length === 0) return haySinPedido ? "sin pedido" : "";
  const base = conLote.length === 1 ? rotular(conLote[0].loteId) : `${conLote.length} pedidos`;
  return haySinPedido ? `${base} + sin pedido` : base;
}

/** Cuántos movimientos se ven de entrada en la ficha de la revendedora
 * antes de tocar "Ver todos los movimientos" (`MovimientosFicha`). */
export const LIMITE_MOVIMIENTOS_VISIBLES = 30;

/**
 * Fusiona entregas/devoluciones y ventas en un solo hilo, más reciente
 * primero, recortado a `limite` (`LIMITE_MOVIMIENTOS_VISIBLES` por
 * default). La página llama esto con un límite alto (todo el hilo): el
 * recorte a 30 y el botón "Ver todos" viven en `MovimientosFicha`, para que
 * `primerGrupoSinPrecio` pueda buscar en el hilo completo aunque la venta
 * sin precio quede al principio oculta detrás de ese botón.
 */
export function fusionarMovimientos(
  entregas: MovimientoEntrega[],
  ventas: MovimientoVenta[],
  limite = LIMITE_MOVIMIENTOS_VISIBLES,
): MovimientoRevendedor[] {
  return [...entregas, ...ventas].sort(compararPorFechaDesc).slice(0, limite);
}

/**
 * El `grupoId` de la primera venta sin precio del hilo (la más reciente),
 * o `null` si no hay ninguna — ancla de "Cargar precios" del resumen de
 * ganancia (`IrAPrecioPendiente`, apunta a `id="sin-precio"` en esa fila).
 * Recibe el hilo COMPLETO (sin recortar a `LIMITE_MOVIMIENTOS_VISIBLES`):
 * si la venta sin precio queda fuera de lo visible, `MovimientosFicha` la
 * muestra igual abriendo "Ver todos" al hacer clic en "Cargar precios".
 */
export function primerGrupoSinPrecio(movimientos: MovimientoRevendedor[]): string | null {
  const venta = movimientos.find((m): m is MovimientoVenta => m.tipo === "venta" && m.precioVentaCentavos === null);
  return venta?.grupoId ?? null;
}
