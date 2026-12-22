"use client";

import { AccionesForm } from "@/components/ui/acciones-form";
import { ErrorDeGuardado } from "@/components/ui/error-de-guardado";
import type { LugarCorte } from "@/lib/dominio/corte";

type AccionesGuardarProps = {
  submitting: boolean;
  uploading: boolean;
  formError: { mensaje: string; lugar?: LugarCorte } | null;
  resumenDescuento: string;
  /** "Guardar venta" al crear, "Guardar cambios" al editar. */
  etiqueta: string;
  cancelarHref: string;
};

/** Error del formulario (con link a Ventas si fue un corte), botón de
 * guardar y resumen de lo que se descuenta del depósito — extraído de
 * `components/comprobante-form.tsx`. */
export function AccionesGuardar({
  submitting,
  uploading,
  formError,
  resumenDescuento,
  etiqueta,
  cancelarHref,
}: AccionesGuardarProps) {
  return (
    <>
      <ErrorDeGuardado error={formError} />

      <AccionesForm
        etiqueta={etiqueta}
        cargando={submitting}
        disabled={uploading}
        cancelarHref={cancelarHref}
        fija
        nota={resumenDescuento ? `Descuenta ${resumenDescuento} del depósito.` : undefined}
      />
    </>
  );
}
