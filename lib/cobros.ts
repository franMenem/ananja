import type { SupabaseClient } from "@supabase/supabase-js";

import { guardarUnaVez, type ArgsUnaVez } from "@/lib/guardar-una-vez";
import type { Database, Enums } from "@/lib/types";

type MedioPago = Enums<"medio_pago">;

// `describirCobro` (pura) vive en `lib/dominio/cobros.ts`. Este archivo se
// queda con las escrituras.

export type RegistrarCobroArgs = {
  comprobanteId: string;
  montoCentavos: number;
  medioPago: MedioPago;
  fecha: string;
  nota?: string;
};

/** Los argumentos de `registrar_cobro`, ya armados: son los que se guardan
 * para "Reintentar" tal cual. */
export function argsRegistrarCobro(args: RegistrarCobroArgs): ArgsUnaVez<"registrar_cobro"> {
  return {
    p_comprobante_id: args.comprobanteId,
    p_monto_centavos: args.montoCentavos,
    p_medio_pago: args.medioPago,
    p_fecha: args.fecha,
    p_nota: args.nota,
  };
}

/**
 * Registra un cobro sobre una venta a crédito (`registrar_cobro`, una sola vez
 * por `clave`). El caller traduce `error.message` (`MONTO_INVALIDO`,
 * `COBRO_EXCEDE_DEUDA`, `COMPROBANTE_NO_ENCONTRADO`, `NO_AUTORIZADO`).
 */
export async function registrarCobro(
  supabase: SupabaseClient<Database>,
  clave: string,
  envio: ArgsUnaVez<"registrar_cobro">,
) {
  return guardarUnaVez(supabase, clave, "registrar_cobro", envio);
}

/**
 * Elimina un cobro (RPC `eliminar_cobro`) — la deuda de la venta que lo
 * originó vuelve a subir por ese monto. `error.message` llega con
 * `COBRO_NO_ENCONTRADO` | `NO_AUTORIZADO`.
 */
export async function eliminarCobro(
  supabase: SupabaseClient<Database>,
  cobroId: string,
) {
  return supabase.rpc("eliminar_cobro", { p_cobro_id: cobroId });
}
