/**
 * Feria de revendedoras — llamadas desde el cliente a las funciones de la
 * migración 0078. Cada wrapper devuelve el `{data, error}` crudo del RPC (mismo
 * criterio que `lib/revendedores.ts`); el error se traduce con
 * `mensajeErrorFeria` (`lib/dominio/feria.ts`).
 *
 * Los parámetros que aceptan `null` en la base (`p_lugar`, `p_nota`,
 * `p_vendedor_id`) no tienen `default`, así que el generador de tipos los
 * pone como `string` a secas (no modela la nulabilidad de los argumentos):
 * por eso la aserción de `sinValor`, igual que `p_imagen_path` en
 * `use-guardar-comprobante.ts`.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  antesDeEliminar,
  antesDePrecio,
  type ItemFeria,
  type PersonaDeFeria,
} from "@/lib/dominio/feria-precio-eliminar";
import { guardarUnaVez, type ArgsUnaVez } from "@/lib/guardar-una-vez";
import type { Database } from "@/lib/types";

type Supa = SupabaseClient<Database>;

/** `null` tipado como `string` para argumentos que la base acepta nulos. */
function sinValor(valor: string | null | undefined): string {
  return (valor == null || valor === "" ? null : valor) as string;
}

export type PrecioFeria = { productoId: string; precioCentavos: number };
export type CantidadFeria = { productoId: string; cantidad: number };

function precios(lista: PrecioFeria[]) {
  return lista.map((p) => ({ producto_id: p.productoId, precio_centavos: p.precioCentavos }));
}

function cantidades(lista: CantidadFeria[]) {
  return lista.filter((c) => c.cantidad > 0).map((c) => ({ producto_id: c.productoId, cantidad: c.cantidad }));
}

export type DatosFeria = {
  nombre: string;
  lugar: string | null;
  fecha: string;
  nota: string | null;
  precios: PrecioFeria[];
};

export function argsFeriaCrear(datos: DatosFeria): ArgsUnaVez<"feria_crear"> {
  return {
    p_nombre: datos.nombre,
    p_lugar: sinValor(datos.lugar),
    p_fecha: datos.fecha,
    p_nota: sinValor(datos.nota),
    p_precios: precios(datos.precios),
  };
}

/** `feria_crear` -> `{ feria_id }`, sin duplicar al repetir. Solo admin. */
export async function feriaCrear(supabase: Supa, clave: string, args: ArgsUnaVez<"feria_crear">) {
  return guardarUnaVez(supabase, clave, "feria_crear", args);
}

/** `feria_editar` -> `{ feria_id }`. Solo admin, solo con la feria abierta. */
export async function feriaEditar(supabase: Supa, feriaId: string, datos: DatosFeria) {
  return supabase.rpc("feria_editar", {
    p_feria_id: feriaId,
    p_nombre: datos.nombre,
    p_lugar: sinValor(datos.lugar),
    p_fecha: datos.fecha,
    p_nota: sinValor(datos.nota),
    p_precios: precios(datos.precios),
  });
}

export async function feriaAgregarParticipante(supabase: Supa, feriaId: string, vendedorId: string) {
  return supabase.rpc("feria_agregar_participante", { p_feria_id: feriaId, p_vendedor_id: vendedorId });
}

export type CargaDegustacionArgs = {
  feriaId: string;
  vendedorId: string;
  /** `loteId` opcional: sin él se elige solo, del lote más viejo al más nuevo. */
  items: { productoId: string; cantidad: number; loteId?: string | null }[];
  fecha: string;
  nota: string | null;
};

/** Respuesta de `feria_cargar_degustacion`. */
export type ResultadoCargaDegustacion = { movimiento_ids: string[]; cantidad_total: number };

/** Los argumentos de `feria_cargar_degustacion`, ya armados: es lo que se
 * guarda para reenviar tal cual al reintentar tras un corte. */
export function argsDegustacion(args: CargaDegustacionArgs): ArgsUnaVez<"feria_cargar_degustacion"> {
  return {
    p_feria_id: args.feriaId,
    p_vendedor_id: args.vendedorId,
    p_items: args.items
      .filter((i) => i.cantidad > 0)
      .map((i) => ({
        producto_id: i.productoId,
        cantidad: i.cantidad,
        ...(i.loteId ? { lote_id: i.loteId } : {}),
      })),
    p_fecha: args.fecha,
    p_nota: sinValor(args.nota),
  };
}

/** Solo admin, feria abierta y participante pendiente. Saca botellas del stock
 * del pedido como degustación a cargo de Ananja (no son entrega ni deuda). Una
 * sola vez por `clave`. */
