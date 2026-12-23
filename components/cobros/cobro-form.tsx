"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { AccionesForm } from "@/components/ui/acciones-form";
import { CamposBloqueables } from "@/components/ui/campos-bloqueables";
import { ErrorDeGuardado } from "@/components/ui/error-de-guardado";
import { useClaveGuardado } from "@/components/ui/use-clave-guardado";
import { useDevolverFoco } from "@/components/ui/use-devolver-foco";
import { useEnvio } from "@/components/ui/use-envio";
import { CamposPagoCaja } from "@/components/pagos/campos-pago-caja";
import { argsRegistrarCobro, registrarCobro } from "@/lib/cobros";
import { traducirErrorRpc } from "@/lib/dominio/errores-rpc";
import { hoyISO } from "@/lib/fechas";
import { formatCentavos, formatMontoDisplay, parseMontoInput, mismoMonto } from "@/lib/money";
import { createClient } from "@/lib/supabase/client";
import type { ArgsUnaVez } from "@/lib/guardar-una-vez";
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
  const envio = useEnvio();
  const c = useClaveGuardado<ArgsUnaVez<"registrar_cobro">>();
  const recordarFoco = useDevolverFoco(envio.ocupado);
  const [formError, setFormError] = useState<string | null>(null);
  const lugar = { nombre: "la venta", href: volverA };

  /** Valida y arma lo que se manda; `null` si hay un error (ya a la vista). */
  function armar(): ArgsUnaVez<"registrar_cobro"> | null {
    const montoCentavos = parseMontoInput(montoInput);
    const invalido =
      montoCentavos === null || montoCentavos <= 0
        ? "Ingresá un monto válido."
        : montoCentavos > deudaCentavos
          ? "El cobro supera lo que debe."
          : !medioPago
            ? "Elegí un medio de pago."
            : null;
    if (invalido) {
      setFormError(invalido);
      return null;
    }
    return argsRegistrarCobro({
      comprobanteId,
      montoCentavos: montoCentavos!,
      medioPago: medioPago!,
      fecha,
      nota: nota.trim() || undefined,
    });
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);
    // Reintentar no vuelve a validar: la deuda leída puede haber bajado ya.
    const args = c.envioAReintentar() ?? armar();
    if (!args || !envio.empezar()) return;
    recordarFoco();

    const { error } = await registrarCobro(createClient(), c.clave(), args);
    const que = c.recibir(error, args, lugar);
    if (que === "exito") {
      envio.completar();
      router.push(volverA);
      router.refresh();
      return;
    }
    if (que === "error") {
      setFormError(traducirErrorRpc(error!.message, ERRORES, "No se pudo registrar el cobro. Probá de nuevo."));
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
    setMontoInput(formatMontoDisplay(deudaCentavos));
    setMedioPago(null);
    setFecha(hoyISO());
    setNota("");
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5 pb-8">
      <CamposBloqueables bloqueado={envio.ocupado}>
      <CamposPagoCaja
        idPrefix="cobro"
        tituloSeccion="¿Cuánto cobraste?"
        montoLabel="Monto"
        montoValue={montoInput}
        onMontoChange={(texto) => {
            setMontoInput(texto);
            if (!mismoMonto(montoInput, texto)) c.editar();
          }}
        captionMonto={`Debe ${formatCentavos(deudaCentavos)}.`}
        medioLabel="¿Cómo te pagaron?"
        medioValue={medioPago}
        onMedioChange={tocar(setMedioPago)}
        fecha={fecha}
        onFechaChange={tocar(setFecha)}
        nota={nota}
        onNotaChange={tocar(setNota)}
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
        etiqueta={c.reintentar ? "Reintentar" : "Registrar cobro"}
        cargando={envio.ocupado}
        cancelarHref={volverA}
      />
    </form>
  );
}
