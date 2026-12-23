import { useRef, useState } from "react";

import { useClaveGuardado } from "@/components/ui/use-clave-guardado";
import type { LugarCorte } from "@/lib/dominio/corte";
import { traducirErrorRpc } from "@/lib/dominio/errores-rpc";
import { guardarUnaVez, type ArgsUnaVez } from "@/lib/guardar-una-vez";
import { formatMontoDisplay, mismoMonto } from "@/lib/money";
import { createClient } from "@/lib/supabase/client";

/** Resultado de validar el texto del monto contra un tope (disponible en
 * mano) — mismo shape que ya devuelve `validarMontoDeposito`
 * (lib/tareas.ts), con el campo del tope renombrado a `topeCentavos` (el
 * componente adapta con un wrapper de una línea al pasarle `validar` al
 * hook). */
type ResultadoValidacionMonto =
  | { tipo: "ok"; centavos: number }
  | { tipo: "excede"; centavos: number; topeCentavos: number }
  | { tipo: "invalido" };

type OperacionMonto = "registrar_deposito_cuenta" | "informar_deposito_cuenta";

type UseAccionRapidaMontoArgs<O extends OperacionMonto> = {
  operacion: O;
  /** Monto con el que arranca la hoja (`formatMontoDisplay`, lo hace el hook). */
  montoInicialCentavos: number;
  /** Valida el texto ingresado contra el tope actual. */
  validar: (texto: string, topeCentavos: number, permitirExceso: boolean) => ResultadoValidacionMonto;
  /** Arma los argumentos con lo que sea estado del componente (medio, foto).
   * `fecha` es la de hoy, fijada en el primer envío. `mensaje`: no se manda
   * nada y se muestra eso. No se llama al reintentar. */
  armar: (args: {
    centavos: number;
    permitirExceso: boolean;
    fecha: string;
    cortePendiente: boolean;
  }) => Promise<{ args: ArgsUnaVez<O> } | { mensaje: string }>;
  hoy: () => string;
  /** Código de error que significa "te pasaste del tope"
   * (`SALDO_INSUFICIENTE`) — dispara el estado "excede" en vez de mostrarse
   * como error de texto. */
  codigoExcede: string;
  /** Campo dentro de `error.details` (JSON) con el tope real cuando viene
   * `codigoExcede` ("disponible" / "saldo_centavos"). */
  campoTopeEnDetalle: string;
  erroresPorCodigo: Record<string, string>;
  mensajeErrorGenerico: string;
  /** Dónde mirar si se cortó. */
  lugar: LugarCorte;
  /** Vacía los campos del componente (no el monto: ese lo maneja el hook). */
  vaciar: () => void;
  /** Error de la base (no corte) que el componente quiera atender. */
  alError?: (codigo: string) => void;
  /** Se llama tras un guardado exitoso (`refrescarTareas` + `router.refresh()`). */
  onOk: () => void;
};

/**
 * Estado y flujo compartido de las hojas rápidas de monto de Tareas/Inicio
 * (`DepositarRapido` y "Avisé que la pasé"): monto precargado con el tope
 * pero editable, un estado "excede" con las acciones (Usar $tope / Guardar
 * igual / Revisar) cuando el monto escrito o la base dicen que se pasa del
 * tope, un `ref` que evita mandar dos veces con un doble toque, y la clave
 * contra duplicados: tras un corte, "Reintentar" manda lo mismo, y cerrar y
 * reabrir conserva lo escrito.
 */
