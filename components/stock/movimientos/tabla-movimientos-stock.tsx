import Link from "next/link";

import { EliminarMovimientoStockAccion } from "@/components/stock/eliminar-movimiento-stock-accion";
import { Pastilla, type VariantePastilla } from "@/components/ui/pastilla";
import type { EntregaParaMovimientos, QuienDeMovimientos } from "@/lib/data/movimientos-stock";
import {
  etiquetaTipo,
  motivoDeSalida,
  type FilaMovimiento,
  type TipoMovimientoStock,
} from "@/lib/dominio/cuadre-stock";
import { esMovimientoStockBorrable } from "@/lib/dominio/movimientos-stock";
import { formatDiaMesAbrev, formatFecha, formatFechaHora } from "@/lib/fechas";

// Mismo criterio que el cuadre: texto en el `td` (`CELDA`), contenido con
// botón/link en `p-0` (`CELDA_CON_BOTON`, el padding lo pone el hijo). Nunca
// `px-*` y `p-0` juntos en un mismo className.
const CELDA = "border-b border-line px-3 py-2 align-middle";
const CELDA_CON_BOTON = "border-b border-line p-0 align-middle";
const TH = "border-b border-line px-3 py-2 font-normal whitespace-normal";
const LINK = "inline-flex min-h-11 items-center text-text underline decoration-[#d0cec8] underline-offset-4";
const LINK_ACCION = "inline-flex min-h-11 items-center text-[15px] font-medium text-primary underline underline-offset-4";

// Angosto (tarjeta de menos de 48rem): quedan Fecha | Qué pasó | Cantidad.
// Cada fila es una grilla con anchos fijos (encabezado y cuerpo, a 0 px) y el
// borde va en la fila. "Qué pasó" llega hasta el borde derecho y la cantidad se
// apoya sobre su primer renglón (el de la pastilla, sin nada a la derecha). La
// celda de "Eliminar" cae debajo: así el botón y su hoja se montan una sola vez. Los `role` explícitos mantienen la
// tabla para el lector de pantalla aunque cambie el `display`.
const SOLO_ANCHO = "@max-3xl:hidden";
const SOLO_ANGOSTO = "@3xl:hidden";
const FILA_ANGOSTA =
  "@max-3xl:grid @max-3xl:grid-cols-[4.5rem_minmax(0,1fr)_4.75rem] @max-3xl:content-start @max-3xl:border-b @max-3xl:border-line";
const FECHA_ANGOSTA = "@max-3xl:col-start-1 @max-3xl:row-start-1 @max-3xl:row-span-2 @max-3xl:self-start @max-3xl:border-0 @max-3xl:pr-0";
const QUE_PASO_ANGOSTA = "@max-3xl:col-start-2 @max-3xl:row-start-1 @max-3xl:min-w-0 @max-3xl:border-0 @max-3xl:px-2";
// Solo en el cuerpo: en el encabezado "Qué pasó" y "Cantidad" van lado a lado.
const DETALLE_ANGOSTO = "@max-3xl:col-end-4 @max-3xl:pr-4";
const CANTIDAD_ANGOSTA = "@max-3xl:col-start-3 @max-3xl:row-start-1 @max-3xl:self-start @max-3xl:border-0 @max-3xl:pr-4 @max-3xl:pb-0 @max-3xl:pl-0";

const VARIANTE: Record<TipoMovimientoStock, VariantePastilla> = {
  entrada: "ok",
  entrega: "aviso",
  venta: "aviso",
  devolucion: "confirmar",
  salida: "neutra",
};

function Persona({ id, nombre }: { id: string | null; nombre: string | null }) {
  if (!nombre) return <span className="text-text-muted">—</span>;
  if (!id) return <span>{nombre}</span>;
  return (
    <Link prefetch={false} href={`/revendedores/${id}`} className={LINK}>
      {nombre}
    </Link>
  );
}

