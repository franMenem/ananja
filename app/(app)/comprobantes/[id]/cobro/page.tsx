import { notFound } from "next/navigation";

import { FormPage } from "@/components/app/form-page";
import { CobroForm } from "@/components/cobros/cobro-form";
import { ReintentarBoton } from "@/components/mi/reintentar-boton";
import { Aviso } from "@/components/ui/aviso";
import { obtenerDeudaComprobante } from "@/lib/data/comprobantes";
import { esUuid } from "@/lib/dominio/invitaciones";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function CobroComprobantePage({
  params,
}: PageProps<"/comprobantes/[id]/cobro">) {
  const { id } = await params;
  // Un id mal escrito no es una lectura caída: no hay venta que cobrar.
  if (!esUuid(id)) notFound();
  const supabase = await createClient();

  const { data: saldo, error } = await obtenerDeudaComprobante(supabase, id);

  const encabezado = {
    title: "Registrar cobro",
    pregunta: "¿Cuánto te pagaron y cómo?",
    backHref: `/comprobantes/${id}`,
    backLabel: "Volver a la venta",
  };

  if (error) {
    return (
      <FormPage {...encabezado}>
        <Aviso role="alert">{error}</Aviso>
        <ReintentarBoton />
      </FormPage>
    );
  }

  if (!saldo || saldo.deuda_centavos === null || saldo.deuda_centavos <= 0) {
    notFound();
  }

  return (
    <FormPage {...encabezado}>
      <CobroForm
        comprobanteId={id}
        deudaCentavos={saldo.deuda_centavos}
        volverA={`/comprobantes/${id}`}
      />
    </FormPage>
  );
}
