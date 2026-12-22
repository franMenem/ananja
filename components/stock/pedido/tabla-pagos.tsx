import Link from "next/link";

import {
  BOTON_CELDA,
  CELDA_CON_BOTON,
  ENCABEZADO,
  ENCABEZADO_IZQ,
  ENCABEZADO_PRIMERO,
  PIE,
  PIE_IZQ,
  PIE_PRIMERO,
  PRIMERA_CELDA_CON_BOTON,
  TablaTarjeta,
  LINK_PRIMERA_CELDA,
} from "@/components/stock/pedido/tabla-tarjeta";
import { MEDIO_PAGO_LABELS } from "@/lib/dominio/caja";
import { etiquetaConceptoPago } from "@/lib/dominio/gastos";
import { fechaDiaMes } from "@/lib/dominio/pedidos-tabla";
import { formatCentavos } from "@/lib/money";

export type PagoFila = {
  id: string;
  monto_centavos: number;
  fecha: string;
  medio_pago: "banco" | "mercado_pago" | "efectivo";
  nota: string | null;
  concepto_pago: string | null;
  productos: { presentacion_ml: number | null } | null;
};

/** "Pagos" del detalle de un pedido: cada fila lleva al gasto; fila "Pagado" con el total. */
export function TablaPagos({
  pagos,
  hoy,
  hayAPagar,
}: {
  pagos: PagoFila[];
  hoy: string;
  /** Hay costos a pagar con este pedido (si no hay ningún pago, se avisa). */
  hayAPagar: boolean;
}) {
  if (pagos.length === 0) {
    return (
      <TablaTarjeta titulo="Pagos" id="pedido-pagos" minWidth="min-w-0" conPista={false}>
        <tbody>
          <tr>
            <td className="text-[14px] text-text-muted">
              {hayAPagar ? "Todavía no se registró ningún pago." : "Este pedido no tiene pagos registrados."}
            </td>
          </tr>
        </tbody>
      </TablaTarjeta>
    );
  }
  const total = pagos.reduce((a, p) => a + p.monto_centavos, 0);
  return (
    <TablaTarjeta titulo="Pagos" id="pedido-pagos" minWidth="min-w-[560px]">
      <thead>
        <tr>
          <th scope="col" className={ENCABEZADO_PRIMERO}>
            Fecha
          </th>
          <th scope="col" className={ENCABEZADO_IZQ}>
            Concepto
          </th>
          <th scope="col" className={ENCABEZADO}>
            Monto
          </th>
          <th scope="col" className={`${ENCABEZADO_IZQ} pr-4 lg:pr-5`}>
            Medio
          </th>
        </tr>
      </thead>
      <tbody>
        {pagos.map((p) => {
          const href = `/gastos/${p.id}`;
          return (
            <tr key={p.id}>
              <th scope="row" className={PRIMERA_CELDA_CON_BOTON}>
                <Link prefetch={false} href={href} className={LINK_PRIMERA_CELDA}>
                  {fechaDiaMes(p.fecha, hoy)}
                </Link>
              </th>
              <td className={CELDA_CON_BOTON}>
                <Link prefetch={false} href={href} className={`${BOTON_CELDA} text-text`}>
                  {etiquetaConceptoPago(p.concepto_pago, p.productos?.presentacion_ml) ?? "Pago"}
                  {!p.concepto_pago && p.nota ? ` · ${p.nota}` : ""}
                </Link>
              </td>
              <td className={CELDA_CON_BOTON}>
                <Link prefetch={false} href={href} className={`${BOTON_CELDA} justify-end tabular-nums text-text`}>
                  {formatCentavos(p.monto_centavos)}
                </Link>
              </td>
              <td className={CELDA_CON_BOTON}>
                <Link prefetch={false} href={href} className={`${BOTON_CELDA} pr-4 text-text lg:pr-5`}>
                  {MEDIO_PAGO_LABELS[p.medio_pago]}
                </Link>
              </td>
            </tr>
          );
        })}
      </tbody>
      <tfoot>
        <tr className="bg-background">
          <th scope="row" className={PIE_PRIMERO}>
            Pagado
          </th>
          <td className={PIE_IZQ} />
          <td className={PIE}>{formatCentavos(total)}</td>
          <td className={`${PIE_IZQ} pr-4 lg:pr-5`} />
        </tr>
      </tfoot>
    </TablaTarjeta>
  );
}
