import { DetalleFeria } from "@/components/ferias/detalle-feria";
import { Aviso } from "@/components/ui/aviso";
import { VolverLink } from "@/components/volver-link";
import { leerCuentasFeria } from "@/lib/data/ferias-admin";
import { listarProductosDeParticipante, obtenerFeria, type ProductoParticipanteRow } from "@/lib/data/ferias";
import { listarProductos, listarRevendedorasActivas } from "@/lib/data/revendedores";
import { OPERACION_YA_GUARDADA } from "@/lib/dominio/corte";
import { mensajeErrorFeria } from "@/lib/dominio/feria";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** `/ferias/[id]` — una feria: totales, participantes y sus acciones. */
export default async function FeriaPage({ params, searchParams }: PageProps<"/ferias/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  // `?errorDegustacion=CODIGO`: la entrega se guardó pero la degustación no (EntregaForm).
  const codigoErrorDegustacion = typeof sp.errorDegustacion === "string" ? sp.errorDegustacion : null;
  const supabase = await createClient();
  const { data: completa, error } = await obtenerFeria(supabase, id);

  if (!completa) {
    return (
      <div className="flex flex-col gap-6 pb-8">
        <VolverLink href="/ferias" label="ferias" />
        {error ? (
          <Aviso role="alert">{error}</Aviso>
        ) : (
          <p className="text-[16px] text-text-muted">No encontramos esta feria.</p>
        )}
      </div>
    );
  }

  const [revendedoras, productos, cuentas, porPersona] = await Promise.all([
    listarRevendedorasActivas(supabase),
    listarProductos(supabase),
    leerCuentasFeria(supabase, id, completa.participantes),
    Promise.all(
      completa.participantes
        .filter((p) => p.vendedor_id)
        .map(async (p) => {
          const vendedorId = p.vendedor_id as string;
          const r = await listarProductosDeParticipante(supabase, id, vendedorId);
          return [vendedorId, r.error ? null : r.data] as const;
        }),
    ),
  ]);
  const productosPorPersona: Record<string, ProductoParticipanteRow[] | null> = Object.fromEntries(porPersona);

  return (
    <div className="flex flex-col gap-4">
      <VolverLink href="/ferias" label="ferias" />
      <DetalleFeria
        feria={completa.feria}
        participantes={completa.participantes}
        productosPorPersona={productosPorPersona}
        cuentas={cuentas}
        revendedoras={revendedoras.error ? null : revendedoras.data}
        productosActivos={productos.error ? null : productos.data.map((p) => ({ id: p.id, nombre: p.nombre }))}
        avisoDegustacion={
          !codigoErrorDegustacion
            ? null
            : codigoErrorDegustacion === OPERACION_YA_GUARDADA
              ? "Las botellas se cargaron. La degustación ya estaba guardada, con lo que habías puesto antes: revisala acá."
              : `Las botellas se cargaron, pero la degustación no: ${mensajeErrorFeria(codigoErrorDegustacion)} Cargala desde la ficha de la feria.`
        }
      />
    </div>
  );
}
