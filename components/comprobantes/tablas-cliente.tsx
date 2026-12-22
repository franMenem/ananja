import Link from "next/link";
import type { ReactNode } from "react";

import { CeldaLink, DebeAngosto, PLATA, PRIMERA, FECHA, SOLO_ANCHO, SOLO_ANGOSTO, SUBLINEA } from "@/components/comprobantes/celda-link";
import { Pastilla } from "@/components/ui/pastilla";
import {
  CELDA_PRIMERA_CON_LINK,
  CELDA_TOTAL,
  ContenedorTabla,
  FILA_ENCABEZADO,
  FILA_TOTAL,
  LINK_PRIMERA,
  TABLA_AJUSTADA,
  TH_NUMERO,
  TH_PRIMERA,
  TH_TEXTO,
  TH_TOTAL,
} from "@/components/ui/tabla";
import type { FilaCobro } from "@/lib/dominio/ventas-tabla";
import { etiquetaMedioPago, type MedioPago } from "@/lib/etiquetas/medio-pago";
import { fechaDeTabla } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";

export type FilaVentaCliente = {
  id: string;
  fecha: string;
  botellas: string;
  vendio: string;
  medioPago: MedioPago;
  montoCentavos: number;
  /** `null`: no se pudo leer el saldo. */
  debeCentavos: number | null;
};

const plata = (centavos: number | null) => (centavos === null ? "—" : formatCentavos(centavos));

function PrimeraConFecha({
  href,
  fecha,
  hoy,
  extra,
  children,
}: {
  href: string;
  fecha: string;
  hoy: string;
  /** Debajo de la fecha, en todos los anchos. */
  extra?: ReactNode;
  /** Debajo de la fecha, solo en angosto. */
  children: ReactNode;
}) {
  return (
    <th scope="row" className={`${CELDA_PRIMERA_CON_LINK} h-px @max-md:max-w-none`}>
      <Link prefetch={false} href={href} className={`${LINK_PRIMERA} h-full ${PRIMERA}`}>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className={FECHA}>{fechaDeTabla(fecha, hoy)}</span>
          {extra}
          <span className={SUBLINEA}>{children}</span>
        </span>
      </Link>
    </th>
  );
}

