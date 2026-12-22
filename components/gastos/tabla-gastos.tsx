import Link from "next/link";
import { Fragment, type ReactNode } from "react";

import { Pastilla } from "@/components/ui/pastilla";
import {
  CELDA_CON_LINK,
  CELDA_PRIMERA_CON_LINK,
  CELDA_TOTAL,
  ContenedorTabla,
  FILA_ENCABEZADO,
  FILA_TOTAL,
  LINK_CELDA,
  LINK_PRIMERA,
  TABLA,
  TH_NUMERO,
  TH_PRIMERA,
  TH_TEXTO,
} from "@/components/ui/tabla";
import type { GastoRow } from "@/lib/data/gastos";
import { insumoDeMovimientos, tituloGasto } from "@/lib/dominio/gastos";
import { etiquetaMedioPago } from "@/lib/etiquetas/medio-pago";
import { fechaDeTabla } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";

/** Las celdas miden 1px para que el link de adentro (`h-full`) llene la fila. */
const CELDA = `${CELDA_CON_LINK} h-px`;
const LINK = `${LINK_CELDA} h-full`;

/** Celda que lleva al gasto. El link de la fecha es el único en el orden del
 * teclado; los demás repiten el destino para que tocar la fila entera abra. */
function Celda({ href, children, className = "" }: { href: string; children: ReactNode; className?: string }) {
  return (
    <td className={CELDA}>
      <Link prefetch={false} href={href} tabIndex={-1} className={`${LINK} ${className}`}>
        {children}
      </Link>
    </td>
  );
}

/**
 * Los gastos filtrados de `/gastos`, con un encabezado por mes y el Total de lo
 * que se ve. Cada fila entera lleva al detalle del gasto.
 */
export function TablaGastos({
  grupos,
  hoy,
  totalCentavos,
  etiquetaTotal,
}: {
  /** `agruparGastosPorMes`: [rótulo del mes, gastos]. */
  grupos: [string, GastoRow[]][];
  /** "yyyy-mm-dd": la fecha lleva año solo si no es el de hoy. */
  hoy: string;
  totalCentavos: number;
  etiquetaTotal: string;
}) {
  return (
    <ContenedorTabla aria-label="Lista de gastos">
      <table className={TABLA}>
        <thead>
          <tr className={FILA_ENCABEZADO}>
            <th scope="col" className={TH_PRIMERA}>
              Fecha
            </th>
            <th scope="col" className={TH_TEXTO}>
              Concepto
            </th>
            <th scope="col" className={TH_TEXTO}>
              Medio
            </th>
            <th scope="col" className={TH_TEXTO}>
              Quién
            </th>
            <th scope="col" className={TH_TEXTO}>
              Factura
            </th>
            <th scope="col" className={TH_NUMERO}>
              Monto
            </th>
          </tr>
        </thead>
        <tbody>
          {grupos.map(([mes, gastos]) => (
            <Fragment key={mes}>
              <tr>
                <th
                  scope="colgroup"
                  colSpan={6}
                  className="border-b border-line bg-background px-4 py-2 text-left text-[15px] font-semibold text-text-muted lg:px-5"
                >
                  <span className="sticky left-4 lg:left-5">{mes}</span>
                </th>
              </tr>
              {gastos.map((gasto) => {
                const { titulo, categoria } = tituloGasto({
                  categoriaNombre: gasto.categorias_gasto?.nombre,
                  conceptoPago: gasto.concepto_pago,
                  presentacionMl: gasto.productos?.presentacion_ml,
                  insumoNombre: insumoDeMovimientos(gasto.movimientos_insumo),
                });
                const href = `/gastos/${gasto.id}`;
                return (
                  <tr key={gasto.id}>
                    <th scope="row" className={`${CELDA_PRIMERA_CON_LINK} h-px`}>
                      <Link
                        prefetch={false}
                        href={href}
                        className={`${LINK_PRIMERA} h-full min-w-11 font-normal whitespace-nowrap text-text-muted`}
                      >
                        {fechaDeTabla(gasto.fecha, hoy)}
                      </Link>
                    </th>
                    <Celda href={href}>
                      <span className="flex max-w-[14rem] min-w-[9rem] flex-col break-words">
                        <span className="font-semibold text-text">{titulo}</span>
                        {categoria && <span className="text-[14px] text-text-muted">{categoria}</span>}
                      </span>
                    </Celda>
                    <Celda href={href} className="whitespace-nowrap text-text-muted">
                      {etiquetaMedioPago(gasto.medio_pago)}
                    </Celda>
                    <Celda href={href} className="text-text-muted">
                      <span className="max-w-[10rem] min-w-[6rem] break-words">{gasto.vendedores?.nombre ?? "—"}</span>
                    </Celda>
                    <Celda href={href}>{!gasto.imagen_path && <Pastilla variante="aviso">Sin factura</Pastilla>}</Celda>
                    <Celda href={href} className="justify-end pr-4 font-semibold whitespace-nowrap text-text tabular-nums lg:pr-5">
                      {formatCentavos(gasto.monto_centavos)}
                    </Celda>
                  </tr>
                );
              })}
            </Fragment>
          ))}
        </tbody>
        <tfoot>
          <tr className={FILA_TOTAL}>
            <th scope="row" colSpan={5} className="px-4 py-2 text-left font-semibold text-text lg:px-5">
              <span className="sticky left-4 lg:left-5">{etiquetaTotal}</span>
            </th>
            <td className={`${CELDA_TOTAL} whitespace-nowrap`}>{formatCentavos(totalCentavos)}</td>
          </tr>
        </tfoot>
      </table>
    </ContenedorTabla>
  );
}
