"use client";

import Link from "next/link";
import { Fragment, useState, type ReactNode } from "react";

import { EliminarDeudaButton } from "@/components/caja/eliminar-deuda-button";
import { MarcarSaldadaButton } from "@/components/caja/marcar-saldada-button";
import { ReabrirDeudaButton } from "@/components/caja/reabrir-deuda-button";
import { PagosDeudaList } from "@/components/deudas/pagos-deuda-list";
import { ANCHA_2XL, ANCHA_SM, MONTO, MONTO_EN_NOTA } from "@/components/plata/columnas-anchas";
import { BOTON_ACCION_TAREA } from "@/components/ui/boton";
import { LinkBoton } from "@/components/ui/link-boton";
import {
  BLOQUE_FIJO_VISIBLE,
  CELDA_NUMERO,
  CELDA_PRIMERA,
  CELDA_TOTAL,
  ContenedorTabla,
  FILA_ENCABEZADO,
  FILA_TOTAL,
  TABLA_AJUSTADA,
  TH_NUMERO,
  TH_PRIMERA,
  TH_TOTAL,
} from "@/components/ui/tabla";
import type { DeudaConSaldo } from "@/lib/deudas";
import { puedeEliminarDeuda, puedeReabrirDeuda } from "@/lib/dominio/deudas";
import { totalesPorMoneda } from "@/lib/dominio/plata-tablas";
import { fechaDeTabla, hoyISO } from "@/lib/fechas";
import { formatMonto } from "@/lib/money";

const NOTA_FILA = "block text-[14px] font-normal text-text-muted";

function useAbiertas() {
  const [abiertas, setAbiertas] = useState<ReadonlySet<string>>(new Set());
  return {
    estaAbierta: (id: string) => abiertas.has(id),
    alternar: (id: string) =>
      setAbiertas((previas) => {
        const nuevas = new Set(previas);
        if (!nuevas.delete(id)) nuevas.add(id);
        return nuevas;
      }),
  };
}

function BotonDetalle({ id, abierta, alternar }: { id: string; abierta: boolean; alternar: () => void }) {
  return (
    <button
      type="button"
      aria-expanded={abierta}
      aria-controls={`deuda-${id}`}
      onClick={alternar}
      className="inline-flex min-h-11 min-w-11 items-center text-[14px] font-normal text-primary hover:underline"
    >
      Detalle
    </button>
  );
}

function FilaDetalle({ id, abierta, columnas, children }: { id: string; abierta: boolean; columnas: number; children: ReactNode }) {
  return (
    <tr id={`deuda-${id}`} hidden={!abierta}>
      <td colSpan={columnas} className="border-b border-line p-0">
        <div className={BLOQUE_FIJO_VISIBLE}>
          <div className="flex flex-col gap-2 px-4 py-3 text-[14px] break-words text-text-muted lg:px-5">{children}</div>
        </div>
      </td>
    </tr>
  );
}

function RegistrarPago({ id }: { id: string }) {
  return (
    <LinkBoton prefetch={false} href={`/plata/deudas/${id}/pago`} className={BOTON_ACCION_TAREA}>
      Registrar pago
    </LinkBoton>
  );
}

function Pagos({ deuda }: { deuda: DeudaConSaldo }) {
  return (
    <PagosDeudaList
      moneda={deuda.moneda}
      pagos={deuda.pagos.map((p) => ({
        id: p.id,
        montoCentavos: p.monto_centavos,
        montoCajaCentavos: p.monto_caja_centavos,
        medioPago: p.medio_pago,
        fecha: p.fecha,
        nota: p.nota,
      }))}
    />
  );
}

/** Indicación de las deudas que nacen de un pedido: no se tocan a mano. */
function CorregirDesdePedido({ loteId }: { loteId: string }) {
  return (
    <Link
      prefetch={false}
      href={`/stock/lotes/${loteId}`}
      className="inline-flex min-h-11 items-center self-start text-[14px] text-text-muted hover:text-primary"
    >
      Sale de un pedido: se corrige desde el pedido
    </Link>
  );
}

const Titulo = ({ id, children }: { id: string; children: ReactNode }) => (
  <h2 id={id} className="text-[20px] leading-tight font-semibold text-text">
    {children}
  </h2>
);

