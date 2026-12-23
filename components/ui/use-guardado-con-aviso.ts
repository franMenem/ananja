"use client";

import { useReducer } from "react";

import { useEnvio } from "@/components/ui/use-envio";
import { mensajeCorte, type LugarCorte } from "@/lib/dominio/corte";

/**
 * Máquina del flujo "guardar → aviso → Guardar igual → reintento con permiso"
 * de un formulario (stock insuficiente, insumo insuficiente, saldo
 * insuficiente…), CONSTRUIDA SOBRE `useEnvio`: el candado contra el doble
 * toque (síncrono, un ref) es el de `useEnvio`; esta capa agrega, como dato
 * del estado, el aviso pendiente y el último error (con el `lugar` donde
 * mirar si fue un corte de red). Reemplaza al trío suelto `alerta` + `error` +
 * `permitirNegativoRef`. El permiso para guardar igual NO se guarda acá: viaja
 * solo en la llamada de "Guardar igual", con el intento que el formulario puso
 * dentro del aviso.
 *
 * ESTADOS (`EstadoGuardado<A>`, unión discriminada por `fase`; `A` es el
 * payload del aviso, p. ej. `{ producto, disponible }`):
 *   quieto    se puede enviar. `error` es el último fallo (o null).
 *   enviando  hay una llamada en vuelo (botón ocupado). `aviso` es el aviso
 *             desde el que se reintentó (null si se vino de `quieto`), por si
 *             la pantalla quiere dejar la hoja abierta con el loader en el
 *             botón que se tocó (`avisoVisible`).
 *   aviso     el servidor avisó ("hay 3, vas a quedar en -2") y se espera la
 *             decisión: `empezar()` = Guardar igual, `descartarAviso()` =
 *             volver a editar. `error` conserva el de antes, si había.
 *   enviado   TERMINAL: salió bien y se navegó. El botón sigue ocupado hasta
 *             que la pantalla se desmonte (igual que en `useEnvio`).
 *
 * TRANSICIONES (`siguienteEstadoGuardado`, función pura):
 *   quieto   --empezar()-----------> enviando   (el error se descarta)
 *   aviso    --empezar()-----------> enviando   (`aviso` queda retenido)
 *   enviando --avisar(aviso)-------> aviso      (el error previo se conserva)
 *   enviando --fallar(msg)---------> quieto con error { mensaje }
 *   enviando --cortar(lugar)-------> quieto con error { mensaje, lugar }
 *   quieto|aviso --fallar(msg)-----> quieto con error (validaciones previas)
 *   enviando --completar()---------> enviado
 *   enviando --liberar()-----------> quieto     (éxito que NO navega, o salida
 *                                                sin error; seguro en un finally)
 *   aviso    --descartarAviso()----> quieto
 *   quieto|aviso --limpiarError()--> mismo, sin error
 *   Cualquier otro evento en cualquier otra fase se ignora.
 *
 * CORTE DE RED (`esCorte`, `lib/dominio/corte.ts`): no se sabe si quedó
 * guardado. No hay reintento automático. Con clave contra duplicados
 * (`use-clave-guardado.ts`) el corte lo guarda ese hook: acá solo se llama a
 * `liberar()` y `ErrorDeGuardado` muestra su mensaje y "Cargar otro".
 * `cortar(lugar)` ("fijate antes de repetir") queda para lo que no usa clave
 * (edición de venta).
 *
 * USO:
 *   const g = useGuardadoConAviso<StockAlert>();
 *   async function enviar(intento, conPermiso) {
 *     if (!g.empezar()) return;                     // candado síncrono
 *     try {
 *       const { error } = await rpc(...);
 *       if (esStock(error)) { g.avisar({ ...alerta, intento }); return; }
 *       if (conocido)       { g.fallar(conocido); return; }
 *       if (esCorte(error)) { g.cortar(lugar); return; }
 *       g.completar();                                // éxito y se navega
 *       router.push(...);
 *     } catch {
 *       g.cortar(lugar);
 *     } finally {
 *       g.liberar();                                  // no-op si ya salió de `enviando`
 *     }
 *   }
 *   // Hoja: open={g.avisoVisible !== null} (o `g.aviso` para cerrarla al
 *   // tocar Guardar igual); "Guardar igual" = enviar(aviso.intento, true); "Revisar" =
 *   // g.descartarAviso(); botón del formulario: cargando={g.ocupado}.
 */
export type ErrorGuardado = { mensaje: string; lugar?: LugarCorte };

