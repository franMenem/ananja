import { BOTON_PRIMARIO } from "@/components/ui/boton";

import { EncabezadoPantalla } from "@/components/ui/encabezado-pantalla";
import { TablaDeudasPendientes, TablaDeudasSaldadas } from "@/components/plata/tablas-deudas";
import { VolverLink } from "@/components/volver-link";
import { listarDeudasConSaldo } from "@/lib/deudas";
import { deudaSigueDebiendose } from "@/lib/dominio/deudas";
import { createClient } from "@/lib/supabase/server";
import { LinkBoton } from "@/components/ui/link-boton";

export const dynamic = "force-dynamic";

export default async function DeudasPage() {
  const supabase = await createClient();
  const { data: deudas, error } = await listarDeudasConSaldo(supabase);

  const pendientes = deudas.filter((d) => deudaSigueDebiendose(d.saldadaEn, d.restanteCentavos));
  const saldadas = deudas.filter((d) => !deudaSigueDebiendose(d.saldadaEn, d.restanteCentavos));

  return (
    <div className="flex min-w-0 flex-col gap-6 pb-8">
      <VolverLink href="/plata" label="plata" />

      <EncabezadoPantalla
        titulo="Deudas"
        pregunta="¿Qué debe Ananja y cuánto falta pagar?"
        acciones={
          <LinkBoton prefetch={false} href="/plata/deudas/nueva" className={`${BOTON_PRIMARIO} flex gap-2 px-4`}>
            + Nueva deuda
          </LinkBoton>
        }
      />

      {error ? (
        <p role="alert" className="text-[16px] text-accent">
          {error}
        </p>
      ) : (
        <>
          <TablaDeudasPendientes deudas={pendientes} />
          <TablaDeudasSaldadas deudas={saldadas} />
        </>
      )}
    </div>
  );
}
