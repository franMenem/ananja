"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { AccionesForm } from "@/components/ui/acciones-form";
import { CLASE_CAJA_MONTO, CLASE_INPUT_MONTO_GRANDE } from "@/components/ui/campo";
import { CamposBloqueables } from "@/components/ui/campos-bloqueables";
import { ErrorDeGuardado } from "@/components/ui/error-de-guardado";
import { useClaveGuardado } from "@/components/ui/use-clave-guardado";
import { useDevolverFoco } from "@/components/ui/use-devolver-foco";
import { useEnvio } from "@/components/ui/use-envio";
import { MontoInput } from "@/components/monto-input";
import { CamposPagoCaja } from "@/components/pagos/campos-pago-caja";
import { convertirUsdAPesos } from "@/lib/dominio/calculos";
import { traducirErrorRpc } from "@/lib/dominio/errores-rpc";
import { argsRegistrarPagoDeuda, registrarPagoDeuda } from "@/lib/deudas";
import { hoyISO } from "@/lib/fechas";
import { formatMonto, formatMontoDisplay, parseMontoInput, mismoMonto } from "@/lib/money";
import { createClient } from "@/lib/supabase/client";
import type { ArgsUnaVez } from "@/lib/guardar-una-vez";
import type { Enums } from "@/lib/types";

type MedioPago = Enums<"medio_pago">;
type Moneda = "USD" | "ARS";

const ERRORES_PAGO_DEUDA: Record<string, string> = {
  MONTO_INVALIDO: "Ingresá un monto válido.",
  MONTO_CAJA_INVALIDO: "Ingresá cuántos pesos salen de la cuenta.",
  PAGO_EXCEDE_SALDO: "El pago supera lo que resta de la deuda.",
  DEUDA_NO_ENCONTRADA: "Esta deuda ya no existe.",
  DEUDA_YA_SALDADA: "Esta deuda ya está saldada.",
  NO_AUTORIZADO: "No tenés permiso para esto.",
};

type PagoDeudaFormProps = {
  deudaId: string;
  moneda: Moneda;
  /** Restante en la moneda de la deuda — precarga el monto para que pagar
   * todo de una sea un solo tap. */
  restanteCentavos: number;
  /** Dólar de la versión de precios vigente, para prefijar "Pesos que salen
   * de la caja" en una deuda USD — `null` sin versión cargada (el campo
   * queda vacío, editable a mano). */
  dolarCentavos: number | null;
};

/**
 * Formulario de un pago sobre una deuda del negocio
 * (`supabase/migrations/0027_pagos_deuda.sql`): monto precargado con el
 * restante (pagarlo todo de una es un solo tap), fecha, caja (mismo
 * selector que `/comprobantes/[id]/cobro`), nota. Una deuda en USD agrega
 * un segundo campo — "Pesos que salen de la caja" — porque lo que se paga
 * (USD) y lo que sale de la caja (pesos) son montos distintos; para ARS el
 * RPC fuerza que sean el mismo monto, así que no hace falta pedirlo.
 */
