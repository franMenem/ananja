import Link from "next/link";

import { GraficoLineas, type SerieLinea } from "@/components/graficos/grafico-lineas";
import { HistorialPagos } from "@/components/mi/historial-pagos";
import { BOTON_SECUNDARIO } from "@/components/ui/boton";
import { MensajeError } from "@/components/ui/campo";
import { EncabezadoPantalla } from "@/components/ui/encabezado-pantalla";
import { NumeroGrande } from "@/components/ui/numero-grande";
import { Pastilla } from "@/components/ui/pastilla";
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
import { Tarjeta } from "@/components/ui/tarjeta";
import {
  calcularGananciaRevendedor,
  seriesGananciaPorAnio,
  type ResumenGanancia,
  type VentaGanancia,
} from "@/lib/dominio/ganancia-revendedor";
import { estadoLoQueDebes } from "@/lib/dominio/mi-tablas";
import type { MovimientoPago } from "@/lib/dominio/pagos-revendedor";
import { hoyISO, labelDeMes } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";
import { NEGOCIO, envase } from "@/lib/negocio";
import { PALETA_GRAFICOS } from "@/lib/paleta-graficos";
import { LinkBoton } from "@/components/ui/link-boton";

type MiGananciaVistaProps = {
  /** `null` = no se pudieron leer las ventas. */
  ventas: VentaGanancia[] | null;
  /** `null` = no se pudo leer la deuda. */
  debeCentavos: number | null;
  /** `null` = no se pudieron leer los pagos. */
  pendienteCentavos: number | null;
  /** `null` = no se pudieron leer los pagos o las rendiciones. */
  movimientos: MovimientoPago[] | null;
};

const SIN_DATO = "—";

// En una tarjeta angosta (celular) quedan Mes y Ganaste, sin deslizar: lo que
// vendió y lo de Ananja pasan debajo del mes.
const SOLO_ANCHO = "hidden @md:table-cell";
const COMPACTA = "@max-xl:px-1.5 @max-xl:text-[14px] @max-xl:last:pr-3 @max-md:px-2";
const COMPACTA_PRIMERA = "@max-xl:pr-1 @max-xl:pl-3 @max-xl:text-[14px] @max-md:max-w-none";
const NUMERO = `${CELDA_NUMERO} ${COMPACTA} whitespace-nowrap`;
const PIE = `${CELDA_TOTAL} ${COMPACTA} whitespace-nowrap`;

/** Lo que en ancho son dos columnas, en angosto va debajo del mes. */
function Sublinea({ vendidoCentavos, ananjaCentavos }: { vendidoCentavos: number; ananjaCentavos: number }) {
  return (
    <span className="block text-[13px] font-normal text-text-muted tabular-nums @md:hidden">
      <span className="block">
        Vendiste <span className="whitespace-nowrap">{formatCentavos(vendidoCentavos)}</span>
      </span>
      <span className="block">
        {NEGOCIO.nombre} <span className="whitespace-nowrap">{formatCentavos(ananjaCentavos)}</span>
      </span>
    </span>
  );
}

