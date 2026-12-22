"use client";

import { claseChip } from "@/components/ui/chip";
import { Pastilla } from "@/components/ui/pastilla";
import { Tarjeta } from "@/components/ui/tarjeta";
import { Fragment, useMemo, useState } from "react";
import Link from "next/link";

import { CeldaLink, PLATA, PRIMERA, FECHA, SOLO_ANCHO, SUBLINEA } from "@/components/comprobantes/celda-link";
import { FilaGrupo } from "@/components/comprobantes/fila-grupo";
import { MiniaturaComprobante } from "@/components/comprobantes/miniatura-comprobante";
import {
  ESTADO_PAGO_VARIANTE,
  FILTROS_ESTADO_PAGO,
  filtrarPagosPorEstado,
  textoEstadoPago,
  type FiltroEstadoPago,
  type PagoRevendedorFila,
} from "@/lib/dominio/pagos-revendedor";
import { agruparPorFecha, totalPagos } from "@/lib/dominio/ventas-tabla";
import { etiquetaMedioPago } from "@/lib/etiquetas/medio-pago";
import { fechaDeTabla, hoyISO } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";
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

/** Fila + lo que arma el servidor con el path de la foto (URL firmada). */
export type PagoRevendedorItem = PagoRevendedorFila & {
  isPdf: boolean;
  signedUrl: string | null;
};

const MENSAJE_FILTRO_VACIO: Record<Exclude<FiltroEstadoPago, "todos">, string> = {
  pendiente: "No hay pagos pendientes de confirmar.",
  confirmado: "Todavía no hay pagos confirmados.",
  rechazado: "No hay pagos rechazados.",
};

