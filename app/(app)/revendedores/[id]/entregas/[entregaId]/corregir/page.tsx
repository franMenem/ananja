import { FormPage } from "@/components/app/form-page";
import { CorregirEntregaForm } from "@/components/revendedores/corregir-entrega-form";
import { Aviso } from "@/components/ui/aviso";
import { LinkBoton } from "@/components/ui/link-boton";
import { BOTON_SECUNDARIO } from "@/components/ui/boton";
import { leerLotesConStock } from "@/lib/data/lotes";
import { leerEntregaACorregir, listarProductos } from "@/lib/data/revendedores";
import { NOTA_AUTOMATICA, ventasPorItem } from "@/lib/dominio/corregir-entrega";
import { esUuid } from "@/lib/dominio/invitaciones";
import { hoyISO } from "@/lib/fechas";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** `/revendedores/[id]/entregas/[entregaId]/corregir`. Si algo no se pudo
 * leer, o la entrega no se puede corregir, se avisa y no hay formulario. */
export default async function CorregirEntregaPage({
  params,
}: PageProps<"/revendedores/[id]/entregas/[entregaId]/corregir">) {
  const { id, entregaId } = await params;
  const fichaHref = `/revendedores/${id}`;

  const sinFormulario = (mensaje: string, esError = false) => (
    <FormPage title="Corregir entrega" backHref={fichaHref} backLabel="Volver a la ficha">
      {esError ? <Aviso role="alert">{mensaje}</Aviso> : <p className="text-[16px] text-text-muted">{mensaje}</p>}
      <LinkBoton href={fichaHref} className={`${BOTON_SECUNDARIO} flex self-start px-4`}>
        Volver a la ficha
      </LinkBoton>
    </FormPage>
  );

  const NO_ENCONTRADA = "No encontramos esta entrega.";
  if (!esUuid(id) || !esUuid(entregaId)) return sinFormulario(NO_ENCONTRADA);

  const supabase = await createClient();
  const [lectura, productos, lotes] = await Promise.all([
    leerEntregaACorregir(supabase, entregaId),
    listarProductos(supabase),
    leerLotesConStock(supabase),
  ]);

  if (lectura.error) return sinFormulario("No se pudo cargar la entrega. Probá de nuevo.", true);
  const datos = lectura.data;
  if (!datos || datos.entrega.vendedor_id !== id) return sinFormulario(NO_ENCONTRADA);
  if (datos.entrega.automatica) return sinFormulario(NOTA_AUTOMATICA);
  if (datos.entrega.tipo !== "entrega") {
    return sinFormulario("Las devoluciones no se corrigen: eliminala y cargala de nuevo.");
  }
  if (productos.error || lotes.error || datos.items.length === 0) {
    return sinFormulario("No se pudieron cargar los datos para corregirla. Probá de nuevo.", true);
  }

  const vendido = ventasPorItem(datos.ventas);
  const items = datos.items.map((i) => ({
    id: i.id,
    productoId: i.producto_id,
    loteId: i.lote_id,
    cantidad: i.cantidad,
    costoCentavos: i.costo_ananja_unitario_centavos,
    vendidas: vendido.get(i.id)?.vendidas ?? 0,
  }));
  const primeraVenta = [...vendido.values()].map((v) => v.primeraFecha).sort()[0] ?? null;

  return (
    <FormPage title="Corregir entrega" pregunta="¿Qué hay que corregir?" backHref={fichaHref} backLabel="Volver a la ficha">
      <CorregirEntregaForm
        // Al volver a leer una entrega que cambió, el formulario arranca de nuevo.
        key={JSON.stringify([datos.entrega.fecha, items])}
        entregaId={entregaId}
        fechaOriginal={datos.entrega.fecha}
        items={items}
        productos={productos.data.map((p) => ({ id: p.id, nombre: p.nombre }))}
        lotes={lotes.data.map((l) => ({
          loteId: l.loteId,
          productoId: l.productoId,
          fecha: l.fecha,
          quedan: l.quedan,
          costoAnanjaCentavos: l.costoAnanjaCentavos,
        }))}
        primeraVenta={primeraVenta}
        hoy={hoyISO()}
        fichaHref={fichaHref}
      />
    </FormPage>
  );
}
