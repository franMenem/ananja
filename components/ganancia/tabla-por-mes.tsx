import { claseGanaste } from "@/components/plata/resultado-mes";
import {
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
import { reglaGanancia, type TotalMeses } from "@/lib/dominio/gastos-ganancia-tabla";
import { notaUnidadesSinCosto, type FilaGananciaAnanjaPeriodo } from "@/lib/dominio/margen";
import { labelDePeriodo } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";

/** Menos relleno y letra más chica en angosto, para que Mes y Ganaste se vean
 * sin deslizar. */
const COMPACTA = "@max-3xl:px-1.5 @max-3xl:text-[14px]";
const PRIMERA_ANGOSTA = "@max-3xl:pl-3 @max-3xl:pr-1.5 @max-3xl:text-[14px] @max-xl:max-w-none";
/** En una tarjeta angosta quedan Mes y Ganaste, sin deslizar: margen y gastos
 * pasan debajo del mes. */
const SOLO_ANCHO = "hidden @xl:table-cell";
const NUMERO = `${CELDA_NUMERO} ${COMPACTA} whitespace-nowrap`;
const PIE = `${CELDA_TOTAL} ${COMPACTA} whitespace-nowrap align-top`;
/** El rótulo del mes puede partirse en dos renglones en angosto. */
const ROTULO = "block whitespace-normal @max-3xl:max-w-[6.5rem]";

/** Margen del mes o del Total, con la nota de botellas sin costo debajo. */
function Margen({ centavos, unidadesSinCosto }: { centavos: number | null; unidadesSinCosto: number }) {
  const nota = notaUnidadesSinCosto(unidadesSinCosto);
  return (
    <>
      {centavos === null ? "—" : formatCentavos(centavos)}
      {nota && (
        <span className="ml-auto block max-w-[9rem] text-[14px] font-normal @max-3xl:max-w-[7.5rem] @max-3xl:text-[13px] whitespace-normal text-text-muted">
          {nota}
        </span>
      )}
    </>
  );
}

function Ganaste({ centavos }: { centavos: number | null }) {
  if (centavos === null) return <span className="text-text-muted">—</span>;
  return <span className={claseGanaste(centavos)}>{formatCentavos(centavos)}</span>;
}

/** Lo que en ancho son dos columnas, en angosto va debajo del mes. */
function Sublinea({
  margenCentavos,
  unidadesSinCosto,
  gastosCentavos,
}: {
  margenCentavos: number | null;
  unidadesSinCosto: number;
  gastosCentavos: number;
}) {
  const nota = notaUnidadesSinCosto(unidadesSinCosto);
  return (
    <span className="block text-[13px] font-normal text-text-muted tabular-nums @xl:hidden">
      <span className="block">
        Margen <span className="whitespace-nowrap">{margenCentavos === null ? "—" : formatCentavos(margenCentavos)}</span>
      </span>
      {nota && <span className="block">{nota}</span>}
      <span className="block">
        Gastos <span className="whitespace-nowrap">{formatCentavos(gastosCentavos)}</span>
      </span>
    </span>
  );
}

const Asterisco = () => <span className="ml-1.5 text-[14px] font-normal text-text-muted">*</span>;

/**
 * Ganancia de Ananja por mes (hasta 12 meses con datos, sin importar el chip
 * de período de `/ganancia`), con el total de esos meses.
 */
export function TablaPorMes({ filas, total }: { filas: FilaGananciaAnanjaPeriodo[]; total: TotalMeses }) {
  const hayEstimado = filas.some((f) => f.algunCostoEstimado);
  return (
    <ContenedorTabla
      aria-labelledby="ganancia-por-mes"
      arriba={
        <h2 id="ganancia-por-mes" className="text-[17px] font-semibold text-text">
          Por mes
        </h2>
      }
      abajo={
        hayEstimado ? (
          <p className="text-[14px] text-text-muted">
            * Algunas ventas no tienen pedido asignado, el costo es estimado.
          </p>
        ) : undefined
      }
    >
      <table className={TABLA_AJUSTADA}>
        <thead>
          <tr className={FILA_ENCABEZADO}>
            <th scope="col" className={`${TH_PRIMERA} ${PRIMERA_ANGOSTA}`}>
              Mes
            </th>
            <th scope="col" className={`${TH_NUMERO} ${COMPACTA}`}>
              Ganaste
            </th>
            <th scope="col" className={`${TH_NUMERO} ${COMPACTA} ${SOLO_ANCHO}`}>
              Margen de botellas
            </th>
            <th scope="col" className={`${TH_NUMERO} ${COMPACTA} ${SOLO_ANCHO}`}>
              Gastos
            </th>
          </tr>
        </thead>
        <tbody>
          {filas.map((fila) => {
            const calculo = reglaGanancia({
              algunCostoCargado: fila.algunCostoCargado,
              unidadesSinCosto: fila.unidadesSinCosto,
              margenCentavos: fila.margenAnanjaCentavos,
              gastosCentavos: fila.gastosOperativosCentavos,
            });
            return (
              <tr key={fila.periodo}>
                <th scope="row" className={`${CELDA_PRIMERA} ${PRIMERA_ANGOSTA} h-12`}>
                  <span className={ROTULO}>
                    {labelDePeriodo(fila.periodo)}
                    {fila.algunCostoEstimado && <Asterisco />}
                  </span>
                  <Sublinea
                    margenCentavos={calculo.margenCentavos}
                    unidadesSinCosto={fila.unidadesSinCosto}
                    gastosCentavos={fila.gastosOperativosCentavos}
                  />
                </th>
                <td className={`${NUMERO} font-semibold`}>
                  <Ganaste centavos={calculo.gananciaCentavos} />
                </td>
                <td className={`${NUMERO} ${SOLO_ANCHO} text-text-muted`}>
                  <Margen centavos={calculo.margenCentavos} unidadesSinCosto={fila.unidadesSinCosto} />
                </td>
                <td className={`${NUMERO} ${SOLO_ANCHO} text-text-muted`}>{formatCentavos(fila.gastosOperativosCentavos)}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className={FILA_TOTAL}>
            <th scope="row" className={`${TH_TOTAL} ${PRIMERA_ANGOSTA} align-top`}>
              <span className={ROTULO}>
                Total de estos meses
                {total.algunCostoEstimado && <Asterisco />}
              </span>
              <Sublinea
                margenCentavos={total.margenCentavos}
                unidadesSinCosto={total.unidadesSinCosto}
                gastosCentavos={total.gastosCentavos}
              />
            </th>
            <td className={PIE}>
              <Ganaste centavos={total.gananciaCentavos} />
            </td>
            <td className={`${PIE} ${SOLO_ANCHO}`}>
              <Margen centavos={total.margenCentavos} unidadesSinCosto={total.unidadesSinCosto} />
            </td>
            <td className={`${PIE} ${SOLO_ANCHO}`}>{formatCentavos(total.gastosCentavos)}</td>
          </tr>
        </tfoot>
      </table>
    </ContenedorTabla>
  );
}
