"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { AccionesForm } from "@/components/ui/acciones-form";
import { MensajeError } from "@/components/ui/campo";
import { CamposPagoCaja } from "@/components/pagos/campos-pago-caja";
import { registrarCobro } from "@/lib/cobros";
import { traducirErrorRpc } from "@/lib/dominio/errores-rpc";
import { hoyISO } from "@/lib/fechas";
import { formatCentavos, formatMontoDisplay, parseMontoInput } from "@/lib/money";
import { createClient } from "@/lib/supabase/client";
import type { Enums } from "@/lib/types";

type MedioPago = Enums<"medio_pago">;

const ERRORES: Record<string, string> = {
  MONTO_INVALIDO: "Ingresá un monto válido.",
  COBRO_EXCEDE_DEUDA: "El cobro supera lo que debe.",
  COMPROBANTE_NO_ENCONTRADO: "Esta venta ya no existe.",
  NO_AUTORIZADO: "No tenés permiso para esto.",
};

type CobroFormProps = {
  comprobanteId: string;
  deudaCentavos: number;
  /** A dónde volver tras guardar — el detalle del comprobante que originó
   * este cobro (US Ventas a crédito: siempre se llega acá desde ahí). */
  volverA: string;
};

/**
 * Formulario de un cobro posterior a una venta a crédito
 *: monto precargado con la deuda actual,
 * medio de pago propio (no heredado de la venta — decisión 2 del spec),
 * fecha, nota. Reutiliza `MedioPagoChips`, `hoyISO`,
 * `parseMontoInput`/`formatCentavos`/`formatMontoDisplay` — mismo criterio
 * de reuso que la sección Pago de `components/revendedores/carga-form.tsx`.
 */
export function CobroForm({ comprobanteId, deudaCentavos, volverA }: CobroFormProps) {
  const router = useRouter();
  const [montoInput, setMontoInput] = useState(formatMontoDisplay(deudaCentavos));
  const [medioPago, setMedioPago] = useState<MedioPago | null>(null);
  const [fecha, setFecha] = useState(hoyISO());
  const [nota, setNota] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  function handleRpcError(error: { message?: string }) {
    setFormError(traducirErrorRpc(error.message, ERRORES, "No se pudo registrar el cobro. Probá de nuevo."));
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);

    const montoCentavos = parseMontoInput(montoInput);
    if (montoCentavos === null || montoCentavos <= 0) {
      setFormError("Ingresá un monto válido.");
      return;
    }
    if (montoCentavos > deudaCentavos) {
      setFormError("El cobro supera lo que debe.");
      return;
    }
    if (!medioPago) {
      setFormError("Elegí un medio de pago.");
      return;
    }

    setSubmitting(true);
    try {
      const supabase = createClient();
      const { error } = await registrarCobro(supabase, {
        comprobanteId,
        montoCentavos,
        medioPago,
        fecha,
        nota: nota.trim() || undefined,
      });

      if (error) {
        handleRpcError(error);
        setSubmitting(false);
        return;
      }

      router.push(volverA);
      router.refresh();
    } catch {
      handleRpcError({});
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5 pb-8">
      <CamposPagoCaja
        idPrefix="cobro"
        tituloSeccion="¿Cuánto cobraste?"
        montoLabel="Monto"
        montoValue={montoInput}
        onMontoChange={setMontoInput}
        captionMonto={`Debe ${formatCentavos(deudaCentavos)}.`}
        medioLabel="¿Cómo te pagaron?"
        medioValue={medioPago}
        onMedioChange={setMedioPago}
        fecha={fecha}
        onFechaChange={setFecha}
        nota={nota}
        onNotaChange={setNota}
      />

      {formError && <MensajeError>{formError}</MensajeError>}

      <AccionesForm etiqueta="Registrar cobro" cargando={submitting} cancelarHref={volverA} />
    </form>
  );
}
