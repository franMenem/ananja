import { claseGanaste } from "@/components/plata/resultado-mes";
import {
  CELDA_NUMERO,
  CELDA_PRIMERA,
  FILA_ENCABEZADO,
  TABLA,
  TH_NUMERO,
  TH_PRIMERA,
} from "@/components/ui/tabla";
import { Tarjeta } from "@/components/ui/tarjeta";
import { unirVendedores } from "@/lib/dominio/gastos-ganancia-tabla";
import { formatMargen, notaUnidadesSinCosto, type ResumenMargenVendedor } from "@/lib/dominio/margen";
import { labelDePeriodo } from "@/lib/fechas";

/** Menos relleno y letra más chica en angosto, para que el nombre y "Este mes"
 * se vean sin deslizar. */
const COMPACTA = "@max-3xl:px-1.5 @max-3xl:text-[14px]";
const PRIMERA_ANGOSTA = "@max-3xl:pl-3 @max-3xl:pr-1.5 @max-3xl:text-[14px]";
const NUMERO = `${CELDA_NUMERO} ${COMPACTA}`;

/** La ganancia de un vendedor en un período: "*" si el costo es estimado y la
 * nota de botellas sin costo de ESE período. "—" si no tiene nada en él. */
function Celda({ resumen }: { resumen: ResumenMargenVendedor | null }) {
  if (!resumen) return <td className={`${NUMERO} text-text-muted`}>—</td>;
  const nota = notaUnidadesSinCosto(resumen.unidadesSinCosto);
  return (
    <td className={NUMERO}>
      <span
        className={`font-semibold whitespace-nowrap ${resumen.algunCostoCargado ? claseGanaste(resumen.margenVendedorCentavos) : "text-text-muted"}`}
      >
        {formatMargen(resumen.margenVendedorCentavos, resumen.algunCostoCargado)}
      </span>
      {resumen.algunCostoEstimado && <span className="ml-1.5 text-[14px] text-text-muted">*</span>}
      {nota && <span className="ml-auto block max-w-[9rem] text-[14px] text-text-muted @max-3xl:max-w-[7.5rem] @max-3xl:text-[13px]">{nota}</span>}
    </td>
  );
}

/**
 * `<details>` plegado "Ganancia de cada vendedor" de `/ganancia`: una tabla con
 * este mes y este año (los dos, sin importar el chip de período de arriba).
 * Sin Total: mezcla roles.
 */
export function GananciaVendedores({
  mesActual,
  anioActual,
  vendedoresEsteMes,
  vendedoresEsteAnio,
  nombreDe,
  unidadesSinPrecioMes,
  unidadesSinPrecioAnio,
}: {
  /** "YYYY-MM" del mes actual. */
  mesActual: string;
  /** "YYYY" del año actual. */
  anioActual: string;
  vendedoresEsteMes: ResumenMargenVendedor[];
  vendedoresEsteAnio: ResumenMargenVendedor[];
  nombreDe: (vendedorId: string) => string;
  /** Botellas de revendedoras vendidas sin precio de venta en cada período
   * (`unidadesSinPrecioRevendedorDePeriodo`) — no entran en la tabla. */
  unidadesSinPrecioMes: number;
  unidadesSinPrecioAnio: number;
}) {
  const filas = unirVendedores(vendedoresEsteMes, vendedoresEsteAnio);
  const periodos = [
    {
      columna: "Este mes",
      detalle: labelDePeriodo(mesActual),
      vacio: vendedoresEsteMes.length === 0,
      sinPrecio: unidadesSinPrecioMes,
    },
    {
      columna: "Este año",
      detalle: anioActual,
      vacio: vendedoresEsteAnio.length === 0,
      sinPrecio: unidadesSinPrecioAnio,
    },
  ];

  return (
    <Tarjeta className="min-w-0">
      <details className="group">
        <summary className="flex min-h-11 cursor-pointer items-center text-[17px] font-semibold text-text">
          Ganancia de cada vendedor
        </summary>
        <div className="flex flex-col gap-3 pt-2">
          {filas.length > 0 && (
            <div className="@container">
             <div className="isolate -mx-4 overflow-x-auto lg:-mx-5">
              <table className={TABLA}>
                <thead>
                  <tr className={FILA_ENCABEZADO}>
                    <th scope="col" className={`${TH_PRIMERA} ${PRIMERA_ANGOSTA}`}>
                      Vendedor
                    </th>
                    {periodos.map((p) => (
                      <th key={p.columna} scope="col" className={`${TH_NUMERO} ${COMPACTA}`}>
                        {p.columna}
                        <span className="block">{p.detalle}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filas.map((fila) => (
                    <tr key={fila.vendedorId}>
                      <th scope="row" className={`${CELDA_PRIMERA} ${PRIMERA_ANGOSTA} h-11`}>
                        <span className="block w-[7rem] whitespace-normal [overflow-wrap:anywhere] @max-3xl:w-[6rem]">
                          {nombreDe(fila.vendedorId)}
                        </span>
                      </th>
                      <Celda resumen={fila.mes} />
                      <Celda resumen={fila.anio} />
                    </tr>
                  ))}
                </tbody>
              </table>
             </div>
            </div>
          )}
          {periodos.map(
            (p) =>
              p.vacio && (
                <p key={p.columna} className="text-[16px] text-text-muted">
                  {p.columna} ({p.detalle}): Todavía no hay ventas con precio cargado este período.
                </p>
              ),
          )}
          {periodos.map(
            (p) =>
              p.sinPrecio > 0 && (
                <p key={p.columna} className="text-[14px] text-text">
                  {p.columna} ({p.detalle}): {p.sinPrecio} {p.sinPrecio === 1 ? "botella" : "botellas"} de
                  revendedoras sin precio de venta, no contada{p.sinPrecio === 1 ? "" : "s"}
                </p>
              ),
          )}
        </div>
      </details>
    </Tarjeta>
  );
}