export async function feriaCargarDegustacion(
  supabase: Supa,
  clave: string,
  args: ArgsUnaVez<"feria_cargar_degustacion">,
) {
  return guardarUnaVez(supabase, clave, "feria_cargar_degustacion", args);
}

/** Solo admin, feria abierta y participante pendiente. Devuelve la degustación
 * cargada de un producto (archiva y borra sus egresos). -> `{ ok, cantidad }`. */
export async function feriaQuitarDegustacion(
  supabase: Supa,
  feriaId: string,
  vendedorId: string,
  productoId: string,
) {
  return supabase.rpc("feria_quitar_degustacion", {
    p_feria_id: feriaId,
    p_vendedor_id: vendedorId,
    p_producto_id: productoId,
  });
}

export async function feriaQuitarParticipante(supabase: Supa, feriaId: string, vendedorId: string) {
  return supabase.rpc("feria_quitar_participante", { p_feria_id: feriaId, p_vendedor_id: vendedorId });
}

export async function feriaCerrar(supabase: Supa, feriaId: string) {
  return supabase.rpc("feria_cerrar", { p_feria_id: feriaId });
}

export async function feriaReabrir(supabase: Supa, feriaId: string) {
  return supabase.rpc("feria_reabrir", { p_feria_id: feriaId });
}

/** Solo admin, feria abierta y nadie cerrado. `personas` es lo que se mostró al
 * confirmar: si cambió, `FERIA_CAMBIO`. Repetible: si ya estaba, responde
 * `{ ya_estaba: true }`. */
export async function feriaEliminar(supabase: Supa, feriaId: string, personas: PersonaDeFeria[]) {
  return supabase.rpc("feria_eliminar", { p_feria_id: feriaId, p_antes: antesDeEliminar(personas) });
}

/** Solo admin, feria abierta y participante pendiente. Cambia lo que se le cobra
 * por lo que llevó, también por lo ya vendido. `items` son TODOS sus renglones
 * tal como se mostraron. Repetible (`{ sin_cambios: true }`). */
export async function feriaCambiarPrecio(
  supabase: Supa,
  args: { feriaId: string; vendedorId: string; precios: PrecioFeria[]; items: ItemFeria[] },
) {
  return supabase.rpc("feria_cambiar_precio", {
    p_feria_id: args.feriaId,
    p_vendedor_id: args.vendedorId,
    p_precios: precios(args.precios),
    p_antes: antesDePrecio(args.items),
  });
}

export type CierreParticipacionArgs = {
  feriaId: string;
  /** `null` = la persona logueada. */
  vendedorId: string | null;
  fecha: string;
  devueltas: CantidadFeria[];
  degustadas: CantidadFeria[];
  /** Precios corregidos por ella; los demás usan el de la feria. */
  precios: PrecioFeria[];
  efectivoCentavos: number;
  mercadoPagoCentavos: number;
  bancoCentavos: number;
  nota: string | null;
};

/** Respuesta de `feria_cerrar_participacion`. */
export type ResultadoCierreParticipacion = {
  /** Solo las ventas NUEVAS de este cierre (sin las `ya_vendidas`). */
  vendidas: { producto_id: string; cantidad: number; precio_centavos: number }[];
  /** Botellas de la feria que ya había vendido por el flujo normal. */
  ya_vendidas: number;
  /** Total de las ventas nuevas. */
  total_centavos: number;
  /** Plata juntada (efectivo + MP + banco) - `total_centavos`. Informativo. */
  diferencia_centavos: number;
  devolucion_id: string | null;
};

/** `feria_cerrar_participacion`: registra devolución, degustación y ventas, y
 * cierra la parte de la participante. */
export async function feriaCerrarParticipacion(supabase: Supa, args: CierreParticipacionArgs) {
  return supabase.rpc("feria_cerrar_participacion", {
    p_feria_id: args.feriaId,
    p_vendedor_id: sinValor(args.vendedorId),
    p_fecha: args.fecha,
    p_devueltas: cantidades(args.devueltas),
    p_degustadas: cantidades(args.degustadas),
    p_precios: precios(args.precios),
    p_efectivo_centavos: args.efectivoCentavos,
    p_mercado_pago_centavos: args.mercadoPagoCentavos,
    p_banco_centavos: args.bancoCentavos,
    p_nota: sinValor(args.nota),
  });
}

/** Solo admin, con la feria abierta. DESHACE el cierre completo (ventas,
 * degustaciones y devolución) y deja a la persona pendiente. Falla
 * `STOCK_REVENDEDOR_INSUFICIENTE` si quedaría con stock negativo. */
export async function feriaReabrirParticipacion(supabase: Supa, feriaId: string, vendedorId: string) {
  return supabase.rpc("feria_reabrir_participacion", { p_feria_id: feriaId, p_vendedor_id: vendedorId });
}