export function TablaDeudasPendientes({ deudas }: { deudas: DeudaConSaldo[] }) {
  const { estaAbierta, alternar } = useAbiertas();
  const hoy = hoyISO();

  return (
    <ContenedorTabla className="isolate" aria-labelledby="deudas-pendientes" arriba={<Titulo id="deudas-pendientes">Pendientes</Titulo>}>
      {deudas.length === 0 ? (
        <p className="px-4 py-2 text-[16px] text-text-muted lg:px-5">No hay deudas pendientes.</p>
      ) : (
        <table className={TABLA_AJUSTADA}>
          <thead>
            <tr className={FILA_ENCABEZADO}>
              <th scope="col" className={TH_PRIMERA}>
                Deuda
              </th>
              <th scope="col" className={`${ANCHA_2XL.th} text-right`}>
                <span className={ANCHA_2XL.ver}>Total</span>
              </th>
              <th scope="col" className={`${ANCHA_2XL.th} text-right`}>
                <span className={ANCHA_2XL.ver}>Pagado</span>
              </th>
              <th scope="col" className={TH_NUMERO}>
                Resta
              </th>
              <th scope="col" className={`${ANCHA_2XL.th} text-left`}>
                <span className={ANCHA_2XL.ver}>Acción</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {deudas.map((deuda) => {
              const progresoPct =
                deuda.montoCentavos > 0
                  ? Math.min(100, Math.max(0, (deuda.pagadoCentavos / deuda.montoCentavos) * 100))
                  : 0;
              const abierta = estaAbierta(deuda.id);
              return (
                <Fragment key={deuda.id}>
                  <tr>
                    <th scope="row" className={CELDA_PRIMERA}>
                      <span className="block wrap-anywhere">{deuda.descripcion}</span>
                      <span className={NOTA_FILA}>
                        {fechaDeTabla(deuda.fecha, hoy)}
                        {deuda.nota ? ` · ${deuda.nota}` : ""}
                      </span>
                      {/* En la tarjeta angosta, total y pagado van acá. */}
                      <span className={`${NOTA_FILA} ${ANCHA_2XL.angosta}`}>
                        Total <span className={MONTO_EN_NOTA}>{formatMonto(deuda.moneda, deuda.montoCentavos)}</span> ·
                        Pagado <span className={MONTO_EN_NOTA}>{formatMonto(deuda.moneda, deuda.pagadoCentavos)}</span>
                      </span>
                      {deuda.pagadoCentavos > 0 && (
                        <span className="mt-1 block h-1.5 w-full overflow-hidden rounded-full bg-line">
                          <span className="block h-1.5 rounded-full bg-secondary" style={{ width: `${progresoPct}%` }} />
                        </span>
                      )}
                      <BotonDetalle id={deuda.id} abierta={abierta} alternar={() => alternar(deuda.id)} />
                    </th>
                    <td className={`${ANCHA_2XL.td} text-right tabular-nums`}>
                      <span className={`whitespace-nowrap ${ANCHA_2XL.ver}`}>
                        {formatMonto(deuda.moneda, deuda.montoCentavos)}
                      </span>
                    </td>
                    <td className={`${ANCHA_2XL.td} text-right tabular-nums`}>
                      <span className={`whitespace-nowrap ${ANCHA_2XL.ver}`}>
                        {formatMonto(deuda.moneda, deuda.pagadoCentavos)}
                      </span>
                    </td>
                    <td
                      className={`${CELDA_NUMERO} ${MONTO} font-semibold ${
                        deuda.restanteCentavos > 0 ? "text-accent" : "text-text"
                      }`}
                    >
                      <span className="whitespace-nowrap">{formatMonto(deuda.moneda, deuda.restanteCentavos)}</span>
                      <div className={`mt-1 font-normal ${ANCHA_2XL.angosta}`}>
                        <RegistrarPago id={deuda.id} />
                      </div>
                    </td>
                    <td className={ANCHA_2XL.td}>
                      <div className={`whitespace-nowrap ${ANCHA_2XL.ver}`}>
                        <RegistrarPago id={deuda.id} />
                      </div>
                    </td>
                  </tr>
                  <FilaDetalle id={deuda.id} abierta={abierta} columnas={5}>
                    <Pagos deuda={deuda} />
                    {deuda.loteId && <CorregirDesdePedido loteId={deuda.loteId} />}
                    <div className="flex flex-wrap items-center gap-x-4">
                      <MarcarSaldadaButton
                        deudaId={deuda.id}
                        descripcion={deuda.descripcion}
                        moneda={deuda.moneda}
                        montoCentavos={deuda.restanteCentavos}
                      />
                      {puedeEliminarDeuda(deuda) && (
                        <EliminarDeudaButton
                          deudaId={deuda.id}
                          descripcion={deuda.descripcion}
                          moneda={deuda.moneda}
                          montoCentavos={deuda.montoCentavos}
                        />
                      )}
                    </div>
                  </FilaDetalle>
                </Fragment>
              );
            })}
          </tbody>
          <tfoot>
            {totalesPorMoneda(deudas).map((t) => (
              <tr key={t.moneda} className={FILA_TOTAL}>
                <th scope="row" className={TH_TOTAL}>
                  {t.moneda === "USD" ? "Total USD" : "Total"}
                  <span className={`${NOTA_FILA} ${ANCHA_2XL.angosta}`}>
                    de <span className={MONTO_EN_NOTA}>{formatMonto(t.moneda, t.montoCentavos)}</span> · pagado{" "}
                    <span className={MONTO_EN_NOTA}>{formatMonto(t.moneda, t.pagadoCentavos)}</span>
                  </span>
                </th>
                <td className={`${ANCHA_2XL.pie} text-right font-bold tabular-nums text-text`}>
                  <span className={`whitespace-nowrap ${ANCHA_2XL.ver}`}>{formatMonto(t.moneda, t.montoCentavos)}</span>
                </td>
                <td className={`${ANCHA_2XL.pie} text-right font-bold tabular-nums text-text`}>
                  <span className={`whitespace-nowrap ${ANCHA_2XL.ver}`}>{formatMonto(t.moneda, t.pagadoCentavos)}</span>
                </td>
                <td className={`${CELDA_TOTAL} ${MONTO} whitespace-nowrap`}>{formatMonto(t.moneda, t.restanteCentavos)}</td>
                <td className={ANCHA_2XL.pie} />
              </tr>
            ))}
          </tfoot>
        </table>
      )}
    </ContenedorTabla>
  );
}