export function useAccionRapidaMonto<O extends OperacionMonto>({
  operacion,
  montoInicialCentavos,
  validar,
  armar,
  hoy,
  codigoExcede,
  campoTopeEnDetalle,
  erroresPorCodigo,
  mensajeErrorGenerico,
  lugar,
  vaciar,
  alError,
  onOk,
}: UseAccionRapidaMontoArgs<O>) {
  const enviando = useRef(false);
  const [abierto, setAbierto] = useState(false);
  const clave = useClaveGuardado<ArgsUnaVez<O>>({ aLaVista: abierto });
  const [monto, setMonto] = useState(formatMontoDisplay(montoInicialCentavos));
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [excedeCentavos, setExcedeCentavos] = useState<number | null>(null);

  function reiniciar() {
    setMonto(formatMontoDisplay(montoInicialCentavos));
    setError(null);
    setExcedeCentavos(null);
  }

  function abrir() {
    // Con un corte sin resolver se conserva lo escrito.
    if (!clave.cortePendiente) reiniciar();
    setError(null);
    setAbierto(true);
  }

  function cerrar() {
    if (enviando.current) return;
    setAbierto(false);
    if (clave.cerrar()) vaciar();
  }

  /** Cambio a mano del monto. */
  function escribirMonto(texto: string) {
    setMonto(texto);
    if (!mismoMonto(monto, texto)) clave.editar();
  }

  async function enviar(opts?: { permitirExceso?: boolean; montoFijoCentavos?: number }) {
    if (enviando.current) return;
    setError(null);
    const permitirExceso = opts?.permitirExceso ?? false;
    // Reintentar (sin opciones) manda lo mismo: no valida ni vuelve a armar.
    const previo = opts ? null : clave.envioAReintentar();

    let centavos = opts?.montoFijoCentavos ?? 0;
    if (!previo && opts?.montoFijoCentavos === undefined) {
      const validacion = validar(monto, montoInicialCentavos, permitirExceso);
      if (validacion.tipo === "invalido") {
        setError("Revisá el monto.");
        return;
      }
      if (validacion.tipo === "excede") {
        setExcedeCentavos(validacion.topeCentavos);
        return;
      }
      centavos = validacion.centavos;
    }

    enviando.current = true;
    setGuardando(true);
    try {
      let args = previo;
      if (!args) {
        const armado = await armar({
          centavos,
          permitirExceso,
          fecha: clave.fijar("fecha", hoy),
          cortePendiente: clave.cortePendiente,
        });
        if ("mensaje" in armado) {
          setError(armado.mensaje);
          return;
        }
        args = armado.args;
      }

      const { error: rpcError } = await guardarUnaVez(createClient(), clave.clave(), operacion, args);
      const que = clave.recibir(rpcError, args, lugar);
      if (que === "exito") {
        setExcedeCentavos(null);
        setAbierto(false);
        vaciar();
        onOk();
        return;
      }
      if (que !== "error") {
        // El mensaje, "Reintentar" y "Cargar otro" los pone la clave.
        setExcedeCentavos(null);
        return;
      }
      if (rpcError!.message === codigoExcede) {
        let tope = 0;
        try {
          const detalle = JSON.parse(rpcError!.details || "{}") as Record<string, number | undefined>;
          tope = detalle[campoTopeEnDetalle] ?? 0;
        } catch {
          tope = 0;
        }
        setExcedeCentavos(tope);
        return;
      }
      alError?.(rpcError!.message);
      setError(traducirErrorRpc(rpcError!.message, erroresPorCodigo, mensajeErrorGenerico));
    } finally {
      enviando.current = false;
      setGuardando(false);
    }
  }

  /** "Usar $tope": guarda directamente ese monto (nunca puede "exceder" su
   * propio tope, así que no hace falta `permitirExceso`). */
  function usarExcedente() {
    if (excedeCentavos === null) return;
    setMonto(formatMontoDisplay(excedeCentavos));
    setExcedeCentavos(null);
    void enviar({ montoFijoCentavos: excedeCentavos });
  }

  /** "Revisar": vuelve del estado "excede" a editar el monto, sin guardar. */
  function descartarExceso() {
    setExcedeCentavos(null);
  }

  /** "Cargar otro": vacía todo y renueva la clave. */
  function cargarOtro() {
    clave.cargarOtro(() => {
      reiniciar();
      vaciar();
    });
    setError(null);
  }

  return {
    clave,
    abierto,
    abrir,
    cerrar,
    monto,
    setMonto: escribirMonto,
    guardando,
    error,
    setError,
    excedeCentavos,
    enviar,
    usarExcedente,
    descartarExceso,
    cargarOtro,
  };
}
