"use client";

import { useEffect, useRef, useState } from "react";

import {
  MENSAJE_CORTE_EDITADO,
  MENSAJE_CORTE_REINTENTAR,
  mensajeYaGuardada,
  type LugarCorte,
} from "@/lib/dominio/corte";
import { resuelveCorte, resultadoDeGuardar, type ResultadoGuardado } from "@/lib/guardar-una-vez";
import { marcarALaVista } from "@/lib/guardados-pendientes";

/**
 * Clave contra duplicados de UN formulario y corte sin resolver. La clave vive
 * exactamente lo que viven los datos escritos. No maneja el candado del envío
 * ni el error visible: eso sigue en `useEnvio` / `useGuardadoConAviso`. El
 * corte pendiente se guarda ACÁ, aparte.
 *
 * `E` es lo que se manda (argumentos ya armados); `B`, los campos que una hoja
 * que se desmonta al cerrar necesita recuperar (el hook va en el PADRE).
 *
 * ESTADOS (`EstadoClave`):
 *   limpio          sin clave (todavía no se envió).
 *   con clave       `clave` fija aunque se editen los campos.
 *   corte pendiente `corte = { envio, lugar }`: no se sabe si quedó. Mientras
 *                   `editado` sea false se REINTENTA mandando `envio` tal cual.
 *   ya guardada     el primer intento había quedado con otros datos.
 *
 * TRANSICIONES (`siguienteClave`, función pura):
 *   clave          la crea la primera vez; después devuelve la misma.
 *   respuesta      éxito ---------------> limpio (clave nueva la próxima)
 *                  corte ---------------> corte pendiente (editado: false)
 *                  YA_GUARDADA ---------> ya guardada (la clave queda)
 *                  P0001 / 22 / 23 -----> resuelve el corte (la clave queda)
 *                  otro (42501, PGRST) -> no cambia nada
 *   editar         marca `editado` (solo con corte pendiente). Lo llama lo que
 *                  TOCA la persona, nunca un valor calculado.
 *   renovar        ---------------------> limpio
 *
 * Una validación local o una foto que no subió no pasan por acá: el corte
 * sigue vigente.
 *
 * Mientras el hook está montado, su clave cuenta como "a la vista" y el aviso
 * de guardados sin confirmar no la muestra. Si el hook vive en el PADRE de una
 * hoja, se le pasa `aLaVista` con la hoja abierta: al cerrarla con un corte,
 * aparece el aviso.
 */
export type EstadoClave<E, B = unknown> = {
  clave: string | null;
  corte: { envio: E; lugar?: LugarCorte } | null;
  editado: boolean;
  yaGuardada: { lugar?: LugarCorte } | null;
  borrador: B | null;
};

export type EventoClave<E, B = unknown> =
  | { tipo: "clave"; nueva: string }
  | { tipo: "respuesta"; error: { code?: string | null; message?: string } | null; envio: E; lugar?: LugarCorte }
  | { tipo: "editar" }
  | { tipo: "borrador"; borrador: B }
  | { tipo: "renovar" };

export const CLAVE_LIMPIA: EstadoClave<never, never> = {
  clave: null,
  corte: null,
  editado: false,
  yaGuardada: null,
  borrador: null,
};

function trasRespuesta<E, B>(
  estado: EstadoClave<E, B>,
  { error, envio, lugar }: Extract<EventoClave<E, B>, { tipo: "respuesta" }>,
): EstadoClave<E, B> {
  const donde = lugar && { lugar };
  switch (resultadoDeGuardar(error)) {
    case "exito":
      return CLAVE_LIMPIA;
    case "corte":
      return { ...estado, corte: { envio, ...donde }, editado: false, yaGuardada: null };
    case "ya_guardada":
      return { ...estado, corte: null, editado: false, yaGuardada: { ...donde } };
    case "error":
      return resuelveCorte(error!) ? { ...estado, corte: null, editado: false, yaGuardada: null } : estado;
  }
}

export function siguienteClave<E, B>(estado: EstadoClave<E, B>, evento: EventoClave<E, B>): EstadoClave<E, B> {
  switch (evento.tipo) {
    case "clave":
      return estado.clave === null ? { ...estado, clave: evento.nueva } : estado;
    case "respuesta":
      return trasRespuesta(estado, evento);
    case "editar":
      return estado.corte && !estado.editado ? { ...estado, editado: true } : estado;
    case "borrador":
      return { ...estado, borrador: evento.borrador };
    case "renovar":
      return CLAVE_LIMPIA;
  }
}