export function TablaDeudasSaldadas({ deudas }: { deudas: DeudaConSaldo[] }) {
  const { estaAbierta, alternar } = useAbiertas();
  const hoy = hoyISO();

  return (
    <ContenedorTabla className="isolate" aria-labelledby="deudas-saldadas" arriba={<Titulo id="deudas-saldadas">Saldadas</Titulo>}>
      {deudas.length === 0 ? (
        <p className="px-4 py-2 text-[16px] text-text-muted lg:px-5">Todavía no hay ninguna.</p>
      ) : (
        <table className={TABLA_AJUSTADA}>
          <thead>
            <tr className={FILA_ENCABEZADO}>
              <th scope="col" className={TH_PRIMERA}>
                Deuda
              </th>
              <th scope="col" className={`${ANCHA_SM.th} text-right`}>
                <span className={ANCHA_SM.ver}>Saldada</span>
              </th>
              <th scope="col" className={TH_NUMERO}>
                Monto
              </th>
            </tr>
          </thead>
          <tbody>
            {deudas.map((deuda) => {
              const eliminar = puedeEliminarDeuda(deuda);
              const reabrir = puedeReabrirDeuda(deuda);
              const hayDetalle = deuda.pagos.length > 0 || Boolean(deuda.loteId) || eliminar || reabrir;
              const abierta = estaAbierta(deuda.id);
              return (
                <Fragment key={deuda.id}>
                  <tr>
                    <th scope="row" className={CELDA_PRIMERA}>
                      <span className="block wrap-anywhere line-through">{deuda.descripcion}</span>
                      <span className={`${NOTA_FILA} ${ANCHA_SM.angosta}`}>
                        Saldada {fechaDeTabla(deuda.saldadaEn as string, hoy)}
                      </span>
                      {hayDetalle && (
                        <BotonDetalle id={deuda.id} abierta={abierta} alternar={() => alternar(deuda.id)} />
                      )}
                    </th>
                    <td className={`${ANCHA_SM.td} text-right tabular-nums`}>
                      <span className={`whitespace-nowrap ${ANCHA_SM.ver}`}>
                        {fechaDeTabla(deuda.saldadaEn as string, hoy)}
                      </span>
                    </td>
                    <td className={`${CELDA_NUMERO} ${MONTO} whitespace-nowrap text-text-muted`}>
                      {formatMonto(deuda.moneda, deuda.montoCentavos)}
                    </td>
                  </tr>
                  {hayDetalle && (
                    <FilaDetalle id={deuda.id} abierta={abierta} columnas={3}>
                      <Pagos deuda={deuda} />
                      {deuda.loteId && <CorregirDesdePedido loteId={deuda.loteId} />}
                      {(reabrir || eliminar) && (
                        <div className="flex flex-wrap items-center gap-x-4">
                          {reabrir && (
                            <ReabrirDeudaButton
                              deudaId={deuda.id}
                              descripcion={deuda.descripcion}
                              moneda={deuda.moneda}
                              restanteCentavos={deuda.restanteCentavos}
                            />
                          )}
                          {eliminar && (
                            <EliminarDeudaButton
                              deudaId={deuda.id}
                              descripcion={deuda.descripcion}
                              moneda={deuda.moneda}
                              montoCentavos={deuda.montoCentavos}
                            />
                          )}
                        </div>
                      )}
                    </FilaDetalle>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      )}
    </ContenedorTabla>
  );
}
