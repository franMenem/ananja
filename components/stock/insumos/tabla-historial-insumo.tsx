import Link from "next/link";

import { EliminarAjusteInsumoAccion } from "@/components/stock/eliminar-ajuste-insumo-accion";
import { Pastilla, type VariantePastilla } from "@/components/ui/pastilla";
import { Tarjeta } from "@/components/ui/tarjeta";
import type { DatosAceitePedido } from "@/lib/data/insumos";
import {
  costoPorLitroDePedido,
  esAjusteInsumoEliminable,
  formatCantidadConUnidad,
  type RenglonHistorialInsumo,
  type TipoRenglonInsumo,
} from "@/lib/dominio/insumos";
import { fechaArgentinaDeTimestamp, formatDiaMesAbrev, formatHora } from "@/lib/fechas";
import { formatCentavos, formatMonto } from "@/lib/money";

const CLASE_LINK = "inline-flex min-h-11 whitespace-nowrap items-center text-[15px] font-semibold text-primary hover:underline";
const CELDA = "border-b border-line px-3 py-2 align-middle";
const ENCABEZADO = "border-b border-line px-3 py-2 font-normal";

const ROTULO: Record<TipoRenglonInsumo, { texto: string; variante: VariantePastilla }> = {
  compra: { texto: "Compra", variante: "ok" },
  uso_pedido: { texto: "Uso en pedido", variante: "confirmar" },
  devuelto_pedido: { texto: "Devuelto de pedido", variante: "confirmar" },
  ajuste: { texto: "Ajuste", variante: "neutra" },
};

/** "6 may" (con el año si no es el de la carga: "12 dic 2025"). */
function diaCompra(fechaCompra: string, fechaCarga: string): string {
  const dia = formatDiaMesAbrev(fechaCompra);
  return fechaCompra.slice(0, 4) === fechaCarga.slice(0, 4) ? dia : `${dia} ${fechaCompra.slice(0, 4)}`;
}

/**
 * Historial de `/stock/insumos/[id]`: una fila por movimiento (los usos de un
 * mismo pedido, juntos), del más nuevo al más viejo, con lo que quedaba
 * después de cada uno. "Queda después" se oculta si la suma no cierra con el
 * stock (`mostrarSaldo = false`).
 */
