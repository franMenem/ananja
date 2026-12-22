import { CobroDeleteButton } from "@/components/cobros/cobro-delete-button";
import { PLATA, PRIMERA, FECHA, SOLO_ANCHO, SUBLINEA } from "@/components/comprobantes/celda-link";
import {
  CELDA_NUMERO,
  CELDA_PRIMERA,
  CELDA_TEXTO,
  CELDA_TOTAL,
  ContenedorTabla,
  FILA_ENCABEZADO,
  FILA_TOTAL,
  TABLA_AJUSTADA,
  TH_NUMERO,
  TH_PRIMERA,
  TH_TEXTO,
  TH_TOTAL,
} from "@/components/ui/tabla";
import type { FilaCobro } from "@/lib/dominio/ventas-tabla";
import { MEDIO_PAGO_LABELS } from "@/lib/dominio/caja";
import { fechaDeTabla } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";

type CobrosListProps = {
  cobros: FilaCobro[];
  /** `null`: no se pudieron leer los cobros. */
  totalCentavos: number | null;
  hoy: string;
};

/**
 * Tabla de cobros de una venta (detalle), con "Eliminar" en cada cobro
 * posterior. No renderiza nada si se leyó todo y no hubo cobros: el renglón
 * "Cobrado / Debe" que la antecede ya lo dice.
 */
export function CobrosList({ cobros, totalCentavos, hoy }: CobrosListProps) {
  if (cobros.length === 0 && totalCentavos !== null) return null;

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
            <th scope="col" className={`${TH_TEXTO} ${PLATA} w-px`}>
              {/* `relative`: sin él el texto oculto se escapa del scroll y ensancha la página. */}
              <span className="relative block">
                <span className="sr-only">Borrar</span>
              </span>
            </th>
          </tr>
        </thead>
        <tbody>
          {cobros.map((cobro) => (
            <tr key={cobro.clave}>
              <th scope="row" className={`${CELDA_PRIMERA} ${PRIMERA}`}>
                <span className={`block ${FECHA}`}>{fechaDeTabla(cobro.fecha, hoy)}</span>
                <span className={SUBLINEA}>{MEDIO_PAGO_LABELS[cobro.medioPago]}</span>
                {cobro.cobroId === null && (
                  <span className="block text-[13px] font-normal text-text-muted">Al momento de la venta</span>
                )}
                {cobro.nota && <span className="block text-[13px] font-normal text-text-muted">{cobro.nota}</span>}
              </th>
              <td className={`${CELDA_TEXTO} ${SOLO_ANCHO}`}>{MEDIO_PAGO_LABELS[cobro.medioPago]}</td>
              <td className={`${CELDA_NUMERO} ${PLATA} whitespace-nowrap`}>{formatCentavos(cobro.montoCentavos)}</td>
              <td className={`${CELDA_TEXTO} ${PLATA}`}>
                {cobro.cobroId !== null && (
                  <CobroDeleteButton cobroId={cobro.cobroId} montoCentavos={cobro.montoCentavos} />
                )}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className={FILA_TOTAL}>
            <th scope="row" className={`${TH_TOTAL} ${PRIMERA}`}>
              Total
            </th>
            <td className={SOLO_ANCHO} />
            <td className={`${CELDA_TOTAL} ${PLATA} whitespace-nowrap`}>
              {totalCentavos === null ? "—" : formatCentavos(totalCentavos)}
            </td>
            <td />
          </tr>
        </tfoot>
      </table>
    </ContenedorTabla>
  );
}
