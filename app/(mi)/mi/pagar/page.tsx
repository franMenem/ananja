import { PagoForm } from "@/components/mi/pago-form";
import { ReintentarBoton } from "@/components/mi/reintentar-boton";
import { TituloFormularioEscritorio } from "@/components/mi/titulo-formulario";
import { SetFormHeader } from "@/components/page-header-context";
import { BOTON_SECUNDARIO } from "@/components/ui/boton";
import { MensajeError } from "@/components/ui/campo";
import { LinkBoton } from "@/components/ui/link-boton";
import { leerDeudaVendedor } from "@/lib/data/revendedores";
import { datosDelPago } from "@/lib/dominio/mi-tablas";
import { pagoEstado } from "@/lib/dominio/pagos-revendedor";
import { leerMiEncargado, listarPagosRevendedor } from "@/lib/revendedores";
import { sesionActual } from "@/lib/sesion-actual";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * `/mi/pagar` — "Pagar a {encargado}" / "Pagar a Ananja"
 * (0040_revendedores_pagos_precios.sql § 3): precarga el monto con lo que
 * debe menos lo que ya informó y espera confirmación. Si no se pudo leer la
 * deuda o los pagos, el monto arranca vacío; si no se pudo leer el encargado no
 * hay formulario (no se sabe a quién le paga).
 */
export default async function PagarPage() {
  const supabase = await createClient();
  const { vendedor: revendedor } = await sesionActual();

  if (!revendedor) {
    return <p className="text-[16px] text-text-muted">No encontramos tu cuenta de revendedora.</p>;
  }

  const [deuda, pagos, encargado] = await Promise.all([
    leerDeudaVendedor(supabase, revendedor.id),
    listarPagosRevendedor(supabase, revendedor.id),
    leerMiEncargado(supabase),
  ]);

  if (encargado.error) {
    return (
      <div className="mx-auto flex w-full max-w-[720px] flex-col gap-5">
        <SetFormHeader title="Pagar" backHref="/mi" backLabel="Volver al inicio" />
        <TituloFormularioEscritorio />
        <MensajeError>No se pudo cargar tu encargado, así que no sabemos a quién le pagás. Probá de nuevo.</MensajeError>
        <ReintentarBoton />
        <LinkBoton href="/mi" className={`${BOTON_SECUNDARIO} flex w-full px-4`}>
          Volver al inicio
        </LinkBoton>
      </div>
    );
  }

  const datos = datosDelPago(
    deuda.error ? null : (deuda.data ?? 0),
    pagos.error
      ? null
      : pagos.data.map((p) => ({ montoCentavos: p.monto_centavos, estado: pagoEstado(p.estado) })),
  );

  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-5">
      <TituloFormularioEscritorio pregunta="¿Cuánto le pasaste?" />
      <PagoForm vendedorId={revendedor.id} encargado={encargado.data} {...datos} />
    </div>
  );
}