export type EstadoGuardado<A> =
  | { fase: "quieto"; error: ErrorGuardado | null }
  | { fase: "enviando"; aviso: A | null }
  | { fase: "aviso"; aviso: A; error: ErrorGuardado | null }
  | { fase: "enviado" };

export type EventoGuardado<A> =
  | { tipo: "empezar" }
  | { tipo: "avisar"; aviso: A }
  | { tipo: "fallar"; mensaje: string; lugar?: LugarCorte }
  | { tipo: "completar" }
  | { tipo: "liberar" }
  | { tipo: "descartarAviso" }
  | { tipo: "limpiarError" };

export function siguienteEstadoGuardado<A>(estado: EstadoGuardado<A>, evento: EventoGuardado<A>): EstadoGuardado<A> {
  switch (evento.tipo) {
    case "empezar":
      if (estado.fase !== "quieto" && estado.fase !== "aviso") return estado;
      return { fase: "enviando", aviso: estado.fase === "aviso" ? estado.aviso : null };
    case "avisar":
      return estado.fase === "enviando" ? { fase: "aviso", aviso: evento.aviso, error: null } : estado;
    case "fallar":
      if (estado.fase === "enviado") return estado;
      return { fase: "quieto", error: { mensaje: evento.mensaje, ...(evento.lugar && { lugar: evento.lugar }) } };
    case "completar":
      return estado.fase === "enviando" ? { fase: "enviado" } : estado;
    case "liberar":
      return estado.fase === "enviando" ? { fase: "quieto", error: null } : estado;
    case "descartarAviso":
      return estado.fase === "aviso" ? { fase: "quieto", error: estado.error } : estado;
    case "limpiarError":
      return estado.fase === "quieto" || estado.fase === "aviso" ? { ...estado, error: null } : estado;
  }
}

export function useGuardadoConAviso<A>() {
  const envio = useEnvio();
  const [estado, dispatch] = useReducer(siguienteEstadoGuardado<A>, { fase: "quieto", error: null });

  /** `quieto|aviso → enviando`. `false` (sin hacer nada) si ya hay un envío en curso o terminado. */
  function empezar(): boolean {
    if (!envio.empezar()) return false;
    dispatch({ tipo: "empezar" });
    return true;
  }

  /** `enviando → aviso`: el servidor avisó; se espera "Guardar igual" o volver a editar. */
  function avisar(aviso: A) {
    envio.liberar();
    dispatch({ tipo: "avisar", aviso });
  }

  /** `quieto|aviso|enviando → quieto` con error (también sirve para validaciones previas al envío). */
  function fallar(mensaje: string) {
    envio.liberar();
    dispatch({ tipo: "fallar", mensaje });
  }

  /** `fallar` por un corte de red: el error dice dónde mirar antes de repetir. */
  function cortar(lugar: LugarCorte, despues = "") {
    envio.liberar();
    const mensaje = despues ? `${mensajeCorte(lugar)} ${despues}` : mensajeCorte(lugar);
    dispatch({ tipo: "fallar", mensaje, lugar });
  }

  /** `enviando → enviado`: éxito con navegación disparada. Terminal. */
  function completar() {
    envio.completar();
    dispatch({ tipo: "completar" });
  }

  /** `enviando → quieto`. No hace nada fuera de `enviando`: seguro en un `finally`. */
  function liberar() {
    envio.liberar();
    dispatch({ tipo: "liberar" });
  }

  /** `aviso → quieto`: se cierra la hoja y se vuelve a editar. */
  function descartarAviso() {
    dispatch({ tipo: "descartarAviso" });
  }

  /** Borra el error a la vista (`quieto` o `aviso`). */
  function limpiarError() {
    dispatch({ tipo: "limpiarError" });
  }

  const error = estado.fase === "quieto" || estado.fase === "aviso" ? estado.error : null;

  return {
    estado,
    /** Enviando o ya enviado: es lo que va al `cargando` del botón. */
    ocupado: envio.ocupado,
    /** Aviso esperando decisión (solo en la fase `aviso`): la hoja se cierra al tocar "Guardar igual". */
    aviso: estado.fase === "aviso" ? estado.aviso : null,
    /** Aviso a la vista, también mientras corre el reintento desde él: la hoja queda abierta con el loader. */
    avisoVisible: estado.fase === "aviso" || estado.fase === "enviando" ? estado.aviso : null,
    error,
    mensajeError: error?.mensaje ?? null,
    empezar,
    avisar,
    fallar,
    cortar,
    completar,
    liberar,
    descartarAviso,
    limpiarError,
  };
}