export function TablaHistorialInsumo({
  renglones,
  unidad,
  nombreInsumo,
  aceitePorPedido,
  mostrarSaldo,
  esMateriaPrima,
}: {
  renglones: RenglonHistorialInsumo[];
  unidad: string;
  nombreInsumo: string;
  aceitePorPedido: Record<string, DatosAceitePedido>;
  mostrarSaldo: boolean;
  esMateriaPrima: boolean;
}) {
  const costos = renglones.map((r) =>
    esMateriaPrima && r.tipo === "uso_pedido" && r.loteId && aceitePorPedido[r.loteId]
      ? costoPorLitroDePedido(aceitePorPedido[r.loteId])
      : null,
  );
  const hayCostos = costos.some((c) => c !== null);

  return (
    <Tarjeta como="section" aria-labelledby="insumo-historial" className="flex flex-col gap-3">
      <h2 id="insumo-historial" className="text-[20px] leading-tight font-semibold text-text">
        Historial
      </h2>
      <p className="text-[14px] text-text-muted xl:hidden">Deslizá la tabla hacia los costados. La fecha queda fija.</p>
      <div className="@container">
        <div className="isolate -mx-4 overflow-x-auto lg:-mx-5">
          <table className="w-full min-w-[640px] border-separate border-spacing-0 text-[16px]">
            <thead>
              <tr className="text-[14px] text-text-muted">
                <th
                  scope="col"
                  className="sticky left-0 z-10 border-b border-line bg-surface px-4 py-2 text-left font-normal lg:px-5"
                >
                  Fecha
                </th>
                <th scope="col" className={`${ENCABEZADO} text-left`}>
                  Qué pasó
                </th>
                <th scope="col" className={`${ENCABEZADO} text-right`}>
                  Cantidad
                </th>
                {mostrarSaldo && (
                  <th scope="col" className={`${ENCABEZADO} text-right`}>
                    Queda después
                  </th>
                )}
                {hayCostos && (
                  <th scope="col" className={`${ENCABEZADO} text-left`}>
                    Costo por litro
                  </th>
                )}
                <th scope="col" className={`${ENCABEZADO} text-left pr-4 lg:pr-5`}>
                  Más
                </th>
              </tr>
            </thead>
            <tbody>
              {renglones.map((r, i) => {
                const rotulo = ROTULO[r.tipo];
                const fecha = fechaArgentinaDeTimestamp(r.createdAt);
                const costo = costos[i];
                const eliminable = r.movimientos.length === 1 && esAjusteInsumoEliminable(r.movimientos[0]);
                const signo = r.esIngreso ? "+" : "−";
                return (
                  <tr key={r.clave}>
                    <th
                      scope="row"
                      className="sticky left-0 z-10 border-b border-line bg-surface px-4 py-2 text-left align-middle font-medium whitespace-nowrap lg:px-5"
                    >
                      {formatDiaMesAbrev(fecha)}
                      <span className="block text-[13px] leading-tight font-normal text-text-muted">
                        {formatHora(r.createdAt)}
                        {r.fechaCompra && r.fechaCompra !== fecha && ` · compra del ${diaCompra(r.fechaCompra, fecha)}`}
                      </span>
                    </th>
                    <td className={CELDA}>
                      <Pastilla variante={rotulo.variante}>{rotulo.texto}</Pastilla>
                      {r.nota && <span className="mt-1 block text-[13px] leading-tight text-text-muted">{r.nota}</span>}
                      {r.vendedor && (
                        <span className="block text-[13px] leading-tight text-text-muted">Por {r.vendedor}</span>
                      )}
                    </td>
                    <td
                      className={`${CELDA} text-right font-bold whitespace-nowrap tabular-nums ${r.esIngreso ? "text-secondary" : "text-text"}`}
                    >
                      {signo}
                      {formatCantidadConUnidad(r.cantidad, unidad)}
                    </td>
                    {mostrarSaldo && (
                      <td
                        className={`${CELDA} text-right whitespace-nowrap tabular-nums ${r.saldoNegativo ? "font-bold text-warning" : "text-text"}`}
                      >
                        {formatCantidadConUnidad(r.saldoDespues, unidad)}
                        {r.saldoNegativo && (
                          <span className="block text-[13px] leading-tight font-normal whitespace-normal">
                            Se cargó un uso antes que la compra
                          </span>
                        )}
                      </td>
                    )}
                    {hayCostos && (
                      <td className={CELDA}>
                        {costo ? (
                          <>
                            <span className="whitespace-nowrap tabular-nums">
                              {formatMonto("USD", costo.usdCentavos)} · dólar {formatCentavos(costo.dolarCentavos, { sinCentavosCeros: true })}
                            </span>
                            <span className="block text-[13px] leading-tight text-text-muted tabular-nums">
                              {formatCentavos(costo.litroCentavos, { sinCentavosCeros: true })} por litro
                            </span>
                          </>
                        ) : (
                          <span className="text-text-muted">—</span>
                        )}
                      </td>
                    )}
                    <td className={`${CELDA} pr-4 lg:pr-5`}>
                      {r.gastoId && (
                        <Link prefetch={false} href={`/gastos/${r.gastoId}`} className={CLASE_LINK}>
                          Ver la compra
                        </Link>
                      )}
                      {!r.gastoId && r.loteId && (
                        <Link prefetch={false} href={`/stock/lotes/${r.loteId}`} className={CLASE_LINK}>
                          Ver el pedido
                        </Link>
                      )}
                      {eliminable && (
                        <EliminarAjusteInsumoAccion
                          movimientoId={r.movimientos[0].id}
                          tipo={r.esIngreso ? "ingreso" : "egreso"}
                          cantidad={r.cantidad}
                          unidad={unidad}
                          nombreInsumo={nombreInsumo}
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
    </Tarjeta>
  );
}