export function PagosRevendedorList({ rows }: { rows: PagoRevendedorItem[] }) {
  const [filtro, setFiltro] = useState<FiltroEstadoPago>("todos");
  const hoy = useMemo(() => hoyISO(), []);

  const filtradas = useMemo(() => filtrarPagosPorEstado(rows, filtro), [rows, filtro]);

  const grupos = useMemo(() => agruparPorFecha(filtradas, hoy), [filtradas, hoy]);
  const total = totalPagos(filtradas, filtro);

  if (rows.length === 0) {
    return (
      <Tarjeta className="flex flex-col items-center px-6 py-12 text-center">
        <p className="text-[20px] leading-[1.25] font-semibold text-text text-balance">
          Todavía no hay pagos informados.
        </p>
        <p className="mt-2 max-w-md text-[16px] leading-[1.5] text-text-muted text-balance">
          Cuando una revendedora informe un pago desde su celular, lo vas a ver acá con su
          comprobante, a quién se lo pagó y si ya lo confirmaron.
        </p>
      </Tarjeta>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar por estado">
        {FILTROS_ESTADO_PAGO.map((f) => (
          <button
            key={f.value}
            type="button"
            onClick={() => setFiltro(f.value)}
            aria-pressed={filtro === f.value}
            className={claseChip(filtro === f.value)}
          >
            {f.label}
          </button>
        ))}
      </div>

      {filtradas.length === 0 ? (
        <p className="py-6 text-center text-[16px] text-text-muted">
          {filtro === "todos" ? "No hay pagos." : MENSAJE_FILTRO_VACIO[filtro]}
        </p>
      ) : (
        <ContenedorTabla aria-label="Pagos informados">
          <table className={TABLA_AJUSTADA}>
            <thead>
              <tr className={FILA_ENCABEZADO}>
                <th scope="col" className={`${TH_PRIMERA} ${PRIMERA}`}>
                  Fecha
                </th>
                <th scope="col" className={`${TH_TEXTO} ${SOLO_ANCHO}`}>
                  Quién y a quién
                </th>
                <th scope="col" className={`${TH_TEXTO} ${SOLO_ANCHO}`}>
                  Medio
                </th>
                <th scope="col" className={`${TH_NUMERO} ${PLATA}`}>
                  Monto
                </th>
                <th scope="col" className={`${TH_TEXTO} ${SOLO_ANCHO}`}>
                  Estado
                </th>
              </tr>
            </thead>
            <tbody>
              {grupos.map(([grupo, items]) => (
                <Fragment key={grupo}>
                  <FilaGrupo rotulo={grupo} columnas={5} />
                  {items.map((row) => (
                    <FilaPago key={row.id} row={row} hoy={hoy} />
                  ))}
                </Fragment>
              ))}
            </tbody>
            <tfoot>
              <tr className={FILA_TOTAL}>
                <th scope="row" className={`${TH_TOTAL} ${PRIMERA}`}>
                  {total.etiqueta}
                </th>
                <td className={SOLO_ANCHO} />
                <td className={SOLO_ANCHO} />
                <td className={`${CELDA_TOTAL} ${PLATA} whitespace-nowrap`}>{formatCentavos(total.centavos)}</td>
                <td className={SOLO_ANCHO} />
              </tr>
            </tfoot>
          </table>
        </ContenedorTabla>
      )}
    </div>
  );
}

/** Quién y a quién, motivo y nota: la columna en ancho, la sublínea en angosto. */
function QuienPago({ row }: { row: PagoRevendedorItem }) {
  return (
    <>
      <span className="relative text-[16px] font-semibold text-text [overflow-wrap:anywhere]">
        {row.quienPago} <span aria-hidden="true">→</span>
        <span className="sr-only"> a </span> {row.destino}
      </span>
      {row.estado === "rechazado" && row.motivoRechazo && (
        <span className="text-[14px] break-words text-text-muted">Motivo: {row.motivoRechazo}</span>
      )}
      {row.nota && <span className="line-clamp-2 text-[14px] break-words text-text-muted italic">“{row.nota}”</span>}
    </>
  );
}

function Miniatura({ row }: { row: PagoRevendedorItem }) {
  return (
    <MiniaturaComprobante
      tieneImagen={row.imagenPath !== null}
      isPdf={row.isPdf}
      signedUrl={row.signedUrl}
      size="sm"
    />
  );
}

function Estado({ row, className = "" }: { row: PagoRevendedorItem; className?: string }) {
  return (
    <Pastilla variante={ESTADO_PAGO_VARIANTE[row.estado]} className={className}>
      {textoEstadoPago(row)}
    </Pastilla>
  );
}

function FilaPago({ row, hoy }: { row: PagoRevendedorItem; hoy: string }) {
  const href = `/tareas/pagos/${row.id}`;
  return (
    <tr>
      <th scope="row" className={`${CELDA_PRIMERA_CON_LINK} h-px @max-md:max-w-none`}>
        <Link prefetch={false} href={href} className={`${LINK_PRIMERA} h-full ${PRIMERA}`}>
          <span className="flex min-w-0 flex-col gap-1">
            <span className={FECHA}>{fechaDeTabla(row.fecha, hoy)}</span>
            <span className={SUBLINEA}>
              <QuienPago row={row} />
              <span>{etiquetaMedioPago(row.medioPago)}</span>
              <span>
                <Estado row={row} className="!whitespace-normal !leading-tight" />
              </span>
              <span className="hidden min-[380px]:block">
                <Miniatura row={row} />
              </span>
            </span>
          </span>
        </Link>
      </th>
      <CeldaLink href={href} tdClassName={SOLO_ANCHO} className="py-2">
        <span className="flex min-w-[9rem] flex-col gap-1">
          <QuienPago row={row} />
          <span>
            <Miniatura row={row} />
          </span>
        </span>
      </CeldaLink>
      <CeldaLink href={href} tdClassName={SOLO_ANCHO} className="text-[15px] text-text">
        {etiquetaMedioPago(row.medioPago)}
      </CeldaLink>
      <CeldaLink href={href} numero className={`${PLATA} font-semibold whitespace-nowrap text-text`}>
        {formatCentavos(row.montoCentavos)}
      </CeldaLink>
      <CeldaLink href={href} tdClassName={SOLO_ANCHO} className="pr-4 lg:pr-5">
        <Estado row={row} />
      </CeldaLink>
    </tr>
  );
}