export function PagoDeudaForm({
  deudaId,
  moneda,
  restanteCentavos,
  dolarCentavos,
}: PagoDeudaFormProps) {
  const router = useRouter();
  const [montoInput, setMontoInput] = useState(formatMontoDisplay(restanteCentavos));
  const [montoCajaInput, setMontoCajaInput] = useState(() =>
    moneda === "USD" && dolarCentavos !== null
      ? formatMontoDisplay(convertirUsdAPesos(restanteCentavos, dolarCentavos))
      : "",
  );
  const [montoCajaTocado, setMontoCajaTocado] = useState(false);
  const [medioPago, setMedioPago] = useState<MedioPago | null>(null);
  const [fecha, setFecha] = useState(hoyISO());
  const [nota, setNota] = useState("");
  const envio = useEnvio();
  const c = useClaveGuardado<ArgsUnaVez<"registrar_pago_deuda">>();
  const recordarFoco = useDevolverFoco(envio.ocupado);
  const [formError, setFormError] = useState<string | null>(null);

  function handleMontoChange(value: string) {
    setMontoInput(value);

    // Recalcula "Pesos que salen de la caja" mientras el usuario no la haya
    // tocado a mano — apenas la edita, deja de seguir al monto en USD.
    if (moneda === "USD" && !montoCajaTocado && dolarCentavos !== null) {
      const montoUsd = parseMontoInput(value);
      setMontoCajaInput(
        montoUsd !== null && montoUsd > 0
          ? formatMontoDisplay(convertirUsdAPesos(montoUsd, dolarCentavos))
          : "",
      );
    }
  }

  /** Valida y arma lo que se manda; `null` si hay un error (ya a la vista). */
  function armar(): ArgsUnaVez<"registrar_pago_deuda"> | null {
    const montoCentavos = parseMontoInput(montoInput);
    if (montoCentavos === null || montoCentavos <= 0) {
      setFormError("Ingresá un monto válido.");
      return null;
    }
    if (montoCentavos > restanteCentavos) {
      setFormError("El pago supera lo que resta de la deuda.");
      return null;
    }
    if (!medioPago) {
      setFormError("Elegí de qué cuenta sale la plata.");
      return null;
    }

    let montoCajaCentavos: number | undefined;
    if (moneda === "USD") {
      const parsed = parseMontoInput(montoCajaInput);
      if (parsed === null || parsed <= 0) {
        setFormError("Ingresá cuántos pesos salen de la cuenta.");
        return null;
      }
      montoCajaCentavos = parsed;
    }

    return argsRegistrarPagoDeuda({
      deudaId,
      montoCentavos,
      medioPago,
      fecha,
      montoCajaCentavos,
      nota: nota.trim() || undefined,
    });
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);
    // Reintentar no vuelve a validar: lo que resta puede haber bajado ya.
    const args = c.envioAReintentar() ?? armar();
    if (!args || !envio.empezar()) return;
    recordarFoco();

    const { error } = await registrarPagoDeuda(createClient(), c.clave(), args);
    const que = c.recibir(error, args, { nombre: "Deudas", href: "/plata/deudas" });
    if (que === "exito") {
      envio.completar();
      router.push("/plata/deudas");
      router.refresh();
      return;
    }
    if (que === "error") {
      setFormError(
        traducirErrorRpc(error!.message, ERRORES_PAGO_DEUDA, "No se pudo registrar el pago. Probá de nuevo."),
      );
    }
    envio.liberar();
  }

  /** Cambia un campo: tras un corte, el botón vuelve a decir "Guardar". */
  function tocar<T>(poner: (valor: T) => void) {
    return (valor: T) => {
      poner(valor);
      c.editar();
    };
  }

  function vaciarCampos() {
    setMontoCajaTocado(false);
    handleMontoChange(formatMontoDisplay(restanteCentavos));
    setMontoCajaInput(
      moneda === "USD" && dolarCentavos !== null
        ? formatMontoDisplay(convertirUsdAPesos(restanteCentavos, dolarCentavos))
        : "",
    );
    setMedioPago(null);
    setFecha(hoyISO());
    setNota("");
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5 pb-8">
      <CamposBloqueables bloqueado={envio.ocupado}>
      <CamposPagoCaja
        idPrefix="pago"
        tituloSeccion="¿Cuánto pagás?"
        montoLabel={moneda === "USD" ? "USD que pagás" : "Monto"}
        montoValue={montoInput}
        onMontoChange={(valor) => {
          // Sin cambio de valor es solo el formato al salir: no pisa la caja ni cuenta como edición.
          if (mismoMonto(montoInput, valor)) return setMontoInput(valor);
          handleMontoChange(valor);
          c.editar();
        }}
        montoSimbolo={moneda === "USD" ? "USD" : "$"}
        captionMonto={`Resta ${formatMonto(moneda, restanteCentavos)}.`}
        medioLabel="¿De qué cuenta sale la plata?"
        medioValue={medioPago}
        onMedioChange={tocar(setMedioPago)}
        fecha={fecha}
        onFechaChange={tocar(setFecha)}
        nota={nota}
        onNotaChange={tocar(setNota)}
        extra={
          moneda === "USD" && (
            <div className="flex flex-col gap-2">
              <MontoInput
                id="pago-monto-caja"
                label="Pesos que salen de la cuenta"
                value={montoCajaInput}
                onChange={(valor) => {
                  setMontoCajaTocado(true);
                  setMontoCajaInput(valor);
                  if (!mismoMonto(montoCajaInput, valor)) c.editar();
                }}
                required
                placeholder="0,00"
                cajaClassName={CLASE_CAJA_MONTO}
                inputClassName={CLASE_INPUT_MONTO_GRANDE}
              />
              {dolarCentavos === null && (
                <p className="text-[14px] text-text-muted">
                  Sin dólar de referencia cargado — completá el monto a mano.
                </p>
              )}
            </div>
          )
        }
      />

      </CamposBloqueables>

      <ErrorDeGuardado
        error={formError ? { mensaje: formError } : null}
        guardado={c}
        ocupado={envio.ocupado}
        onCargarOtro={() => {
          c.cargarOtro(vaciarCampos);
          setFormError(null);
        }}
      />

      <AccionesForm
        etiqueta={c.reintentar ? "Reintentar" : "Registrar pago"}
        cargando={envio.ocupado}
        cancelarHref="/plata/deudas"
      />
    </form>
  );
}
