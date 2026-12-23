"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useReducer, useRef } from "react";

import { LIMITE_GUARDADO_MS } from "@/lib/con-limite";
import { MENSAJE_NO_SABEMOS } from "@/lib/dominio/corte";

/**
 * Máquina de estados de una hoja de confirmación (`BottomSheet`) que dispara
 * una acción que tarda y puede fallar: "Eliminar", "Rechazar", "Marcar
 * saldada", etc. Reemplaza al trío suelto `open` + `saving` + `error`, que
 * dejaba el error viejo a la vista al cancelar y reabrir.
 *
 * ESTADOS (`EstadoConfirmacion`, unión discriminada por `fase`):
 *   cerrada     la hoja no se ve. No hay error: nada sobrevive acá.
 *   confirmando la hoja está abierta y esperando el toque; `error` tiene el
 *               mensaje del último intento fallido (o null si no hubo).
 *   enviando    la acción está en vuelo: la hoja no se puede cerrar ni
 *               reenviar.
 *   hecha       la acción salió bien Y el botón navega a otra pantalla
 *               (`seguirOcupada`): la hoja queda abierta y ocupada hasta que
 *               la navegación desmonte el componente. No admite eventos.
 *
 * TRANSICIONES (`siguienteEstado`, función pura):
 *   cerrada     --abrir-->    confirmando (error: null, SIEMPRE)
 *   confirmando --cancelar--> cerrada     (se descarta el error)
 *   confirmando --enviar-->   enviando
 *   enviando    --fallo-->    confirmando (error: mensaje)  ← puede reintentar o cancelar
 *   enviando    --exito-->    cerrada                       ← el botón se queda en la página
 *   enviando    --exito + seguirOcupada--> hecha            ← el botón navega afuera
 *   confirmando --tardio_exito / tardio_fallo--> como enviando  (ver abajo)
 *   Cualquier otro evento en cualquier otra fase se ignora.
 *
 * AL CERRAR con ese mensaje a la vista se refresca la pantalla.
 *
 * NO SABEMOS: a los 20 s, o si la acción lanza (así se avisa un corte:
 * `lanzarSiEsCorte`), queda `confirmando` con `MENSAJE_NO_SABEMOS`. El límite
 * es solo este: la acción no le pone otro.
 *
 * RESULTADO TARDÍO (llega después de los 20 s):
 *   - con la hoja abierta en ese mismo intento: como si hubiera llegado a
 *     tiempo;
 *   - cerrada (o reintentada): un fallo se ignora; un éxito solo refresca la
 *     pantalla. Excepción: si la acción navega (`seguirOcupada`) y sigue en la
 *     ruta donde confirmó, corre `alExito` (salvo
 *     `navegaAunqueSeHayaCerrado: false`, para lo montado en toda la app).
 *
 * USO: `const c = useConfirmacion();` y
 *   - disparador:    `onClick={c.abrir}`
 *   - hoja:          `<BottomSheet open={c.abierta} ...>`, error en `c.error`
 *   - cancelar:      `onClick={c.cancelar}` (no hace nada mientras `c.ocupada`),
 *                    con `disabled={c.ocupada}`
 *   - confirmar:     `<BotonAccion cargando={c.ocupada} onClick={() => void c.confirmar(accion, opciones)}>`
 * `accion` es `() => Promise<string | null>`: devuelve el mensaje de error
 * YA TRADUCIDO, o `null` si salió bien. Si lanza, el mensaje es
 * `MENSAJE_NO_SABEMOS`. `opciones.alExito` corre después de pasar de
 * estado (acá va `router.refresh()` / `router.push(...)`); con
 * `opciones.seguirOcupada` el botón queda ocupado en vez de cerrarse.
 *
 * CANDADO: `confirmar` toma un candado síncrono (un ref, no el estado) para
 * que dos toques seguidos, antes de que React re-renderice, no disparen la
 * acción dos veces.
 */
export type EstadoConfirmacion =
  | { fase: "cerrada" }
  | { fase: "confirmando"; error: string | null }
  | { fase: "enviando" }
  | { fase: "hecha" };

export type EventoConfirmacion =
  | { tipo: "abrir" }
  | { tipo: "cancelar" }
  | { tipo: "enviar" }
  | { tipo: "fallo"; mensaje: string }
  | { tipo: "exito"; seguirOcupada: boolean }
  | { tipo: "tardio_fallo"; mensaje: string }
  | { tipo: "tardio_exito"; seguirOcupada: boolean };

export const MENSAJE_SIN_CONEXION = "No se pudo conectar. Verificá tu conexión e intentá de nuevo.";

