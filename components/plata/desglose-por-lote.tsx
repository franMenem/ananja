import Link from "next/link";

import {
  CELDA_NUMERO,
  CELDA_PRIMERA,
  CELDA_PRIMERA_CON_LINK,
  CELDA_TOTAL,
  ContenedorTabla,
  FILA_ENCABEZADO,
  FILA_TOTAL,
  LINK_PRIMERA,
  TABLA_AJUSTADA,
  TH_NUMERO,
  TH_PRIMERA,
  TH_TOTAL,
} from "@/components/ui/tabla";
import type { DesglosePorLote } from "@/lib/dominio/plata-por-lote";
import { MONTO } from "@/components/plata/columnas-anchas";
import { totalDesglose } from "@/lib/dominio/plata-tablas";
import { fechaDeTabla, hoyISO } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";

const TITULO = "De qué pedido es";

/**
 * "De qué pedido es" — desglose por pedido de lo que una coordinadora tiene
 * que pasar a Ananja (`/plata/en-manos/[id]`). Solo presentación: el cálculo
 * está en `lib/dominio/plata-por-lote.ts`. `desglose` es `null` si no se pudo
 * leer.
 */
export function DesgloseLotes({ desglose }: { desglose: DesglosePorLote | null }) {
  const encabezado = (
    <h2 id="desglose-lotes" className="text-[20px] leading-tight font-semibold text-text">
      {TITULO}
    </h2>
  );

  if (!desglose) {
    return (
      <ContenedorTabla
        aria-labelledby="desglose-lotes"
      className="isolate"
        arriba={encabezado}
        abajo={
          <p role="alert" className="text-[14px] text-accent">
            No se pudo calcular de qué pedido es.
          </p>
        }
      >
        {null}
      </ContenedorTabla>
    );
  }

  const { lineas, otrosMovimientosCentavos } = desglose;
  const hoy = hoyISO();

  return (
    <ContenedorTabla
      aria-labelledby="desglose-lotes"
      className="isolate"
      arriba={encabezado}
      abajo={
        <p className="text-[14px] leading-relaxed text-text-muted">
          Lo que ya pasó a la cuenta se descuenta primero del pedido más viejo.
        </p>
      }
    >
      <table className={TABLA_AJUSTADA}>
        <thead>
          <tr className={FILA_ENCABEZADO}>
            <th scope="col" className={TH_PRIMERA}>
              Pedido
            </th>
            <th scope="col" className={TH_NUMERO}>
              Monto
            </th>
          </tr>
        </thead>
        <tbody>
          {lineas.map((l) => (
            <tr key={l.loteId ?? "sin-lote"}>
              {l.loteId === null ? (
                <th scope="row" className={`${CELDA_PRIMERA} text-text-muted`}>
                  <span className="wrap-anywhere">Sin pedido asignado</span>
                </th>
              ) : (
                <th scope="row" className={CELDA_PRIMERA_CON_LINK}>
                  <Link prefetch={false} href={`/stock/lotes/${l.loteId}`} className={LINK_PRIMERA}>
                    <span className="wrap-anywhere underline decoration-border underline-offset-4">
                      {l.fecha ? `Pedido del ${fechaDeTabla(l.fecha, hoy)}` : "Pedido"}
                    </span>
                  </Link>
                </th>
              )}
              <td className={`${CELDA_NUMERO} ${MONTO} whitespace-nowrap`}>{formatCentavos(l.pendienteCentavos)}</td>
            </tr>
          ))}
          {otrosMovimientosCentavos !== 0 && (
            <tr>
              <th scope="row" className={`${CELDA_PRIMERA} text-text-muted`}>
                <span className="wrap-anywhere">Otros movimientos</span>
              </th>
              <td className={`${CELDA_NUMERO} ${MONTO} whitespace-nowrap`}>
                {otrosMovimientosCentavos < 0 ? "− " : ""}
                {formatCentavos(Math.abs(otrosMovimientosCentavos))}
              </td>
            </tr>
          )}
        </tbody>
        <tfoot>
          <tr className={FILA_TOTAL}>
            <th scope="row" className={TH_TOTAL}>
              Total
            </th>
            <td className={`${CELDA_TOTAL} ${MONTO} whitespace-nowrap`}>{formatCentavos(totalDesglose(desglose))}</td>
          </tr>
        </tfoot>
      </table>
    </ContenedorTabla>
  );
}
