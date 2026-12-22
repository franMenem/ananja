"use client";

import { BOTON_PRIMARIO } from "@/components/ui/boton";
import { claseChip } from "@/components/ui/chip";
import { Pastilla } from "@/components/ui/pastilla";
import { Tarjeta } from "@/components/ui/tarjeta";
import { Fragment, useMemo, useState } from "react";
import Link from "next/link";

import { CeldaLink, DebeAngosto, PLATA, PRIMERA, FECHA, SOLO_ANCHO, SOLO_ANGOSTO, SUBLINEA } from "@/components/comprobantes/celda-link";
import { FilaGrupo } from "@/components/comprobantes/fila-grupo";
import { MiniaturaComprobante } from "@/components/comprobantes/miniatura-comprobante";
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
import { agruparPorFecha, totalMontos } from "@/lib/dominio/ventas-tabla";
import { etiquetaMedioPago, type MedioPago } from "@/lib/etiquetas/medio-pago";
import { fechaDeTabla, hoyISO } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";
import { NEGOCIO } from "@/lib/negocio";
import { LinkBoton } from "@/components/ui/link-boton";

export type ComprobanteRow = {
  id: string;
  montoCentavos: number;
  /** `null`: no se pudo leer el saldo (no es lo mismo que "Cobrado"). */
  debeCentavos: number | null;
  medioPago: MedioPago;
  fecha: string; // YYYY-MM-DD
  isPdf: boolean;
  tieneImagen: boolean;
  signedUrl: string | null;
  cantidadesLabel: string;
  vendedorNombre: string | null;
  /** A quién se le vendió (si se cargó un cliente). */
  clienteNombre?: string | null;
};

// Filtro por medio de pago (chips).
const FILTROS: { value: MedioPago | "todos"; label: string }[] = [
  { value: "todos", label: "Todos" },
  { value: "banco", label: "Banco" },
  { value: "mercado_pago", label: "Mercado Pago" },
  { value: "efectivo", label: "Efectivo" },
];

const COLUMNAS = 5;

/** Estado de cobro de una venta: "Debe $X" (rojo) si queda algo por cobrar,
 * "Cobrado" (verde) si no, "—" si no se pudo leer. */
function EstadoCobro({ debeCentavos }: { debeCentavos: number | null }) {
  if (debeCentavos === null) return <span className="text-text-muted">—</span>;
  return debeCentavos > 0 ? (
    <Pastilla variante="debe">Debe {formatCentavos(debeCentavos)}</Pastilla>
  ) : (
    <Pastilla variante="ok">Cobrado</Pastilla>
  );
}

function tituloDe(row: ComprobanteRow): string {
  return row.clienteNombre ?? row.vendedorNombre ?? "Venta";
}

/** "2×500 ml · quién vendió" (quién solo si el título es el cliente). */
function detalleDe(row: ComprobanteRow): string {
  const vendedor = row.vendedorNombre && row.clienteNombre ? ` · ${row.vendedorNombre}` : "";
  return `${row.cantidadesLabel}${vendedor}`;
}

function Miniatura({ row }: { row: ComprobanteRow }) {
  return (
    <MiniaturaComprobante tieneImagen={row.tieneImagen} isPdf={row.isPdf} signedUrl={row.signedUrl} size="sm" />
  );
}