/** "Por mes": lo que vendió, lo de Ananja y lo que le quedó, con su total. */
function TablaPorMes({ resumen }: { resumen: ResumenGanancia }) {
  const sinPrecio = resumen.unidadesSinPrecio;
  return (
    <ContenedorTabla
      aria-label="Ganancia por mes"
      arriba={<h2 className="font-display text-[20px] leading-tight font-bold text-text">Por mes</h2>}
      abajo={
        sinPrecio > 0 && (
          <p className="text-[14px] text-text-muted">
            El total no cuenta {sinPrecio} {envase(sinPrecio)} sin precio de venta.
          </p>
        )
      }
    >
      <table className={TABLA_AJUSTADA}>
        <thead>
          <tr className={FILA_ENCABEZADO}>
            <th scope="col" className={`${TH_PRIMERA} ${COMPACTA_PRIMERA}`}>
              Mes
            </th>
            <th scope="col" className={`${TH_NUMERO} ${SOLO_ANCHO}`}>
              Vendiste
            </th>
            <th scope="col" className={`${TH_NUMERO} ${SOLO_ANCHO}`}>
              {NEGOCIO.nombre}
            </th>
            <th scope="col" className={`${TH_NUMERO} ${COMPACTA}`}>
              Ganaste
            </th>
          </tr>
        </thead>
        <tbody>
          {resumen.porMes.map((fila) => (
            <tr key={fila.periodo}>
              <th scope="row" className={`${CELDA_PRIMERA} ${COMPACTA_PRIMERA}`}>
                {labelDeMes(fila.periodo)}
                <Sublinea vendidoCentavos={fila.vendidoCentavos} ananjaCentavos={fila.ananjaCentavos} />
              </th>
              <td className={`${NUMERO} ${SOLO_ANCHO}`}>{formatCentavos(fila.vendidoCentavos)}</td>
              <td className={`${NUMERO} ${SOLO_ANCHO}`}>{formatCentavos(fila.ananjaCentavos)}</td>
              <td className={`${NUMERO} font-bold`}>{formatCentavos(fila.gananciaCentavos)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className={FILA_TOTAL}>
            <th scope="row" className={`${TH_TOTAL} ${COMPACTA_PRIMERA}`}>
              Total
              <Sublinea vendidoCentavos={resumen.vendidoCentavos} ananjaCentavos={resumen.ananjaCentavos} />
            </th>
            <td className={`${PIE} ${SOLO_ANCHO}`}>{formatCentavos(resumen.vendidoCentavos)}</td>
            <td className={`${PIE} ${SOLO_ANCHO}`}>{formatCentavos(resumen.ananjaCentavos)}</td>
            <td className={PIE}>{formatCentavos(resumen.gananciaCentavos)}</td>
          </tr>
        </tfoot>
      </table>
    </ContenedorTabla>
  );
}

/**
 * Contenido de `/mi/ganancia` (los datos los arma
 * `app/(mi)/mi/ganancia/page.tsx`). Columna 1: lo que ganó (cifra total,
 * gráfico y lista por mes). Columna 2: lo que debe y todos sus pagos. En
 * mobile se apilan en ese orden; con el contenedor a partir de 48rem
 * (escritorio) quedan lado a lado. La cifra de cada mes es la misma que
 * muestra "Este mes ganaste" en `/mi`.
 */
export function MiGananciaVista({ ventas, debeCentavos, pendienteCentavos, movimientos }: MiGananciaVistaProps) {
  const resumen = ventas === null ? null : calcularGananciaRevendedor(ventas);
  const loQueDebes = estadoLoQueDebes(debeCentavos, pendienteCentavos);

  const [anioTexto, mesTexto] = hoyISO().split("-");
  const anioActual = Number(anioTexto);
  const mesActual = Number(mesTexto) - 1;
  const series: SerieLinea[] = seriesGananciaPorAnio(resumen?.porMes ?? [])
    .filter((s) => s.anio >= anioActual - 1)
    .map((s, i) => ({
      etiqueta: String(s.anio),
      valores: s.valores,
      color: PALETA_GRAFICOS[i % PALETA_GRAFICOS.length],
    }));

  return (
    <div className="@container w-full">
      <div className="mx-auto flex w-full max-w-[720px] flex-col gap-5 pb-8 @3xl:grid @3xl:max-w-[1100px] @3xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] @3xl:items-start @3xl:gap-x-8">
        <EncabezadoPantalla titulo="Ganancia" pregunta="¿Cuánto ganaste?" className="@3xl:col-span-2" />

        <div className="flex flex-col gap-5">
          <Tarjeta como="section" className="flex flex-col gap-3">
            {resumen === null && <MensajeError>No se pudieron cargar tus ventas.</MensajeError>}
            <NumeroGrande etiqueta="Ganaste en total" tono={resumen && resumen.gananciaCentavos > 0 ? "ok" : undefined}>
              {resumen ? formatCentavos(resumen.gananciaCentavos) : SIN_DATO}
            </NumeroGrande>
            {resumen &&
              (ventas?.length === 0 ? (
                <p className="text-[16px] text-text-muted">Todavía no hay ventas.</p>
              ) : (
                <p className="text-[14px] text-text-muted">
                  Vendiste {formatCentavos(resumen.vendidoCentavos)} y {NEGOCIO.nombre} se quedó con{" "}
                  {formatCentavos(resumen.ananjaCentavos)}.
                </p>
              ))}
            {resumen && resumen.unidadesSinPrecio > 0 && (
              <div className="flex flex-col items-start gap-2">
                <Pastilla variante="aviso" className="max-w-full whitespace-normal! leading-snug!">
                  {resumen.unidadesSinPrecio} {envase(resumen.unidadesSinPrecio)} sin precio de venta
                </Pastilla>
                <p className="text-[14px] text-text-muted">
                  No cuentan en la ganancia hasta que cargues a cuánto las vendiste.{" "}
                  <Link prefetch={false} href="/mi/ventas" className="inline-flex min-h-11 items-center font-semibold text-primary">
                    Ver ventas
                  </Link>
                </p>
              </div>
            )}
          </Tarjeta>

          {series.length > 0 && (
            <Tarjeta como="section" className="flex flex-col gap-2">
              <h2 className="font-display text-[20px] leading-tight font-bold text-text">Mes a mes</h2>
              <GraficoLineas
                series={series}
                alto={180}
                compacto
                anioActual={anioActual}
                mesActual={mesActual}
                leyenda="Ganancia por mes."
              />
            </Tarjeta>
          )}

          {resumen === null ? (
            <Tarjeta como="section" className="flex flex-col gap-2">
              <h2 className="font-display text-[20px] leading-tight font-bold text-text">Por mes</h2>
              <MensajeError>Sin las ventas no se puede armar el detalle por mes.</MensajeError>
            </Tarjeta>
          ) : (
            resumen.porMes.length > 0 && <TablaPorMes resumen={resumen} />
          )}
        </div>

        <div className="flex flex-col gap-5">
          <Tarjeta como="section" className="flex flex-col gap-3">
            <h2 className="font-display text-[20px] leading-tight font-bold text-text">Lo que debés</h2>
            {debeCentavos === null && <MensajeError>No se pudo cargar tu deuda.</MensajeError>}
            <div className="flex flex-col items-start gap-2">
              <span
                className={`font-display text-[28px] leading-none break-words tabular-nums ${
                  debeCentavos !== null && debeCentavos > 0 ? "text-accent" : "text-text"
                }`}
              >
                {debeCentavos === null ? SIN_DATO : formatCentavos(debeCentavos)}
              </span>
              {loQueDebes.alDia && <Pastilla variante="ok">Al día</Pastilla>}
              {loQueDebes.porConfirmarCentavos !== null && (
                <Pastilla variante="confirmar" className="max-w-full whitespace-normal! leading-snug!">
                  {formatCentavos(loQueDebes.porConfirmarCentavos)} por confirmar
                </Pastilla>
              )}
            </div>
            <LinkBoton prefetch={false} href="/mi/pagar" className={`${BOTON_SECUNDARIO} flex w-full px-4`}>
              Pagar
            </LinkBoton>
          </Tarjeta>

          <Tarjeta como="section" className="flex flex-col gap-1">
            <h2 className="font-display text-[20px] leading-tight font-bold text-text">Tus pagos</h2>
            {movimientos === null ? (
              <MensajeError>No se pudieron cargar tus pagos.</MensajeError>
            ) : (
              <HistorialPagos movimientos={movimientos} vacio="Todavía no registraste pagos." />
            )}
          </Tarjeta>
        </div>
      </div>
    </div>
  );
}