/** Las compras de un cliente, con total de lo vendido y de lo que debe. */
export function TablaVentasCliente({
  filas,
  totalCentavos,
  debeTotalCentavos,
  hoy,
}: {
  filas: FilaVentaCliente[];
  totalCentavos: number;
  debeTotalCentavos: number | null;
  hoy: string;
}) {
  return (
    <ContenedorTabla aria-label="Ventas">
      <table className={TABLA_AJUSTADA}>
        <thead>
          <tr className={FILA_ENCABEZADO}>
            <th scope="col" className={`${TH_PRIMERA} ${PRIMERA}`}>
              Fecha
            </th>
            <th scope="col" className={`${TH_TEXTO} ${SOLO_ANCHO}`}>
              Botellas
            </th>
            <th scope="col" className={`${TH_TEXTO} ${SOLO_ANCHO}`}>
              Vendió
            </th>
            <th scope="col" className={`${TH_TEXTO} ${SOLO_ANCHO}`}>
              Medio
            </th>
            <th scope="col" className={`${TH_NUMERO} ${PLATA}`}>
              Monto
            </th>
            <th scope="col" className={`${TH_NUMERO} ${SOLO_ANCHO}`}>
              Debe
            </th>
          </tr>
        </thead>
        <tbody>
          {filas.map((fila) => {
            const href = `/comprobantes/${fila.id}`;
            return (
              <tr key={fila.id}>
                <PrimeraConFecha href={href} fecha={fila.fecha} hoy={hoy}>
                  <span className="text-text">{fila.botellas}</span>
                  <span>{fila.vendio}</span>
                  <span>{etiquetaMedioPago(fila.medioPago)}</span>
                </PrimeraConFecha>
                <CeldaLink href={href} tdClassName={SOLO_ANCHO} className="min-w-[6rem] text-text">
                  {fila.botellas}
                </CeldaLink>
                <CeldaLink href={href} tdClassName={SOLO_ANCHO} className="text-text">
                  {fila.vendio}
                </CeldaLink>
                <CeldaLink href={href} tdClassName={SOLO_ANCHO} className="text-[15px] text-text">
                  {etiquetaMedioPago(fila.medioPago)}
                </CeldaLink>
                <CeldaLink href={href} numero className={`${PLATA} font-semibold whitespace-nowrap text-text`}>
                  <span>
                    <span className="block">{formatCentavos(fila.montoCentavos)}</span>
                    <DebeAngosto centavos={fila.debeCentavos} alDia="Al día" />
                  </span>
                </CeldaLink>
                <CeldaLink href={href} tdClassName={SOLO_ANCHO} numero className="whitespace-nowrap pr-4 lg:pr-5">
                  {fila.debeCentavos === null ? (
                    <span className="text-text-muted">—</span>
                  ) : fila.debeCentavos > 0 ? (
                    <span className="font-bold text-accent">{formatCentavos(fila.debeCentavos)}</span>
                  ) : (
                    <Pastilla variante="ok">Al día</Pastilla>
                  )}
                </CeldaLink>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className={FILA_TOTAL}>
            <th scope="row" className={`${TH_TOTAL} ${PRIMERA}`}>
              Total
            </th>
            <td className={SOLO_ANCHO} />
            <td className={SOLO_ANCHO} />
            <td className={SOLO_ANCHO} />
            <td className={`${CELDA_TOTAL} ${PLATA} whitespace-nowrap`}>
              <span className="block">{formatCentavos(totalCentavos)}</span>
              <span className={`${SOLO_ANGOSTO} block text-[13px] whitespace-normal text-accent`}>
                Debe <span className="whitespace-nowrap">{plata(debeTotalCentavos)}</span>
              </span>
            </td>
            <td className={`${CELDA_TOTAL} ${SOLO_ANCHO} whitespace-nowrap`}>{plata(debeTotalCentavos)}</td>
          </tr>
        </tfoot>
      </table>
    </ContenedorTabla>
  );
}

/** Los cobros de un cliente: los posteriores y lo cobrado al momento de cada venta. */
export function TablaCobrosCliente({
  filas,
  totalCentavos,
  hoy,
}: {
  filas: FilaCobro[];
  totalCentavos: number | null;
  hoy: string;
}) {
  return (
    <ContenedorTabla aria-label="Cobros">
      <table className={TABLA_AJUSTADA}>
        <thead>
          <tr className={FILA_ENCABEZADO}>
            <th scope="col" className={`${TH_PRIMERA} ${PRIMERA}`}>
              Fecha
            </th>
            <th scope="col" className={`${TH_TEXTO} ${SOLO_ANCHO}`}>
              Medio
            </th>
            <th scope="col" className={`${TH_NUMERO} ${PLATA}`}>
              Monto
            </th>
          </tr>
        </thead>
        <tbody>
          {filas.map((fila) => {
            const href = `/comprobantes/${fila.ventaId}`;
            return (
              <tr key={fila.clave}>
                <PrimeraConFecha
                  href={href}
                  fecha={fila.fecha}
                  hoy={hoy}
                  extra={
                    fila.cobroId === null && (
                      <span className="text-[13px] font-normal text-text-muted">Al momento de la venta</span>
                    )
                  }
                >
                  <span>{etiquetaMedioPago(fila.medioPago)}</span>
                </PrimeraConFecha>
                <CeldaLink href={href} tdClassName={SOLO_ANCHO} className="text-text">
                  {etiquetaMedioPago(fila.medioPago)}
                </CeldaLink>
                <CeldaLink href={href} numero className={`${PLATA} font-semibold whitespace-nowrap text-text pr-4 @max-md:pr-4 lg:pr-5`}>
                  {formatCentavos(fila.montoCentavos)}
                </CeldaLink>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className={FILA_TOTAL}>
            <th scope="row" className={`${TH_TOTAL} ${PRIMERA}`}>
              Total
            </th>
            <td className={SOLO_ANCHO} />
            <td className={`${CELDA_TOTAL} ${PLATA} whitespace-nowrap`}>{plata(totalCentavos)}</td>
          </tr>
        </tfoot>
      </table>
    </ContenedorTabla>
  );
}