function Quien({
  f,
  entrega,
  quien,
}: {
  f: FilaMovimiento;
  entrega: EntregaParaMovimientos | undefined;
  quien: QuienDeMovimientos;
}) {
  const personaId = entrega?.vendedor_id ?? null;
  const persona = personaId ? (quien.personas.get(personaId) ?? null) : null;

  if (f.clase === "entrada") return <span className="text-text-muted">—</span>;

  if (f.clase === "salida") {
    const motivo = motivoDeSalida(f);
    const cargo = f.vendedorId ? quien.personas.get(f.vendedorId) : null;
    return (
      <div className="flex flex-col gap-0.5">
        <span>{motivo ? (f.motivo === "venta" ? "Salida · Venta" : motivo) : "Salida"}</span>
        {f.nota && (
          <span title={f.nota} className="line-clamp-2 text-[14px] text-text-muted">
            {f.nota}
          </span>
        )}
        {cargo && <span className="text-[13px] text-text-muted">Cargó {cargo}</span>}
      </div>
    );
  }

  if (f.clase === "venta" && f.comprobanteId) {
    const c = quien.comprobantes.get(f.comprobanteId);
    return (
      <div className="flex flex-col">
        {c?.clienteId && c.cliente ? (
          <Link prefetch={false} href={`/clientes/${c.clienteId}`} className={LINK}>
            {c.cliente}
          </Link>
        ) : (
          <span className="text-text-muted">{c ? "Sin cliente" : "—"}</span>
        )}
        <Link prefetch={false} href={`/comprobantes/${f.comprobanteId}`} className={LINK_ACCION}>
          Ver la venta
        </Link>
      </div>
    );
  }

  // Entrega, devolución, venta deshecha o venta "agarra directo": la persona de la entrega.
  return (
    <div className="flex flex-col gap-0.5">
      <Persona id={personaId} nombre={persona} />
      {(f.clase === "entrega" || f.clase === "devolucion") && entrega && !entrega.automatica && persona && (
        <span className="text-[13px] text-text-muted">Se corrige desde la ficha de {persona}</span>
      )}
      {f.clase === "venta" && !f.deshecha && <span className="text-[13px] text-text-muted">agarró del depósito</span>}
    </div>
  );
}

/**
 * Lista de movimientos de `/stock/movimientos`: Fecha | Qué pasó | Tamaño |
 * Pedido | Cantidad | Quién | acciones; con la tarjeta angosta, Fecha | Qué
 * pasó (con lo demás adentro) | Cantidad. Recibe las filas ya filtradas y
 * recortadas; los nombres vienen resueltos (`resolverQuien`).
 */