export function ComprobantesList({ rows }: { rows: ComprobanteRow[] }) {
  const [filtro, setFiltro] = useState<MedioPago | "todos">("todos");
  const hoy = useMemo(() => hoyISO(), []);

  const filtered = useMemo(
    () => (filtro === "todos" ? rows : rows.filter((r) => r.medioPago === filtro)),
    [rows, filtro],
  );
  const grupos = useMemo(() => agruparPorFecha(filtered, hoy), [filtered, hoy]);

  if (rows.length === 0) {
    return (
      <Tarjeta className="flex flex-col items-center px-6 py-12 text-center">
        <p className="text-[20px] leading-[1.25] font-semibold text-text text-balance">
          Todavía no cargaste ninguna venta.
        </p>
        <p className="mt-2 max-w-md text-[16px] leading-[1.5] text-text-muted text-balance">
          Cuando registres la primera, acá vas a ver el monto, {NEGOCIO.envase.plural} y quién la
          cargó. Sacale una foto al comprobante y el monto se lee solo.
        </p>
        <LinkBoton prefetch={false} href="/comprobantes/nuevo" className={`${BOTON_PRIMARIO} mt-6 flex w-full max-w-xs px-6`}>
          + Cargar la primera
        </LinkBoton>
      </Tarjeta>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Filtros por medio de pago */}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar por medio de pago">
        {FILTROS.map((f) => (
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

      {filtered.length === 0 ? (
        <p className="py-6 text-center text-[16px] text-text-muted">No hay ventas con ese medio de pago.</p>
      ) : (
        <>
          <ContenedorTabla aria-label="Ventas">
            <table className={TABLA_AJUSTADA}>
              <thead>
                <tr className={FILA_ENCABEZADO}>
                  <th scope="col" className={`${TH_PRIMERA} ${PRIMERA}`}>
                    Fecha
                  </th>
                  <th scope="col" className={`${TH_TEXTO} ${SOLO_ANCHO}`}>
                    Venta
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
                    <FilaGrupo rotulo={grupo} columnas={COLUMNAS} />
                    {items.map((row) => {
                      const href = `/comprobantes/${row.id}`;
                      return (
                        <tr key={row.id}>
                          <th scope="row" className={`${CELDA_PRIMERA_CON_LINK} h-px`}>
                            <Link
                              prefetch={false}
                              href={href}
                              className={`${LINK_PRIMERA} h-full ${PRIMERA}`}
                            >
                              <span className="flex min-w-0 flex-col gap-1">
                                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                  <span className={SOLO_ANGOSTO}>
                                    <Miniatura row={row} />
                                  </span>
                                  <span className={FECHA}>{fechaDeTabla(row.fecha, hoy)}</span>
                                </span>
                                <span className={SUBLINEA}>
                                  <span className="text-[16px] font-semibold text-text">{tituloDe(row)}</span>
                                  <span>{detalleDe(row)}</span>
                                  <span>{etiquetaMedioPago(row.medioPago)}</span>
                                  {!row.tieneImagen && (
                                    <span>
                                      <Pastilla variante="aviso" className="!whitespace-normal !leading-tight">
                                        Sin comprobante
                                      </Pastilla>
                                    </span>
                                  )}
                                </span>
                              </span>
                            </Link>
                          </th>
                          <CeldaLink href={href} tdClassName={SOLO_ANCHO} className="gap-3 py-2">
                            <Miniatura row={row} />
                            <span className="flex min-w-[8rem] flex-1 flex-col">
                              <span className="font-semibold text-text [overflow-wrap:anywhere]">{tituloDe(row)}</span>
                              <span className="text-[14px] text-text-muted">{detalleDe(row)}</span>
                            </span>
                          </CeldaLink>
                          <CeldaLink href={href} tdClassName={SOLO_ANCHO} className="text-[15px] text-text">
                            {etiquetaMedioPago(row.medioPago)}
                          </CeldaLink>
                          <CeldaLink href={href} numero className={`${PLATA} font-semibold whitespace-nowrap text-text`}>
                            <span>
                              <span className="block">{formatCentavos(row.montoCentavos)}</span>
                              <DebeAngosto centavos={row.debeCentavos} alDia="Cobrado" />
                            </span>
                          </CeldaLink>
                          <CeldaLink href={href} tdClassName={SOLO_ANCHO} className="flex-col !items-start justify-center gap-1 pr-4 lg:pr-5">
                            <EstadoCobro debeCentavos={row.debeCentavos} />
                            {!row.tieneImagen && <Pastilla variante="aviso">Sin comprobante</Pastilla>}
                          </CeldaLink>
                        </tr>
                      );
                    })}
                  </Fragment>
                ))}
              </tbody>
              <tfoot>
                <tr className={FILA_TOTAL}>
                  <th scope="row" className={`${TH_TOTAL} ${PRIMERA}`}>
                    Total
                  </th>
                  <td className={SOLO_ANCHO} />
                  <td className={SOLO_ANCHO} />
                  <td className={`${CELDA_TOTAL} ${PLATA} whitespace-nowrap`}>{formatCentavos(totalMontos(filtered))}</td>
                  <td className={SOLO_ANCHO} />
                </tr>
              </tfoot>
            </table>
          </ContenedorTabla>

          <LinkBoton prefetch={false} href="/comprobantes/nuevo" className={`${BOTON_PRIMARIO} flex md:hidden`}>
            + Cargar venta
          </LinkBoton>
        </>
      )}
    </div>
  );
}
