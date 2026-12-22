import Link from "next/link";

import {
  CELDA,
  CELDA_IZQ,
  ENCABEZADO,
  ENCABEZADO_IZQ,
  PIE,
  PIE_IZQ,
  PIE_PRIMERO,
  PRIMERA_CELDA,
  SUB,
  TablaTarjeta,
  ENCABEZADO_PRIMERO,
} from "@/components/stock/pedido/tabla-tarjeta";
import { formatProductosEnManos, type PersonaEnManos } from "@/lib/dominio/lote-en-manos";
import { textoVariacion, type FilaTamano, type TotalesTamanos } from "@/lib/dominio/pedidos-tabla";
import { fechaDeTabla } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";
import { formatPresentacion } from "@/lib/negocio";

const SIN_DATO = <span className="text-text-muted">—</span>;
const num = (n: number | null) => (n === null ? SIN_DATO : n);

/**
 * "Botellas y costo por tamaño" del detalle de un pedido: cuántas llegaron y
 * dónde están (mismo cálculo que Botellas), cuántas se vendieron o se
 * perdieron, el costo de producir cada botella y cuánto cambió contra el
 * pedido anterior del mismo tamaño. Debajo, quién tiene botellas de este
 * pedido y lo que tiene que entrar por lo vendido.
 */