export function useClaveGuardado<E, B = never>({ aLaVista = true }: { aLaVista?: boolean } = {}) {
  // El ref es la fuente de verdad (se lee en el mismo tick, y sirve aunque el
  // objeto viaje como prop a una hoja); el state solo vuelve a renderizar.
  const ref = useRef<EstadoClave<E, B>>(CLAVE_LIMPIA);
  const [estado, setEstado] = useState<EstadoClave<E, B>>(CLAVE_LIMPIA);
  // Valores fijados al primer envío (una fecha armada con la hora actual).
  const fijados = useRef(new Map<string, unknown>());

  useEffect(() => {
    if (aLaVista && estado.clave) return marcarALaVista(estado.clave);
  }, [aLaVista, estado.clave]);

  function aplicar(evento: EventoClave<E, B>) {
    const siguiente = siguienteClave(ref.current, evento);
    if (siguiente.clave === null) fijados.current.clear();
    ref.current = siguiente;
    setEstado(siguiente);
  }

  /** La clave para este envío (la crea si no había). */
  function clave(): string {
    if (ref.current.clave === null) aplicar({ tipo: "clave", nueva: crypto.randomUUID() });
    return ref.current.clave!;
  }

  /** Lo que hay que mandar TAL CUAL (corte sin resolver y sin editar), o
   * `null`: entonces se valida y se arma de nuevo. */
  function envioAReintentar(): E | null {
    const { corte, editado } = ref.current;
    return corte && !editado ? corte.envio : null;
  }

  /** Con la respuesta de `guardarUnaVez` en la mano. */
  function recibir(
    error: { code?: string | null; message?: string } | null,
    envio: E,
    lugar?: LugarCorte,
  ): ResultadoGuardado {
    aplicar({ tipo: "respuesta", error, envio, lugar });
    return resultadoDeGuardar(error);
  }

  function renovar() {
    aplicar({ tipo: "renovar" });
  }

  /** Cerrar una hoja: con un corte pendiente no se toca nada y devuelve
   * `false`; si no, limpia (devuelve `true`: vaciar también los campos). */
  function cerrar(): boolean {
    if (ref.current.corte) return false;
    renovar();
    return true;
  }

  /** "Cargar otro". Tras un corte vacía el formulario (`vaciar`); tras "ya
   * guardada" deja lo escrito, que es distinto de lo guardado. */
  function cargarOtro(vaciar: () => void) {
    const { yaGuardada, borrador } = ref.current;
    if (!yaGuardada) vaciar();
    renovar();
    if (yaGuardada && borrador !== null) aplicar({ tipo: "borrador", borrador });
  }

  function fijar<T>(nombre: string, crear: () => T): T {
    if (!fijados.current.has(nombre)) fijados.current.set(nombre, crear());
    return fijados.current.get(nombre) as T;
  }

  const { corte, editado, yaGuardada, borrador } = estado;
  return {
    estado,
    clave,
    envioAReintentar,
    recibir,
    editar: () => aplicar({ tipo: "editar" }),
    renovar,
    cerrar,
    cargarOtro,
    fijar,
    /** Campos que la hoja guardó para cuando se vuelva a montar. */
    borrador,
    guardarBorrador: (nuevo: B) => aplicar({ tipo: "borrador", borrador: nuevo }),
    /** El botón de guardar dice "Reintentar". */
    reintentar: corte !== null && !editado,
    cortePendiente: corte !== null,
    /** Mostrar "Cargar otro". */
    ofrecerCargarOtro: corte !== null || yaGuardada !== null,
    /** Mensaje y link que corresponden al corte o a "ya guardada". */
    error: corte
      ? { mensaje: editado ? MENSAJE_CORTE_EDITADO : MENSAJE_CORTE_REINTENTAR, ...(corte.lugar && { lugar: corte.lugar }) }
      : yaGuardada
        ? { mensaje: mensajeYaGuardada(yaGuardada.lugar), ...yaGuardada }
        : null,
  };
}

export type ClaveGuardado<E, B = never> = ReturnType<typeof useClaveGuardado<E, B>>;
