import Link from "next/link";

import { ChipFiltroMovimientos } from "@/components/stock/movimientos/chip-filtro-movimientos";
import { CuadreStock, nombreDePresentacion } from "@/components/stock/movimientos/cuadre-stock";
import { ListaMovimientosStockEliminados } from "@/components/stock/movimientos/lista-eliminados";
import { SelectorPeriodo } from "@/components/stock/movimientos/selector-periodo";
import { TablaMovimientosStock } from "@/components/stock/movimientos/tabla-movimientos-stock";
import { PieMovimientos } from "@/components/stock/movimientos/ver-mas-movimientos";
import { BOTON_SECUNDARIO } from "@/components/ui/boton";
import { EncabezadoPantalla } from "@/components/ui/encabezado-pantalla";
import type { HistorialStock, QuienDeMovimientos, EntregaParaMovimientos } from "@/lib/data/movimientos-stock";
import type { MovimientoStockBorrado } from "@/lib/data/stock";
import {
  armarCuadre,
  etiquetaTipo,
  filtrarMovimientos,
  type FilaMovimiento,
  hrefMovimientos,
  type FiltroMovimientos,
  prepararFilas,
  rangoPeriodo,
  sumaDeFilas,
} from "@/lib/dominio/cuadre-stock";
import { fechaArgentinaDeTimestamp } from "@/lib/fechas";

/**
 * "¿Por qué tengo las botellas que tengo?": arriba el cuadre por tamaño del
 * período (había + entraron − entregas − ventas + devoluciones − otras =
 * hay), abajo la lista de movimientos filtrable tocando un número. Todo se
 * arma en el servidor desde UNA lectura del historial (`lib/dominio/cuadre-stock.ts`).
 */
/**
 * Pantalla de `/stock/movimientos` ya con los datos leídos: así se puede
 * montar con datos de prueba sin tocar la base. `resolverQuien` recibe las
 * filas visibles y devuelve los nombres (en la página real, consultas a
 * Supabase).
 */
export async function VistaMovimientosStock({
  historial,
  borrados: borradosTodos,
  pedido,
  hoy,
  resolverQuien,
}: {
  historial: { data: HistorialStock | null; error: string | null };
  borrados: MovimientoStockBorrado[];
  pedido: FiltroMovimientos;
  hoy: string;
  resolverQuien: (
    visibles: FilaMovimiento[],
    entregas: ReadonlyMap<string, EntregaParaMovimientos>,
  ) => Promise<QuienDeMovimientos>;
}) {
  const encabezado = <EncabezadoPantalla titulo="Movimientos" pregunta="¿Por qué tengo las botellas que tengo?" />;

  if (historial.error || !historial.data) {
    return (
      <div className="flex flex-col gap-5 pb-8">
        {encabezado}
        <p role="alert" className="text-[16px] text-accent">
          No se pudo cargar el historial.
        </p>
      </div>
    );
  }

  const { movimientos, entregas, presentaciones } = historial.data;
  const rango = rangoPeriodo(pedido.periodo, hoy);
  const automaticas = new Set(entregas.filter((e) => e.automatica).map((e) => e.id));
  const entregasPorId = new Map(entregas.map((e) => [e.id, e]));
  const filas = prepararFilas(movimientos, automaticas);

  // Un tamaño que no existe se ignora.
  const productoId = presentaciones.some((p) => p.productoId === pedido.productoId) ? pedido.productoId : "";
  const filtro = { ...pedido, productoId };

  const cuadre = armarCuadre(
    filas,
    presentaciones.map((p) => p.productoId),
    rango,
  );
  const nombresProducto = new Map(presentaciones.map((p) => [p.productoId, nombreDePresentacion(p)]));

  const lista = filtrarMovimientos(filas, rango, filtro);
  const visibles = lista.slice(0, filtro.limite);
  const quien = await resolverQuien(visibles, entregasPorId);

  // Si "Hay hoy" no es lo que dice `v_stock_actual` es porque algo se cargó entre las dos lecturas.
  const desfasado =
    rango.incluyeHoy &&
    cuadre.filas.some((f) => f.hay !== (presentaciones.find((p) => p.productoId === f.productoId)?.stock ?? 0));

  const eliminados =
    filtro.productoId || filtro.tipo
      ? []
      : borradosTodos.filter((b) => {
          const dia = fechaArgentinaDeTimestamp(b.borrado_at);
          return (rango.desde === null || dia >= rango.desde) && dia <= rango.hasta;
        });

  const nombreTamano = filtro.productoId ? (nombresProducto.get(filtro.productoId) ?? null) : null;
  const textoVacio =
    filtro.productoId || filtro.tipo
      ? `No hay movimientos${filtro.tipo ? ` de tipo ${etiquetaTipo(filtro.tipo)}` : ""}${nombreTamano ? ` de ${nombreTamano}` : ""} en este período.`
      : "No hubo movimientos en este período.";

  return (
    <div className="flex flex-col gap-5 pb-8">
      {encabezado}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <SelectorPeriodo filtro={filtro} rango={rango} />
        <Link prefetch={false} href="/stock/nuevo?tipo=egreso" className={`${BOTON_SECUNDARIO} inline-flex px-5`}>
          − Sacar botellas
        </Link>
      </div>

      <CuadreStock cuadre={cuadre} presentaciones={presentaciones} rango={rango} filtro={filtro} />

      {desfasado && (
        <p role="status" className="text-[14px] text-text-muted">
          El depósito cambió mientras se cargaba la pantalla. Actualizá.
        </p>
      )}
      {quien.incompleto && (
        <p role="status" className="text-[14px] text-text-muted">
          No se pudo cargar quién tiene cada una.
        </p>
      )}

      <div className="flex flex-col gap-3">
        {/* Oculto: el título de la pantalla ya dice "Movimientos". */}
        <h2 className="sr-only">Movimientos</h2>
        <ChipFiltroMovimientos filtro={filtro} nombreTamano={nombreTamano} />
        {lista.length === 0 ? (
          <div className="flex flex-col items-start gap-1">
            <p className="text-[16px] text-text-muted">{textoVacio}</p>
            {(filtro.productoId || filtro.tipo) && (
              <Link
                prefetch={false}
                scroll={false}
                href={hrefMovimientos({ productoId: "", tipo: "" }, filtro)}
                className="inline-flex min-h-11 items-center text-[15px] font-medium text-primary underline underline-offset-4"
              >
                Quitar filtro
              </Link>
            )}
          </div>
        ) : (
          <>
            <TablaMovimientosStock
              filas={visibles}
              nombresProducto={nombresProducto}
              entregas={entregasPorId}
              quien={quien}
            />
            <PieMovimientos
              filtro={filtro}
              mostrando={visibles.length}
              total={lista.length}
              suman={filtro.tipo ? sumaDeFilas(lista) : null}
            />
          </>
        )}
      </div>

      <ListaMovimientosStockEliminados borrados={eliminados} />
    </div>
  );
}
