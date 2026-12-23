import { useRef, useState } from "react";

import { conLimite } from "@/lib/con-limite";
import { esCorte, MENSAJE_NO_SABEMOS } from "@/lib/dominio/corte";
import { traducirErrorRpc } from "@/lib/dominio/errores-rpc";

type ResultadoRpc = { error: { message: string; code?: string | null } | null };

type OpcionesEjecutar = {
  erroresPorCodigo: Record<string, string>;
  mensajeErrorGenerico: string;
  /** Códigos de error que en realidad significan "ya no hay nada que hacer
   * acá" (otra persona ya lo resolvió) — en vez de mostrarse como error,
   * disparan `onExito` igual que un guardado exitoso, sin mensaje. */
  codigosSilenciosos?: string[];
  /** Qué decir si venció o se cortó (no se sabe si se hizo). */
  mensajeSinRespuesta?: string;
  /** Se llama tanto en el éxito real como en un código silencioso — el
   * caller decide qué cerrar/refrescar (`cerrar()`, `refrescarTareas()`,
   * `router.refresh()`, resets propios como `motivo`). */
  onExito: () => void;
};

/**
 * Ciclo enviar→error→refrescar de las acciones rápidas de Tareas
 * (`ConfirmarPagoRapido`, `ConfirmarDepositoRapido`, `ResolverPago`):
 * guardando + error + una `ejecutar` que llama al RPC, traduce el error con
 * `traducirErrorRpc` si corresponde mostrarlo, o llama a `onExito` si el RPC
 * dio OK o devolvió un código de "ya resuelto". No sabe nada de montos ni de
 * tope (eso es `useAccionRapidaMonto`, para `DepositarRapido`) ni de abrir/
 * cerrar una hoja en particular — `abrir`/`cerrar`/`abierto` quedan acá
 * porque los tres casos con `BottomSheet` los necesitan igual, pero
 * `ResolverPago` (que vive en su propia página, sin hoja) simplemente no los
 * usa.
 */
export function useAccionRapida() {
  const enVuelo = useRef(false);
  const [abierto, setAbierto] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function abrir() {
    setError(null);
    setAbierto(true);
  }

  function cerrar() {
    setAbierto(false);
  }

  async function ejecutar(rpcCall: () => PromiseLike<ResultadoRpc>, opts: OpcionesEjecutar) {
    if (enVuelo.current) return;
    enVuelo.current = true;
    setGuardando(true);
    setError(null);
    // `rpcCall` se llama adentro de la promesa: si lanza, también es un corte.
    const { error: rpcError } = await conLimite(Promise.resolve().then(rpcCall));
    enVuelo.current = false;
    setGuardando(false);

    if (rpcError) {
      if (opts.codigosSilenciosos?.includes(rpcError.message)) {
        opts.onExito();
        return;
      }
      const conocido = traducirErrorRpc(rpcError.message, opts.erroresPorCodigo, "");
      setError(
        conocido ||
          (esCorte(rpcError) || rpcError.code === "57014"
            ? (opts.mensajeSinRespuesta ?? MENSAJE_NO_SABEMOS)
            : opts.mensajeErrorGenerico),
      );
      return;
    }

    opts.onExito();
  }

  return { abierto, abrir, cerrar, guardando, error, setError, ejecutar };
}
