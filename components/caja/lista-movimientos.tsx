"use client";

import Link from "next/link";
import { Fragment, useState } from "react";

import { AjusteCajaAcciones } from "@/components/caja/ajuste-caja-acciones";
import { EliminarDepositoAccion } from "@/components/caja/eliminar-deposito-accion";
import { EliminarMovimientoAccion } from "@/components/caja/eliminar-movimiento-accion";
import {
  BLOQUE_FIJO_VISIBLE,
  CELDA_NUMERO,
  CELDA_PRIMERA,
  FILA_ENCABEZADO,
  TABLA_AJUSTADA,
  TH_NUMERO,
  TH_PRIMERA,
} from "@/components/ui/tabla";
import { ANCHA_2XL as ANCHA, MONTO } from "@/components/plata/columnas-anchas";
import { fechaDeTabla, formatFecha, hoyISO } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";
import type { FilaMovimiento } from "@/lib/data/plata";

export interface ItemMovimiento {
  fila: FilaMovimiento;
  /** Centavos con signo que mueve el saldo de ESTA lista. */
  montoCentavos: number;
  /** Pasa plata de un lugar a otro (lista general): "⇄" sin signo. */
  neutro?: boolean;
  /** Lista general de Caja. */
  mostrarDonde?: boolean;
}

const CLASE_LINK = "inline-flex min-h-11 items-center self-start text-[15px] font-semibold text-primary hover:underline";

/**
 * Movimientos de plata (Plata, Mercado Pago / Banco, "en manos de") en tabla:
 * fecha, qué pasó, dónde y monto con signo (entrada en verde, transferencia
 * neutra con "⇄"). El botón "Detalle" abre la fila: ahí viven el link al
 * comprobante/pedido y las acciones (editar o eliminar ajuste, ver
 * comprobante, eliminar, dónde se corrige). Sin fila Total: la lista está
 * paginada. Va dentro de una `Tarjeta`.
 */
export function ListaMovimientos({
  items,
  vacio,
}: {
  items: ItemMovimiento[];
  vacio: string;
}) {
  const [abiertos, setAbiertos] = useState<ReadonlySet<string>>(new Set());
  const hoy = hoyISO();

  if (items.length === 0) {
    return vacio ? <p className="py-3 text-[16px] text-text-muted">{vacio}</p> : null;
  }

  function alternar(clave: string) {
    setAbiertos((previos) => {
      const nuevos = new Set(previos);
      if (!nuevos.delete(clave)) nuevos.add(clave);
      return nuevos;
    });
  }

  return (
    <div className="@container isolate min-w-0">
      <div className="-mx-4 overflow-x-auto lg:-mx-5">
        <table className={TABLA_AJUSTADA}>
          <thead>
            <tr className={FILA_ENCABEZADO}>
              <th scope="col" className={TH_PRIMERA}>
                Fecha
              </th>
              <th scope="col" className={`${ANCHA.th} text-left`}>
                <span className={ANCHA.ver}>Qué pasó</span>
              </th>
              <th scope="col" className={`${ANCHA.th} text-left`}>
                <span className={ANCHA.ver}>Dónde</span>
              </th>
              <th scope="col" className={TH_NUMERO}>
                Monto
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map(({ fila, montoCentavos, neutro = false }) => {
              const positivo = montoCentavos >= 0;
              const signo = neutro ? "⇄" : positivo ? "+" : "−";
              const abierto = abiertos.has(fila.key);
              const idDetalle = `movimiento-${fila.key}`;
              return (
                <Fragment key={fila.key}>
                  <tr>
                    <th scope="row" className={CELDA_PRIMERA}>
                      <span className="block @min-[18rem]:whitespace-nowrap">{fechaDeTabla(fila.fecha, hoy)}</span>
                      {/* En la tarjeta angosta, qué pasó y dónde van acá. */}
                      <span className={`block font-normal wrap-anywhere text-text ${ANCHA.angosta}`}>{fila.titulo}</span>
                      <span className={`block text-[14px] font-normal wrap-anywhere text-text-muted ${ANCHA.angosta}`}>
                        {fila.donde}
                      </span>
                      <button
                        type="button"
                        aria-expanded={abierto}
                        aria-controls={idDetalle}
                        onClick={() => alternar(fila.key)}
                        className="inline-flex min-h-11 min-w-11 items-center text-[14px] font-normal text-primary hover:underline"
                      >
                        Detalle
                      </button>
                    </th>
                    <td className={ANCHA.td}>
                      <span className={`break-words text-text ${ANCHA.ver}`}>{fila.titulo}</span>
                    </td>
                    <td className={ANCHA.td}>
                      <span className={`break-words text-text-muted ${ANCHA.ver}`}>{fila.donde}</span>
                    </td>
                    <td
                      className={`${CELDA_NUMERO} ${MONTO} font-semibold whitespace-nowrap ${
                        !neutro && positivo ? "text-secondary" : "text-text"
                      }`}
                    >
                      {signo} {formatCentavos(Math.abs(montoCentavos))}
                    </td>
                  </tr>
                  <tr id={idDetalle} hidden={!abierto}>
                    <td colSpan={4} className="border-b border-line p-0">
                      <div className={BLOQUE_FIJO_VISIBLE}>
                        <div className="flex flex-col gap-2 px-4 py-3 text-[14px] break-words text-text-muted lg:px-5">
                          <Detalle fila={fila} />
                        </div>
                      </div>
                    </td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Detalle({ fila }: { fila: FilaMovimiento }) {
  return (
    <>
      {fila.detalle && <p>{fila.detalle}</p>}
      <p>{[fila.donde, formatFecha(fila.fecha)].filter(Boolean).join(" · ")}</p>
      {fila.href && fila.href !== fila.corregirEn?.href && (
        <Link prefetch={false} href={fila.href} className={CLASE_LINK}>
          Ver el detalle
        </Link>
      )}
      {fila.ajuste && (
        <AjusteCajaAcciones
          ajusteId={fila.id}
          medioPago={fila.ajuste.medioPago}
          montoCentavos={fila.ajuste.montoCentavos}
          nota={fila.ajuste.nota}
          fecha={fila.fecha}
          className="flex gap-3"
        />
      )}
      {fila.deposito && (
        <div className="flex gap-3">
          {fila.comprobanteUrl && (
            <a
              href={fila.comprobanteUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 items-center text-[14px] text-text-muted hover:text-primary"
            >
              Ver comprobante
            </a>
          )}
          {/* `contents`: el botón Eliminar queda en esta misma fila, al lado
              del link, sin su propio contenedor. */}
          <EliminarDepositoAccion
            depositoId={fila.id}
            medioPago={fila.deposito.medioPago}
            montoCentavos={fila.deposito.montoCentavos}
            tenedor={fila.deposito.tenedor}
            className="contents"
          />
        </div>
      )}
      {fila.eliminar && <EliminarMovimientoAccion id={fila.id} accion={fila.eliminar} className="flex gap-3" />}
      {fila.corregirEn && (
        <Link
          prefetch={false}
          href={fila.corregirEn.href}
          className="inline-flex min-h-11 items-center self-start break-words text-[14px] text-text-muted hover:text-primary"
        >
          {fila.corregirEn.texto}
        </Link>
      )}
    </>
  );
}
