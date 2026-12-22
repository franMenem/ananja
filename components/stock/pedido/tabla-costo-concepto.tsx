import Link from "next/link";

import {
  CELDA,
  ENCABEZADO,
  ENCABEZADO_PRIMERO,
  PIE,
  PIE_PRIMERO,
  PRIMERA_CELDA,
  SUB,
  TablaTarjeta,
  tonoFalta,
} from "@/components/stock/pedido/tabla-tarjeta";
import type { FilaConcepto, TablaConceptos } from "@/lib/dominio/pedidos-tabla";
import { textoUsd } from "@/lib/dominio/pedidos-tabla";
import { formatCentavos } from "@/lib/money";

const SIN_DATO = <span className="text-text-muted">—</span>;

function Monto({ centavos }: { centavos: number | null }) {
  return centavos === null ? SIN_DATO : <>{formatCentavos(centavos)}</>;
}

function FilaAceiteUsd({ f }: { f: FilaConcepto }) {
  const usd = f.usd!;
  return (
    <>
      <td className={CELDA}>
        {textoUsd(usd.debeCentavos)}
        <span className={SUB}>en dólares</span>
      </td>
      <td className={CELDA}>{textoUsd(usd.pagadoCentavos)}</td>
      <td className={CELDA}>
        <span className={usd.faltaCentavos > 0 ? "font-semibold text-accent" : "text-text-muted"}>
          {textoUsd(usd.faltaCentavos)}
        </span>
        {usd.faltaCentavos > 0 && usd.deudaId && (
          <Link
            prefetch={false}
            href={`/plata/deudas/${usd.deudaId}/pago`}
            className="flex min-h-11 items-center justify-end text-[15px] font-semibold text-primary underline decoration-mark underline-offset-4"
          >
            Pagar
          </Link>
        )}
      </td>
    </>
  );
}

/**
 * "Costo por concepto": cuánto costó cada cosa, cuánto de eso se paga con este
 * pedido, cuánto se pagó y cuánto falta. El IVA no es una fila: no se paga
 * por separado, va dentro del envasado. El Total de costo es exactamente el
 * "costo total" del pedido (sin gastos legado).
 */
export function TablaCostoConcepto({ tabla }: { tabla: TablaConceptos }) {
  return (
    <TablaTarjeta
      titulo="Costo por concepto"
      id="pedido-conceptos"
      minWidth="min-w-[720px]"
      pie={
        <div className="flex flex-col gap-1 text-[14px] text-text-muted">
          <p>
            Costo total incluye lo que no se paga con este pedido: el aceite va en dólares y las etiquetas ya estaban
            compradas. El aceite en dólares no se suma a los pesos.
          </p>
          {tabla.aceiteSinDeuda && (
            <p>
              Este pedido no generó una deuda automática con el proveedor: el precio del aceite no se cargó en dólares por
              litro (se usó un precio en pesos o el promedio del depósito).
            </p>
          )}
        </div>
      }
    >
      <thead>
        <tr>
          <th scope="col" className={ENCABEZADO_PRIMERO}>
            Concepto
          </th>
          <th scope="col" className={ENCABEZADO}>
            Costo
          </th>
          <th scope="col" className={ENCABEZADO}>
            Se paga en este pedido
          </th>
          <th scope="col" className={ENCABEZADO}>
            Pagado
          </th>
          <th scope="col" className={`${ENCABEZADO} pr-4 lg:pr-5`}>
            Falta pagar
          </th>
        </tr>
      </thead>
      <tbody>
        {tabla.filas.map((f) => (
          <tr key={f.clave}>
            <th scope="row" className={PRIMERA_CELDA}>
              {f.etiqueta}
              {f.sub && <span className={`${SUB} max-w-[16rem]`}>{f.sub}</span>}
            </th>
            <td className={CELDA}>{formatCentavos(f.costoCentavos)}</td>
            {f.usd ? (
              <FilaAceiteUsd f={f} />
            ) : (
              <>
                <td className={CELDA}>
                  <Monto centavos={f.sePagaCentavos} />
                </td>
                <td className={CELDA}>
                  <Monto centavos={f.pagadoCentavos} />
                </td>
                <td className={CELDA}>
                  {f.faltaCentavos === null ? (
                    SIN_DATO
                  ) : (
                    <span className={tonoFalta(f.faltaCentavos)}>{formatCentavos(f.faltaCentavos)}</span>
                  )}
                </td>
              </>
            )}
          </tr>
        ))}
        {tabla.pagosSinConceptoCentavos > 0 && (
          <tr>
            <th scope="row" className={PRIMERA_CELDA}>
              Pagos sin concepto
              <span className={SUB}>de antes de separar por concepto</span>
            </th>
            <td className={CELDA}>{SIN_DATO}</td>
            <td className={CELDA}>{SIN_DATO}</td>
            <td className={CELDA}>{formatCentavos(tabla.pagosSinConceptoCentavos)}</td>
            <td className={CELDA}>{SIN_DATO}</td>
          </tr>
        )}
      </tbody>
      <tfoot>
        <tr className="bg-background">
          <th scope="row" className={PIE_PRIMERO}>
            Total
          </th>
          <td className={PIE}>{formatCentavos(tabla.total.costoCentavos)}</td>
          <td className={PIE}>{formatCentavos(tabla.total.sePagaCentavos)}</td>
          <td className={PIE}>{formatCentavos(tabla.total.pagadoCentavos)}</td>
          <td className={PIE}>
            <span className={tonoFalta(tabla.total.faltaCentavos)}>{formatCentavos(tabla.total.faltaCentavos)}</span>
          </td>
        </tr>
      </tfoot>
    </TablaTarjeta>
  );
}
