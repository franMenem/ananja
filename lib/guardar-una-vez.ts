/**
 * Guardar sin duplicar: llama a `guardar_una_vez` (0102), que ejecuta una de
 * las operaciones de la lista una sola vez por `clave`. Repetir con la misma
 * clave y el mismo pedido devuelve la respuesta guardada; con otro pedido,
 * `OPERACION_YA_GUARDADA`. La clave la maneja
 * `components/ui/use-clave-guardado.ts`.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { conLimite } from "@/lib/con-limite";
import { esCorte, OPERACION_YA_GUARDADA } from "@/lib/dominio/corte";
import type { Database, Json } from "@/lib/types";

/** La misma lista, escrita como constante, está dentro de la función de la
 * base: sumar acá no alcanza. */
export const OPERACIONES_UNA_VEZ = [
  // Botellas
  "crear_comprobante",
  "registrar_entrega_revendedor",
  "registrar_egreso_manual",
  "crear_lote",
  "registrar_venta_revendedor",
  "registrar_venta_coordinador",
  "feria_cargar_degustacion",
  "feria_crear",
  "ajustar_insumo",
  "registrar_compra_insumos_factura",
  // Plata y altas
  "registrar_deposito_cuenta",
  "informar_deposito_cuenta",
  "informar_pago_revendedor",
  "crear_gasto",
  "registrar_pago_lote",
  "registrar_cobro",
  "crear_ajuste_caja",
  "crear_deuda",
  "registrar_pago_deuda",
  "crear_cliente",
  "crear_material",
  "crear_insumo",
  "crear_categoria_gasto",
  "actualizar_costo_lote_vigente",
] as const;

export type OperacionUnaVez = (typeof OPERACIONES_UNA_VEZ)[number];

type Funciones = Database["public"]["Functions"];
/** Los argumentos de la operación, los mismos que con `supabase.rpc`. */
export type ArgsUnaVez<O extends OperacionUnaVez> = Funciones[O]["Args"];
export type RespuestaDe<O extends OperacionUnaVez> = Funciones[O]["Returns"];

export type ErrorUnaVez = { message: string; code: string; details: string; hint: string };

export type ResultadoUnaVez<O extends OperacionUnaVez> =
  | { data: RespuestaDe<O>; error: null }
  | { data: null; error: ErrorUnaVez };

/** La base canceló por tiempo: no se sabe si quedó, se trata como corte. */
const CANCELADA_POR_TIEMPO = "57014";

/** Misma forma que `supabase.rpc`. Nunca lanza; a los 20 s devuelve un corte
 * (`error.code` vacío). */
export async function guardarUnaVez<O extends OperacionUnaVez>(
  supabase: SupabaseClient<Database>,
  clave: string,
  operacion: O,
  args: NoInfer<ArgsUnaVez<O>>,
): Promise<ResultadoUnaVez<O>> {
  let pedido: PromiseLike<{ data: unknown; error: Partial<ErrorUnaVez> | null }>;
  try {
    pedido = supabase.rpc("guardar_una_vez", {
      p_clave: clave,
      p_operacion: operacion,
      p_args: args as Json,
    });
  } catch (e) {
    pedido = Promise.reject(e);
  }
  const { data, error } = await conLimite(pedido);
  if (!error) return { data: data as RespuestaDe<O>, error: null };
  const code = error.code ?? "";
  return {
    data: null,
    error: {
      message: error.message ?? "",
      code: code === CANCELADA_POR_TIEMPO ? "" : code,
      details: error.details ?? "",
      hint: error.hint ?? "",
    },
  };
}

/**
 * ¿Este error prueba que el primer intento (el que se cortó) NO quedó? Solo un
 * error de negocio devuelto por `guardar_una_vez`: `P0001` o las clases 22 y
 * 23. Un 42501 (sesión perdida), un 57014 o un `PGRST…` no prueban nada, y
 * tampoco `CLAVE_INVALIDA`: la clave existe, pero la guardó otro usuario.
 */
export function resuelveCorte(error: { code?: string | null; message?: string }): boolean {
  if (error.message === "CLAVE_INVALIDA") return false;
  return /^(P0001|2[23][0-9A-Z]{3})$/.test(error.code ?? "");
}

export type ResultadoGuardado = "exito" | "corte" | "ya_guardada" | "error";

export function resultadoDeGuardar(error: { code?: string | null; message?: string } | null): ResultadoGuardado {
  if (!error) return "exito";
  if (error.message === OPERACION_YA_GUARDADA) return "ya_guardada";
  if (esCorte(error) || error.code === CANCELADA_POR_TIEMPO) return "corte";
  return "error";
}
