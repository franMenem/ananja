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
  TABLA_AJUSTADA,
  TH_NUMERO,
  TH_PRIMERA,
  TH_TEXTO,
} from "@/components/ui/tabla";
import type { GastoRow } from "@/lib/data/gastos";
import { insumoDeMovimientos, tituloGasto } from "@/lib/dominio/gastos";
import { etiquetaMedioPago } from "@/lib/etiquetas/medio-pago";
import { fechaDeTabla } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";

/** En angosto quedan Fecha, Concepto y Monto: el resto va en la sublínea. */
const SOLO_ANCHO = "hidden @3xl:table-cell";
/** Menos relleno y letra más chica en angosto, para que el monto entre sin deslizar. */
const PRIMERA_ANGOSTA = "@max-3xl:pl-2 @max-3xl:pr-1 @max-3xl:text-[14px] @max-xs:text-[13px]";
const ANGOSTA = "@max-3xl:px-1 @max-3xl:text-[14px] @max-xs:text-[13px]";
const ULTIMA_ANGOSTA = "@max-3xl:pl-1 @max-3xl:pr-2 @max-3xl:text-[14px] @max-xs:text-[13px]";
const GRUPO = "border-b border-line bg-background py-2";

/** Las celdas miden 1px para que el link de adentro (`h-full`) llene la fila. */
const CELDA = `${CELDA_CON_LINK} h-px`;
const LINK = `${LINK_CELDA} h-full`;

/** Celda que lleva al gasto. El link de la fecha es el único en el orden del
 * teclado; los demás repiten el destino para que tocar la fila entera abra. */
function Celda({
  href,
  children,
  className = "",
  celda = "",
}: {
  href: string;
  children: ReactNode;
  className?: string;
  celda?: string;
}) {
  return (
    <td className={`${CELDA} ${celda}`}>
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
      <table className={TABLA_AJUSTADA}>
        <thead>
          <tr className={FILA_ENCABEZADO}>
            <th scope="col" className={`${TH_PRIMERA} ${PRIMERA_ANGOSTA}`}>
              Fecha
            </th>
            <th scope="col" className={`${TH_TEXTO} ${ANGOSTA}`}>
              Concepto
            </th>
            <th scope="col" className={`${TH_TEXTO} ${SOLO_ANCHO}`}>
              Medio
            </th>
            <th scope="col" className={`${TH_TEXTO} ${SOLO_ANCHO}`}>
              Quién
            </th>
            <th scope="col" className={`${TH_TEXTO} ${SOLO_ANCHO}`}>
              Factura
            </th>
            <th scope="col" className={`${TH_NUMERO} @max-3xl:pl-1 @max-3xl:pr-2`}>
              Monto
            </th>
          </tr>
        </thead>
        <tbody>
          {grupos.map(([mes, gastos]) => (
            <Fragment key={mes}>
              {/* Sin un solo `colSpan` sobre las columnas ocultas: le daría ancho
                  a columnas que en angosto no están. */}
              <tr>
                <th
                  scope="colgroup"
                  colSpan={2}
                  className={`${GRUPO} px-4 text-left text-[15px] font-semibold text-text-muted lg:px-5 @max-3xl:pl-2`}
                >
                  {mes}
                </th>
                <td className={`${GRUPO} ${SOLO_ANCHO}`} />
                <td className={`${GRUPO} ${SOLO_ANCHO}`} />
                <td className={`${GRUPO} ${SOLO_ANCHO}`} />
                <td className={GRUPO} />
              </tr>
              {gastos.map((gasto) => {
                const { titulo, categoria } = tituloGasto({
                  categoriaNombre: gasto.categorias_gasto?.nombre,
                  conceptoPago: gasto.concepto_pago,
                  presentacionMl: gasto.productos?.presentacion_ml,
                  insumoNombre: insumoDeMovimientos(gasto.movimientos_insumo),
                });
                const href = `/gastos/${gasto.id}`;
                const [dia, nombreMes, anio] = fechaDeTabla(gasto.fecha, hoy).split(" ");
                const medio = etiquetaMedioPago(gasto.medio_pago);
                const quien = gasto.vendedores?.nombre ?? "—";
                const sinFactura = !gasto.imagen_path && <Pastilla variante="aviso">Sin factura</Pastilla>;
                return (
                  <tr key={gasto.id}>
                    <th scope="row" className={`${CELDA_PRIMERA_CON_LINK} h-px`}>
                      <Link
                        prefetch={false}
                        href={href}
                        className={`${LINK_PRIMERA} ${PRIMERA_ANGOSTA} h-full min-w-11 font-normal text-text-muted`}
                      >
                        <span>
                          <span className="whitespace-nowrap">
                            {dia} {nombreMes}
                          </span>
                          {anio && ` ${anio}`}
                        </span>
                      </Link>
                    </th>
                    <Celda href={href} className={ANGOSTA}>
                      <span className="flex min-w-0 flex-col [overflow-wrap:anywhere] @3xl:min-w-[9rem]">
                        <span className="font-semibold text-text">{titulo}</span>
                        {categoria && <span className="text-[14px] text-text-muted @max-xs:text-[13px]">{categoria}</span>}
                        <span className="flex flex-col items-start gap-0.5 text-[13px] text-text-muted @3xl:hidden">
                          <span>
                            {medio} · {quien}
                          </span>
                          {!gasto.imagen_path && (
                            <Pastilla variante="aviso" className="@max-3xl:px-1.5 @max-3xl:text-[12px]">
                              Sin factura
                            </Pastilla>
                          )}
                        </span>
                      </span>
                    </Celda>
                    <Celda href={href} celda={SOLO_ANCHO} className="whitespace-nowrap text-text-muted">
                      {medio}
                    </Celda>
                    <Celda href={href} celda={SOLO_ANCHO} className="text-text-muted">
                      <span className="max-w-[10rem] min-w-[6rem] break-words">{quien}</span>
                    </Celda>
                    <Celda href={href} celda={SOLO_ANCHO}>
                      {sinFactura}
                    </Celda>
                    <Celda
                      href={href}
                      className={`${ULTIMA_ANGOSTA} justify-end pr-4 font-semibold whitespace-nowrap text-text tabular-nums lg:pr-5`}
                    >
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
            <th
              scope="row"
              colSpan={2}
              className="px-4 py-2 text-left font-semibold text-text lg:px-5 @max-3xl:pl-2 @max-3xl:pr-1 @max-3xl:text-[14px]"
            >
              {etiquetaTotal}
            </th>
            <td className={SOLO_ANCHO} />
            <td className={SOLO_ANCHO} />
            <td className={SOLO_ANCHO} />
            <td className={`${CELDA_TOTAL} ${ULTIMA_ANGOSTA} whitespace-nowrap`}>
              {formatCentavos(totalCentavos)}
            </td>
          </tr>
        </tfoot>
      </table>
    </ContenedorTabla>
  );
}
