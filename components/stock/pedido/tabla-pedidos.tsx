import Link from "next/link";

import { PastillaEstadoPedido } from "@/components/stock/pedido/estado-pedido";
import {
  CELDA,
  CELDA_IZQ,
  ENCABEZADO,
  ENCABEZADO_IZQ,
  ENCABEZADO_PRIMERO,
  LINK_PRIMERA_CELDA,
  PIE,
  PIE_IZQ,
  PIE_PRIMERO,
  PRIMERA_CELDA_CON_BOTON,
  SUB,
  TablaTarjeta,
  tonoFalta,
} from "@/components/stock/pedido/tabla-tarjeta";
import {
  botellasTexto,
  textoUsd,
  type FilaListaPedido,
  type TablaListaPedidos,
} from "@/lib/dominio/pedidos-tabla";
import { fechaDeTabla } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";
import { formatPresentacion } from "@/lib/negocio";

const SIN_DATO = <span className="text-text-muted">—</span>;

/** "200×250 ml · 300×500 ml", cada tamaño en un bloque que no se parte. */
function Tamanos({ items }: { items: FilaListaPedido["items"] }) {
  return (
    <>
      {items.map((i, n) => (
        <span key={i.productoId}>
          {n > 0 && " · "}
          <span className="whitespace-nowrap">
            {i.cantidad}×{formatPresentacion(i.presentacionMl).replace(" ", "\u00a0")}
          </span>
        </span>
      ))}
    </>
  );
}

function FaltaUsd({ centavos }: { centavos: number }) {
  if (centavos <= 0) return null;
  return <span className={`${SUB} font-semibold text-accent`}>+ {textoUsd(centavos)} de aceite</span>;
}

/**
 * Lista de pedidos en tabla: una fila por pedido y una fila Total. "Costo
 * total" lleva debajo lo que se le paga en pesos al proveedor (no coincide con
 * Pagado + Falta: el aceite va en dólares, las etiquetas ya estaban compradas
 * y el envasado se paga sin IVA).
 */
export function TablaPedidos({ tabla, hoy, enManosError }: { tabla: TablaListaPedidos; hoy: string; enManosError: boolean }) {
  const { filas, sinPedido, totales, quedanTotal } = tabla;
  return (
    <TablaTarjeta
      titulo="Pedidos"
      tituloOculto
      id="lista-pedidos"
      minWidth="min-w-[880px]"
      pie={
        <div className="flex flex-col gap-1 text-[14px] text-text-muted">
          <p>
            {enManosError
              ? `Quedan en el depósito ${quedanTotal.deposito}.`
              : `Quedan en total ${quedanTotal.total}, igual que en Botellas.`}{" "}
            Tocá la fecha de un pedido para ver su detalle.
          </p>
          <p>
            Costo total incluye lo que no se paga con este pedido (aceite en dólares, etiquetas ya compradas, IVA). Debajo
            va lo que sí se le paga al proveedor en pesos.
          </p>
        </div>
      }
    >
      <thead>
        <tr>
          <th scope="col" className={ENCABEZADO_PRIMERO}>
            Fecha
          </th>
          <th scope="col" className={ENCABEZADO_IZQ}>
            Botellas por tamaño
          </th>
          <th scope="col" className={ENCABEZADO}>
            Quedan
            <span className={SUB}>depósito + revendedoras</span>
          </th>
          <th scope="col" className={ENCABEZADO}>
            Costo total
          </th>
          <th scope="col" className={ENCABEZADO}>
            Pagado
          </th>
          <th scope="col" className={ENCABEZADO}>
            Falta pagar
          </th>
          <th scope="col" className={`${ENCABEZADO_IZQ} pr-4 lg:pr-5`}>
            Estado
          </th>
        </tr>
      </thead>
      <tbody>
        {filas.map((f) => (
          <tr key={f.loteId}>
            <th scope="row" className={PRIMERA_CELDA_CON_BOTON}>
              <Link
                prefetch={false}
                href={`/stock/lotes/${f.loteId}`}
                className={LINK_PRIMERA_CELDA}
              >
                {f.fecha ? fechaDeTabla(f.fecha, hoy) : "Sin fecha"}
              </Link>
            </th>
            <td className={CELDA_IZQ}>
              <Tamanos items={f.items} />
            </td>
            <td className={CELDA}>
              {f.quedan ? (
                <>
                  <b className="text-text">{f.quedan.total}</b>
                  <span className={SUB}>
                    {f.quedan.deposito} + {enManosError ? "—" : f.quedan.revendedoras}
                  </span>
                </>
              ) : (
                SIN_DATO
              )}
            </td>
            <td className={CELDA}>
              {f.costoTotalCentavos === null ? (
                SIN_DATO
              ) : (
                <>
                  {formatCentavos(f.costoTotalCentavos)}
                  <span className={SUB}>a pagar {formatCentavos(f.aPagarCentavos)}</span>
                </>
              )}
            </td>
            <td className={CELDA}>{f.tieneCostos ? formatCentavos(f.pagadoCentavos) : SIN_DATO}</td>
            <td className={CELDA}>
              {f.tieneCostos ? (
                <>
                  <span className={tonoFalta(f.faltaCentavos)}>{formatCentavos(f.faltaCentavos)}</span>
                  <FaltaUsd centavos={f.usdPendienteCentavos} />
                </>
              ) : (
                SIN_DATO
              )}
            </td>
            <td className={`${CELDA_IZQ} pr-4 lg:pr-5`}>
              <PastillaEstadoPedido estado={f.estado} />
            </td>
          </tr>
        ))}
        {sinPedido && (
          <tr>
            <th scope="row" className="sticky left-0 z-10 border-b border-line bg-surface px-4 py-2 text-left font-semibold whitespace-nowrap text-text lg:px-5">
              Sin pedido
            </th>
            <td className={`${CELDA_IZQ} text-text-muted`}>Botellas que no se pueden atribuir a un pedido</td>
            <td className={CELDA}>
              <b className="text-text">{sinPedido.total}</b>
              <span className={SUB}>
                {sinPedido.deposito} + {enManosError ? "—" : sinPedido.revendedoras}
              </span>
            </td>
            <td className={CELDA}>{SIN_DATO}</td>
            <td className={CELDA}>{SIN_DATO}</td>
            <td className={CELDA}>{SIN_DATO}</td>
            <td className={`${CELDA_IZQ} pr-4 lg:pr-5`} />
          </tr>
        )}
      </tbody>
      <tfoot>
        <tr className="bg-background">
          <th scope="row" className={PIE_PRIMERO}>
            Total
          </th>
          <td className={PIE_IZQ}>{botellasTexto(totales.botellas)}</td>
          <td className={PIE}>{totales.quedan}</td>
          <td className={PIE}>{formatCentavos(totales.costoTotalCentavos)}</td>
          <td className={PIE}>{formatCentavos(totales.pagadoCentavos)}</td>
          <td className={PIE}>
            <span className={tonoFalta(totales.faltaCentavos)}>{formatCentavos(totales.faltaCentavos)}</span>
            <FaltaUsd centavos={totales.usdPendienteCentavos} />
          </td>
          <td className="px-2.5 py-2 pr-4 lg:pr-5" />
        </tr>
      </tfoot>
    </TablaTarjeta>
  );
}
