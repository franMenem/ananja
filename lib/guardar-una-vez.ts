/**
 * Guardar sin duplicar: llama a `guardar_una_vez` (0102), que ejecuta una de
 * las operaciones de la lista una sola vez por `clave`. Repetir con la misma
 * clave y el mismo pedido devuelve la respuesta guardada; con otro pedido,
 * `OPERACION_YA_GUARDADA`. La clave la maneja
 * `components/ui/use-clave-guardado.ts`.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { conLimite } from "@/lib/con-limite";
import { CANCELADA_POR_TIEMPO } from "@/lib/dominio/corte";
import { conLibreta } from "@/lib/guardados-pendientes";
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

export { resuelveCorte, resultadoDeGuardar, type ResultadoGuardado } from "@/lib/dominio/corte";

/**
 * Misma forma que `supabase.rpc`. Nunca lanza; a los 20 s devuelve un corte
 * (`error.code` vacío). Cada envío queda anotado en la libreta de guardados
 * sin confirmar (`lib/guardados-pendientes.ts`); `falta` es el texto de lo que
 * la pantalla iba a mandar después, por si hay que avisarlo.
 */
export async function guardarUnaVez<O extends OperacionUnaVez>(
  supabase: SupabaseClient<Database>,
  clave: string,
  operacion: O,
  args: NoInfer<ArgsUnaVez<O>>,
  falta?: string,
): Promise<ResultadoUnaVez<O>> {
  return conLibreta({ clave, operacion, args, falta }, () => mandar(supabase, clave, operacion, args));
}

async function mandar<O extends OperacionUnaVez>(
  supabase: SupabaseClient<Database>,
  clave: string,
  operacion: O,
  args: ArgsUnaVez<O>,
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
