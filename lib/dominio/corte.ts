/**
 * Corte de red al guardar. supabase-js no tira excepción si se cae la red:
 * devuelve `error` sin `code` (cadena vacía), y un 502/504 de la puerta de
 * enlace llega sin `code`. Los errores de la base siempre traen uno. Primero
 * se miran los mensajes conocidos y recién después se pregunta si es corte.
 */

/** Adónde mirar antes de repetir: cómo se nombra en el texto y adónde va el link. */
export type LugarCorte = { nombre: string; href: string };

export const EN_VENTAS: LugarCorte = { nombre: "Ventas", href: "/comprobantes" };
export const EN_PEDIDOS: LugarCorte = { nombre: "Pedidos", href: "/stock/lotes" };
export const EN_PLATA: LugarCorte = { nombre: "Plata", href: "/plata" };
export const EN_MOVIMIENTOS: LugarCorte = { nombre: "Movimientos", href: "/stock/movimientos" };
export const enLaFicha = (vendedorId: string): LugarCorte => ({ nombre: "la ficha", href: `/revendedores/${vendedorId}` });
export const enLaFeria = (feriaId: string): LugarCorte => ({ nombre: "la feria", href: `/ferias/${feriaId}` });

/** Código de `?errorDegustacion=` cuando no se sabe si la degustación quedó. */
export const CODIGO_CORTE = "CORTE";

export function esCorte(error: { code?: string | null }): boolean {
  return !error.code;
}

export function mensajeCorte(lugar: LugarCorte): string {
  return `Se cortó la conexión y no sabemos si quedó guardado. Fijate en ${lugar.nombre} antes de repetir.`;
}