export function TablaMovimientosStock({
  filas,
  nombresProducto,
  entregas,
  quien,
}: {
  filas: FilaMovimiento[];
  nombresProducto: ReadonlyMap<string, string>;
  entregas: ReadonlyMap<string, EntregaParaMovimientos>;
  quien: QuienDeMovimientos;
}) {
  return (
    <section aria-label="Movimientos de botellas" className="overflow-hidden rounded-2xl border border-border bg-surface">
      <div className="@container">
        <div className="isolate overflow-x-auto">
          <table
            role="table"
            className="w-full border-separate border-spacing-0 text-[16px] @max-3xl:block @3xl:min-w-[720px]"
          >
            <thead role="rowgroup" className="@max-3xl:block">
              <tr role="row" className={`text-left text-[14px] text-text-muted ${FILA_ANGOSTA}`}>
                <th
                  scope="col"
                  role="columnheader"
                  className={`sticky left-0 z-10 border-b border-line bg-surface px-4 py-2 text-left font-normal lg:px-5 ${FECHA_ANGOSTA}`}
                >
                  Fecha
                </th>
                <th scope="col" role="columnheader" className={`${TH} text-left ${QUE_PASO_ANGOSTA}`}>
                  Qué pasó
                </th>
                <th scope="col" role="columnheader" className={`${TH} text-left ${SOLO_ANCHO}`}>
                  Tamaño
                </th>
                <th scope="col" role="columnheader" className={`${TH} text-left ${SOLO_ANCHO}`}>
                  Pedido
                </th>
                <th scope="col" role="columnheader" className={`${TH} text-right ${CANTIDAD_ANGOSTA}`}>
                  Cantidad
                </th>
                <th scope="col" role="columnheader" className={`${TH} text-left ${SOLO_ANCHO}`}>
                  Quién
                </th>
                <th
                  scope="col"
                  role="columnheader"
                  className={`relative border-b border-line py-2 pl-3 pr-4 text-right font-normal lg:pr-5 ${SOLO_ANCHO}`}
                >
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup" className="@max-3xl:block">
              {filas.map((f) => {
                const entrega = f.entregaId ? entregas.get(f.entregaId) : undefined;
                const nombre = nombresProducto.get(f.productoId) ?? "Producto";
                const fechaLote = f.loteId ? (quien.lotes.get(f.loteId) ?? null) : null;
                const entra = f.tipoBase === "ingreso";
                const titulo =
                  formatFechaHora(f.createdAt) +
                  (entrega && entrega.fecha !== f.fecha ? ` · Fecha de la entrega: ${formatFecha(entrega.fecha)}` : "");
                const borrable = esMovimientoStockBorrable({
                  tipo: f.tipoBase,
                  comprobante_id: f.comprobanteId,
                  entrega_id: f.entregaId,
                });
                return (
                  <tr key={f.id} role="row" className={FILA_ANGOSTA}>
                    <th
                      scope="row"
                      role="rowheader"
                      title={titulo}
                      className={`sticky left-0 z-10 max-w-[9rem] border-b border-line bg-surface px-4 py-2 text-left align-middle font-normal break-words text-text lg:px-5 ${FECHA_ANGOSTA}`}
                    >
                      {formatDiaMesAbrev(f.fecha)}
                    </th>
                    <td role="cell" className={`${CELDA} ${QUE_PASO_ANGOSTA} ${DETALLE_ANGOSTO}`}>
                      <div className="flex flex-col items-start gap-1">
                        <Pastilla variante={VARIANTE[f.clase]}>{etiquetaTipo(f.clase)}</Pastilla>
                        {f.deshecha && <span className="text-[13px] text-text-muted">Venta deshecha</span>}
                      </div>
                      {/* Lo que en ancho va en las columnas Tamaño, Pedido y Quién. */}
                      <div className={`flex min-w-0 flex-col items-start gap-2 pt-1 break-words ${SOLO_ANGOSTO}`}>
                        {/* Sin separador: si el pedido baja de renglón no queda nada suelto. */}
                        <p className="flex flex-wrap items-center gap-x-3">
                          <span>{nombre}</span>
                          {f.loteId && (
                            <Link prefetch={false} href={`/stock/lotes/${f.loteId}`} className={`${LINK_ACCION} whitespace-nowrap`}>
                              {fechaLote ? `Pedido ${formatDiaMesAbrev(fechaLote)}` : "Pedido"}
                            </Link>
                          )}
                        </p>
                        {f.clase !== "entrada" && (
                          <div className="max-w-full [&_a]:min-w-11 [&>div]:items-start [&>div]:gap-2">
                            <Quien f={f} entrega={entrega} quien={quien} />
                          </div>
                        )}
                      </div>
                    </td>
                    <td role="cell" className={`${CELDA} break-words ${SOLO_ANCHO}`}>
                      {nombre}
                    </td>
                    <td role="cell" className={`${CELDA_CON_BOTON} ${SOLO_ANCHO}`}>
                      {f.loteId ? (
                        <Link
                          prefetch={false}
                          href={`/stock/lotes/${f.loteId}`}
                          className="flex min-h-11 items-center px-3 text-[15px] font-medium whitespace-nowrap text-primary underline underline-offset-4"
                        >
                          {fechaLote ? `Pedido ${formatDiaMesAbrev(fechaLote)}` : "Pedido"}
                        </Link>
                      ) : (
                        <div className="flex min-h-11 items-center px-3 text-text-muted">—</div>
                      )}
                    </td>
                    <td
                      role="cell"
                      className={`${CELDA} text-right font-semibold tabular-nums ${entra ? "text-secondary" : "text-text"} ${CANTIDAD_ANGOSTA}`}
                    >
                      {entra ? "+" : "−"}
                      {f.cantidad}
                    </td>
                    <td role="cell" className={`${CELDA} max-w-[14rem] break-words ${SOLO_ANCHO}`}>
                      <Quien f={f} entrega={entrega} quien={quien} />
                    </td>
                    <td
                      role="cell"
                      className={`border-b border-line py-2 pl-3 pr-4 text-right align-middle lg:pr-5 ${
                        borrable
                          ? "@max-3xl:col-start-2 @max-3xl:row-start-2 @max-3xl:justify-self-start @max-3xl:border-0 @max-3xl:py-0 @max-3xl:pl-2"
                          : SOLO_ANCHO
                      }`}
                    >
                      {borrable && (
                        <EliminarMovimientoStockAccion
                          movimientoId={f.id}
                          cantidad={f.cantidad}
                          producto={nombre}
                          fechaLote={fechaLote}
                        />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
