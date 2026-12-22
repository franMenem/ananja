import { ResumenInsumo } from "@/components/stock/insumos/resumen-insumo";
import { TablaHistorialInsumo } from "@/components/stock/insumos/tabla-historial-insumo";
import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";
import { EncabezadoPantalla } from "@/components/ui/encabezado-pantalla";
import { LinkBoton } from "@/components/ui/link-boton";
import { Tarjeta } from "@/components/ui/tarjeta";
import { VolverLink } from "@/components/volver-link";
import { obtenerInsumo } from "@/lib/data/insumos";
import { obtenerRecetasYPresentaciones } from "@/lib/data/stock";
import { alcanceDeInsumo, formatCantidadConUnidad, historialConSaldo } from "@/lib/dominio/insumos";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function InsumoDetailPage({
  params,
}: PageProps<"/stock/insumos/[id]">) {
  const { id } = await params;
  const supabase = await createClient();

  let detalle: Awaited<ReturnType<typeof obtenerInsumo>> = null;
  let errorMensaje: string | null = null;
  let recetasYProductos: Awaited<ReturnType<typeof obtenerRecetasYPresentaciones>> = { recetas: [], productos: [] };
  try {
    [detalle, recetasYProductos] = await Promise.all([
      obtenerInsumo(supabase, id),
      obtenerRecetasYPresentaciones(supabase),
    ]);
  } catch (err) {
    errorMensaje = err instanceof Error ? err.message : "No se pudo cargar el insumo.";
  }

  if (errorMensaje || !detalle) {
    return (
      <div className="flex flex-col gap-6 pb-8">
        <VolverLink href="/stock/insumos" label="insumos" corto />
        {errorMensaje ? (
          <p role="alert" className="text-[16px] text-accent">
            {errorMensaje}
          </p>
        ) : (
          <p className="text-[16px] text-text-muted">No encontramos el insumo.</p>
        )}
      </div>
    );
  }

  const { insumo, stock, movimientos, aceitePorPedido } = detalle;

  const { renglones, saldoFinal, saldoCierra } = historialConSaldo(movimientos);
  // Desactivado: no está en `v_stock_insumos`, el "Queda" es la suma de los movimientos.
  const queda = stock?.stock ?? saldoFinal;
  const cierra = saldoCierra(queda);
  const alcance = alcanceDeInsumo({
    insumoId: insumo.id,
    stock: queda,
    recetas: recetasYProductos.recetas,
    productos: recetasYProductos.productos,
  });

  return (
    <div className="flex w-full min-w-0 flex-col gap-6 pb-8">
      <VolverLink href="/stock/insumos" label="insumos" corto />

      <EncabezadoPantalla
        titulo={insumo.nombre}
        pregunta="¿Cuánto queda y qué pasó con este insumo?"
        acciones={
          <div
            className={`grid w-full grid-cols-1 gap-2 md:w-auto ${insumo.tipo === "envase" ? "" : "min-[400px]:grid-cols-2"}`}
          >
            {/* Los envases los pone el proveedor: no se compran desde acá. */}
            {insumo.tipo !== "envase" && (
              <LinkBoton prefetch={false} href="/stock/insumos/factura" className={`${BOTON_PRIMARIO} flex px-4`}>
                Cargar compra
              </LinkBoton>
            )}
            <LinkBoton prefetch={false} href="/stock/insumos/ajuste" className={`${BOTON_SECUNDARIO} flex px-4`}>
              Ajustar
            </LinkBoton>
          </div>
        }
      />

      <ResumenInsumo
        insumoId={insumo.id}
        queda={queda}
        unidad={insumo.unidad}
        umbralMinimo={insumo.umbral_minimo}
        alcance={alcance}
      />

      {renglones.length === 0 ? (
        <Tarjeta como="section" aria-labelledby="insumo-historial">
          <h2 id="insumo-historial" className="text-[20px] leading-tight font-semibold text-text">
            Historial
          </h2>
          <p className="py-3 text-[16px] text-text-muted">Todavía no hay movimientos de este insumo.</p>
        </Tarjeta>
      ) : (
        <>
          <TablaHistorialInsumo
            renglones={renglones}
            unidad={insumo.unidad}
            nombreInsumo={insumo.nombre}
            aceitePorPedido={aceitePorPedido}
            mostrarSaldo={cierra}
            esMateriaPrima={insumo.tipo === "materia_prima"}
          />
          <p className="text-[14px] text-text-muted">
            {cierra
              ? `Suma de todos los movimientos = ${formatCantidadConUnidad(saldoFinal, insumo.unidad)}, lo que queda hoy.`
              : `La suma de los movimientos (${formatCantidadConUnidad(saldoFinal, insumo.unidad)}) no coincide con lo que queda hoy (${formatCantidadConUnidad(queda, insumo.unidad)}), por eso no mostramos "Queda después".`}
          </p>
        </>
      )}
    </div>
  );
}