export function siguienteEstado(estado: EstadoConfirmacion, evento: EventoConfirmacion): EstadoConfirmacion {
  switch (evento.tipo) {
    case "abrir":
      return estado.fase === "cerrada" ? { fase: "confirmando", error: null } : estado;
    case "cancelar":
      return estado.fase === "confirmando" ? { fase: "cerrada" } : estado;
    case "enviar":
      return estado.fase === "confirmando" ? { fase: "enviando" } : estado;
    case "fallo":
      return estado.fase === "enviando" ? { fase: "confirmando", error: evento.mensaje } : estado;
    case "exito":
      if (estado.fase !== "enviando") return estado;
      return evento.seguirOcupada ? { fase: "hecha" } : { fase: "cerrada" };
    case "tardio_fallo":
      return estado.fase === "confirmando" ? { fase: "confirmando", error: evento.mensaje } : estado;
    case "tardio_exito":
      if (estado.fase !== "confirmando") return estado;
      return evento.seguirOcupada ? { fase: "hecha" } : { fase: "cerrada" };
  }
}

export type OpcionesConfirmar = {
  /** Corre después de que la acción salió bien y el estado ya cambió. */
  alExito?: () => void;
  /** El botón navega afuera: queda abierto y ocupado hasta que se desmonte. */
  seguirOcupada?: boolean;
  /** `false`: un éxito tardío con la hoja cerrada nunca navega, ni en la misma
   * ruta (lo que está montado en toda la app). */
  navegaAunqueSeHayaCerrado?: boolean;
};

export function useConfirmacion() {
  const [estado, dispatch] = useReducer(siguienteEstado, { fase: "cerrada" } as EstadoConfirmacion);
  const candado = useRef(false);
  /** Número del intento vigente: cerrar la hoja o reintentar lo deja viejo. */
  const intento = useRef(0);
  const montado = useRef(false);
  const router = useRouter();

  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);

  const abrir = useCallback(() => dispatch({ tipo: "abrir" }), []);
  const sinRespuesta = estado.fase === "confirmando" && estado.error === MENSAJE_NO_SABEMOS;
  const cancelar = useCallback(() => {
    // Con el candado puesto no se puede cerrar (el evento se ignora).
    if (!candado.current) intento.current += 1;
    dispatch({ tipo: "cancelar" });
    // Se le pidió "fijate antes de repetir": que lo de atrás esté al día.
    // `refresh` no borra lo escrito en la pantalla.
    if (sinRespuesta) router.refresh();
  }, [sinRespuesta, router]);

  const confirmar = useCallback(
    async (accion: () => Promise<string | null>, opciones: OpcionesConfirmar = {}) => {
      if (candado.current) return;
      candado.current = true;
      const numero = ++intento.current;
      const ruta = window.location.pathname;
      const seguirOcupada = opciones.seguirOcupada ?? false;
      dispatch({ tipo: "enviar" });

      let pedido: Promise<string | null>;
      try {
        pedido = accion();
      } catch (e) {
        pedido = Promise.reject(e);
      }
      const resultado = pedido.then(
        (mensaje) => ({ mensaje }),
        () => ({ mensaje: MENSAJE_NO_SABEMOS }),
      );
      let reloj: ReturnType<typeof setTimeout> | undefined;
      const aTiempo = await Promise.race([
        resultado,
        new Promise<null>((resolver) => {
          reloj = setTimeout(() => resolver(null), LIMITE_GUARDADO_MS);
        }),
      ]);
      clearTimeout(reloj);

      function salioBien(tardio: boolean) {
        candado.current = seguirOcupada;
        dispatch({ tipo: tardio ? "tardio_exito" : "exito", seguirOcupada });
        opciones.alExito?.();
      }

      if (aTiempo) {
        if (aTiempo.mensaje === null) return salioBien(false);
        candado.current = false;
        dispatch({ tipo: "fallo", mensaje: aTiempo.mensaje });
        return;
      }

      candado.current = false;
      dispatch({ tipo: "fallo", mensaje: MENSAJE_NO_SABEMOS });
      // Sin `await`: quien llamó no queda esperando algo que puede no llegar.
      void resultado.then(({ mensaje }) => {
        if (montado.current && intento.current === numero) {
          if (mensaje === null) salioBien(true);
          else dispatch({ tipo: "tardio_fallo", mensaje });
          return;
        }
        if (mensaje !== null) return;
        const navega = seguirOcupada && (opciones.navegaAunqueSeHayaCerrado ?? true);
        if (navega && window.location.pathname === ruta) opciones.alExito?.();
        else router.refresh();
      });
    },
    [router],
  );

  return {
    estado,
    /** La hoja se ve (confirmando, enviando o hecha). */
    abierta: estado.fase !== "cerrada",
    /** Hay una acción en vuelo. */
    enviando: estado.fase === "enviando",
    /** No se puede cerrar ni reenviar: enviando, o hecha esperando la navegación. */
    ocupada: estado.fase === "enviando" || estado.fase === "hecha",
    error: estado.fase === "confirmando" ? estado.error : null,
    abrir,
    cancelar,
    confirmar,
  };
}