export function TablaBotellasTamano({
  filas,
  totales,
  enManosError,
  hoy,
  personasEnManos,
  esperadoPorVendidasCentavos,
  esperadoTotalCentavos,
}: {
  filas: FilaTamano[];
  totales: TotalesTamanos;
  enManosError: boolean;
  hoy: string;
  personasEnManos: PersonaEnManos[];
  esperadoPorVendidasCentavos: number;
  esperadoTotalCentavos: number;
}) {
  const mostrarCierre =
    !enManosError &&
    !totales.cierreRecortado &&
    totales.llegaron !== null &&
    totales.revendedoras !== null &&
    totales.yaSalieron !== null;
  return (
    <TablaTarjeta
      titulo="Botellas y costo por tamaño"
      id="pedido-tamanos"
      minWidth={totales.hayPerdidas ? "min-w-[860px]" : "min-w-[780px]"}
      pie={
        <div className="flex flex-col gap-2 text-[14px] text-text-muted">
          <p>
            Costo por botella = costo total del tamaño ÷ botellas que llegaron. Ya salieron = vendidas, degustaciones,
            roturas y regalos (Vendidas y Pérdidas se muestran aparte: no se pierde ningún número).
          </p>
          {mostrarCierre && (
            <p>
              {totales.llegaron} llegaron = {totales.deposito} en depósito + {totales.revendedoras} con revendedoras +{" "}
              {totales.yaSalieron} que ya salieron.
            </p>
          )}
          {totales.cierreRecortado && !enManosError && (
            <p className="rounded-xl bg-background p-3">
              Las cuentas de este pedido no cierran: salieron más botellas de las que llegaron. Se muestran los números
              tal cual.
            </p>
          )}
          {!enManosError && personasEnManos.length > 0 && (
            <details className="group">
              <summary className="inline-flex min-h-11 cursor-pointer items-center text-[15px] font-semibold text-primary">
                Quién tiene botellas de este pedido
              </summary>
              <div className="mt-1 flex flex-col gap-1.5">
                {personasEnManos.map((persona) => (
                  <div
                    key={persona.vendedorId}
                    className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-[14px]"
                  >
                    <Link
                      prefetch={false}
                      href={`/revendedores/${persona.vendedorId}`}
                      className="inline-flex min-h-11 min-w-0 items-center break-words text-primary underline decoration-mark underline-offset-4"
                    >
                      {persona.nombre}
                    </Link>
                    <span className="tabular-nums">{formatProductosEnManos(persona.productos)}</span>
                  </div>
                ))}
              </div>
            </details>
          )}
          {esperadoTotalCentavos > 0 && (
            <p className="text-text tabular-nums">
              Tiene que entrar por lo vendido <strong>{formatCentavos(esperadoPorVendidasCentavos)}</strong>
              <span className="text-text-muted"> · si se vende todo {formatCentavos(esperadoTotalCentavos)}</span>
            </p>
          )}
        </div>
      }
    >
      <thead>
        <tr>
          <th scope="col" className={ENCABEZADO_PRIMERO}>
            Tamaño
          </th>
          <th scope="col" className={ENCABEZADO}>
            Llegaron
          </th>
          <th scope="col" className={ENCABEZADO}>
            En depósito
          </th>
          <th scope="col" className={ENCABEZADO}>
            En revendedoras
          </th>
          <th scope="col" className={ENCABEZADO}>
            Vendidas
          </th>
          <th scope="col" className={ENCABEZADO}>
            Ya salieron
          </th>
          {totales.hayPerdidas && (
            <th scope="col" className={ENCABEZADO}>
              Pérdidas
            </th>
          )}
          <th scope="col" className={ENCABEZADO}>
            Costo por botella
          </th>
          <th scope="col" className={`${ENCABEZADO_IZQ} pr-4 lg:pr-5`}>
            vs pedido anterior
          </th>
        </tr>
      </thead>
      <tbody>
        {filas.map((f) => {
          const v = textoVariacion(f.variacion);
          return (
            <tr key={f.productoId}>
              <th scope="row" className={`${PRIMERA_CELDA} whitespace-nowrap`}>
                {formatPresentacion(f.presentacionMl)}
              </th>
              <td className={CELDA}>{num(f.llegaron)}</td>
              <td className={CELDA}>{f.deposito}</td>
              <td className={CELDA}>{num(f.revendedoras)}</td>
              <td className={CELDA}>{f.vendidas}</td>
              <td className={CELDA}>{num(f.yaSalieron)}</td>
              {totales.hayPerdidas && <td className={CELDA}>{f.perdidas}</td>}
              <td className={`${CELDA} whitespace-nowrap`}>
                {f.costoPorBotellaCentavos === null ? (
                  <span className="text-text-muted">Sin costos</span>
                ) : (
                  <>
                    <b className="text-text">{formatCentavos(f.costoPorBotellaCentavos)}</b>
                    {f.aRevendedorasCentavos !== null && (
                      <span className={SUB}>
                        a revendedoras {formatCentavos(f.aRevendedorasCentavos, { sinCentavosCeros: true })}
                      </span>
                    )}
                    {f.calculadoCentavos !== null && (
                      <span className={SUB}>calculado {formatCentavos(f.calculadoCentavos)}</span>
                    )}
                    {f.vigenteDepositoCentavos !== null && (
                      <span className={SUB}>vigente en depósito {formatCentavos(f.vigenteDepositoCentavos, { sinCentavosCeros: true })}</span>
                    )}
                  </>
                )}
              </td>
              <td className={`${CELDA_IZQ} pr-4 whitespace-nowrap lg:pr-5`}>
                {f.costoPorBotellaCentavos === null ? (
                  SIN_DATO
                ) : (
                  <>
                    <span
                      className={
                        v.tono === "sube" ? "font-semibold text-warning" : v.tono === "baja" ? "font-semibold text-secondary" : "text-text-muted"
                      }
                    >
                      {v.principal}
                    </span>
                    {f.variacion.anterior && v.tono !== "neutro" && (
                      <span className={SUB}>
                        {f.variacion.anterior.fecha ? `el ${fechaDeTabla(f.variacion.anterior.fecha, hoy)}: ` : "antes: "}
                        {formatCentavos(f.variacion.anterior.costoCentavos)}
                      </span>
                    )}
                  </>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
      <tfoot>
        <tr className="bg-background">
          <th scope="row" className={PIE_PRIMERO}>
            Total
          </th>
          <td className={PIE}>{num(totales.llegaron)}</td>
          <td className={PIE}>{totales.deposito}</td>
          <td className={PIE}>{num(totales.revendedoras)}</td>
          <td className={PIE}>{totales.vendidas}</td>
          <td className={PIE}>{num(totales.yaSalieron)}</td>
          {totales.hayPerdidas && <td className={PIE}>{totales.perdidas}</td>}
          <td className={PIE} />
          <td className={`${PIE_IZQ} pr-4 lg:pr-5`} />
        </tr>
      </tfoot>
    </TablaTarjeta>
  );
}
