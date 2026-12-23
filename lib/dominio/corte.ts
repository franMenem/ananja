/**
 * Corte de red al guardar. supabase-js no tira excepción si se cae la red:
 * devuelve `error` sin `code` (cadena vacía), y un 502/504 de la puerta de
 * enlace llega sin `code`. Los errores de la base siempre traen uno. Primero
 * se miran los mensajes conocidos y recién después se pregunta si es corte.
 *
 * Lo que usa clave contra duplicados (`lib/guardar-una-vez.ts`) ofrece
 * "Reintentar"; `mensajeCorte` ("fijate antes de repetir") queda solo para lo
 * que no la usa (edición de venta).
 */

/** Adónde mirar antes de repetir: cómo se nombra en el texto y adónde va el link. */
export type LugarCorte = { nombre: string; href: string };

export const EN_VENTAS: LugarCorte = { nombre: "Ventas", href: "/comprobantes" };
export const EN_PEDIDOS: LugarCorte = { nombre: "Pedidos", href: "/stock/lotes" };
export const EN_PLATA: LugarCorte = { nombre: "Plata", href: "/plata" };
export const EN_MOVIMIENTOS: LugarCorte = { nombre: "Movimientos", href: "/stock/movimientos" };
export const enLaFicha = (vendedorId: string): LugarCorte => ({ nombre: "la ficha", href: `/revendedores/${vendedorId}` });
export const enLaFeria = (feriaId: string): LugarCorte => ({ nombre: "la feria", href: `/ferias/${feriaId}` });

/** `guardar_una_vez`: esa clave ya guardó OTRO pedido. */
export const OPERACION_YA_GUARDADA = "OPERACION_YA_GUARDADA";

export function esCorte(error: { code?: string | null }): boolean {
  return !error.code;
}

/** `statement_timeout` / cancelación: en un guardado se trata como un corte. */
export const CANCELADA_POR_TIEMPO = "57014";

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

export function mensajeCorte(lugar: LugarCorte): string {
  return `Se cortó la conexión y no sabemos si quedó guardado. Fijate en ${lugar.nombre} antes de repetir.`;
}

export const MENSAJE_CORTE_REINTENTAR =
  "Se cortó la conexión y no sabemos si quedó guardado. Tocá Reintentar: si ya estaba, no se carga dos veces.";

/** Corte sin resolver y la persona editó un campo: el botón ya dice "Guardar". */
export const MENSAJE_CORTE_EDITADO =
  "Se cortó la conexión y no sabemos si el primer intento quedó guardado. Si ya estaba, no se carga dos veces: te avisamos.";

export function mensajeYaGuardada(lugar?: LugarCorte): string {
  const corregir = lugar ? ` Abrí ${lugar.nombre} para corregirlo.` : "";
  return `El primer intento sí se había guardado, con lo que habías puesto antes.${corregir}`;
}

/** `OPERACION_YA_GUARDADA` en el selector de cliente (sin link: sacaría de la venta). */
export const MENSAJE_CLIENTE_YA_CREADO = "Ya se había creado con el nombre anterior: elegilo de la lista.";

/** La foto no subió: el guardado todavía no se mandó. */
export const MENSAJE_SUBIDA_FALLIDA = "No se pudo subir la foto. No se guardó nada.";
/** Lo mismo con un corte pendiente de un intento anterior. */
export const MENSAJE_SUBIDA_FALLIDA_CON_CORTE =
  "No se pudo subir la foto nueva. Seguimos sin saber si el primer intento quedó guardado.";

/** Ediciones que dejan lo mismo si se repiten: no se afirma que falló. */
export const MENSAJE_CORTE_REPETIBLE =
  "Se cortó la conexión y no sabemos si quedó guardado. Podés probar de nuevo: no se duplica.";

/** Hoja de confirmación que venció o se cortó. Se pide entrar de
 * nuevo: en la app instalada puede no haber botón de recargar, y con "atrás"
 * Next muestra la copia vieja. Tras un corte no se llama a `router.refresh()`:
 * si la red sigue mal, Next recarga la página entera y se pierde lo escrito. */
export const MENSAJE_NO_SABEMOS = "No sabemos si se hizo. Antes de repetir, entrá de nuevo desde el menú (no con «atrás») y fijate.";
/** Server Action que venció: no se reintenta (quedaría en cola). */
export const MENSAJE_NO_SABEMOS_RECARGA = "No sabemos si se hizo. Recargá la página y fijate.";

/** Para la acción de una hoja de `useConfirmacion`: ante un corte se LANZA (no
 * se traduce), y el hook dice "No sabemos si se hizo". */
export function lanzarSiEsCorte(error: { code?: string | null } | null | undefined): void {
  if (error && (esCorte(error) || error.code === "57014")) throw new Error("CORTE");
}
