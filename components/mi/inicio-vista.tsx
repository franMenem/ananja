import Link from "next/link";

import { HistorialPagos } from "@/components/mi/historial-pagos";
import { IconMas } from "@/components/icons";
import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";
import { MensajeError } from "@/components/ui/campo";
import { NumeroGrande } from "@/components/ui/numero-grande";
import { Pastilla } from "@/components/ui/pastilla";
import {
  CELDA_NUMERO,
  CELDA_PRIMERA,
  CELDA_TOTAL,
  ContenedorTabla,
  FILA_ENCABEZADO,
  FILA_TOTAL,
  TABLA,
  TH_NUMERO,
  TH_PRIMERA,
  TH_TOTAL,
} from "@/components/ui/tabla";
import { Tarjeta } from "@/components/ui/tarjeta";
import { formatDiaMesAbrev, formatFecha, hoyISO } from "@/lib/fechas";
import { calcularGananciaRevendedor, gananciaDelMes, type VentaGanancia } from "@/lib/dominio/ganancia-revendedor";
import { estadoDeudaHero } from "@/lib/dominio/deuda-hero";
import { armarTablaPorEntrega, type TablaPorEntrega } from "@/lib/dominio/mi-stock";
import type { MovimientoPago } from "@/lib/dominio/pagos-revendedor";
import { formatCentavos } from "@/lib/money";
import { NEGOCIO, envase } from "@/lib/negocio";
import { LinkBoton } from "@/components/ui/link-boton";
import { FeriaInicioTarjeta } from "@/components/mi/feria-inicio-tarjeta";
import type { FeriaInicio } from "@/lib/dominio/feria-mi";

/** Una entrega de la que todavía le quedan botellas de un producto. */
export type TramoStockMi = {
  entregaItemId: string;
  quedan: number;
  fecha: string;
  /** Lo que le debe a Ananja por botella, o `null` si todavía no hay precio. */
  costoCentavos: number | null;
  sugeridoCentavos: number | null;
};

export type StockProductoMi = {
  id: string;
  nombre: string | null;
  enPoder: number;
  tramos: TramoStockMi[];
};

/** Qué lecturas fallaron: cada una apaga su cifra ("—") o su bloque (aviso). */
export type ErroresMi = Partial<
  Record<
    | "productos"
    | "stock"
    | "precios"
    | "entregas"
    | "ventas"
    | "pagos"
    | "rendiciones"
    | "deuda"
    | "valorStock"
    | "margen"
    | "encargado"
    | "feria",
    boolean
  >
>;

type MiInicioVistaProps = {
  /** `null` si no se encontró la cuenta de revendedora (no se muestra la deuda). */
  nombre: string | null;
  debeCentavos: number;
  pendienteCentavos: number;
  encargadoNombre: string | null;
  /** Lo que le cobraron A ELLA por todo lo que tiene sin vender
   * (`v_valor_stock_revendedor.valor_en_poder_centavos`, 0059). */
  valorEnPoderCentavos: number;
  /** A quién le debe ese valor: el nombre de su coordinador si cobra con
   * margen propio, o `null` para "Ananja". */
  valorEnPoderDestino: string | null;
  stock: StockProductoMi[];
  /** Σ `v_stock_revendedor`; si no llega, la suma de `stock`. */
  totalBotellas?: number;
  errores?: ErroresMi;
  movimientos: MovimientoPago[];
  ventas: VentaGanancia[];
  /** Mes de "Este mes ganaste" ("yyyy-mm"); por defecto, el de hoy. */
  periodoActual?: string;
  /** Feria abierta donde participa (tarjeta destacada arriba), o `null`. */
  feria?: FeriaInicio | null;
};

function Chevron() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="h-5 w-5 shrink-0 text-text-muted"
    >
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

const SIN_DATO = "—";

// En una tarjeta angosta (celular, o las dos columnas de escritorio) las celdas
// se juntan para que entren 3 fechas y "Tengo" sin deslizar.
const JUNTA = "@max-lg:px-2 @max-lg:last:pr-3";
const JUNTA_PRIMERA = "@max-lg:pr-2";

/** Una celda: un 0 real se dibuja como raya gris. */
function Cantidad({ n }: { n: number }) {
  return n === 0 ? <span className="text-text-muted">{SIN_DATO}</span> : <>{n}</>;
}

/** Tabla tamaño × fecha de entrega (nunca el pedido). */
function TablaStock({ tabla, anioActual, abajo }: { tabla: TablaPorEntrega; anioActual: string; abajo?: React.ReactNode }) {
  const rotulo = (fecha: string) => {
    const anio = fecha.slice(0, 4);
    return anio === anioActual ? formatDiaMesAbrev(fecha) : `${formatDiaMesAbrev(fecha)} ${anio}`;
  };

  return (
    <ContenedorTabla aria-label={`Tus ${envase(2)} por tamaño y fecha de entrega`} abajo={abajo}>
      <table className={TABLA}>
        <thead>
          <tr className={FILA_ENCABEZADO}>
            <th scope="col" className={`${TH_PRIMERA} ${JUNTA_PRIMERA}`}>
              Tamaño
            </th>
            {tabla.columnas.map((c) => (
              <th key={c.fecha ?? "antes"} scope="col" className={`${TH_NUMERO} ${JUNTA}`}>
                {c.fecha === null ? (
                  "Antes"
                ) : (
                  <>
                    <span className="block">Entrega </span>
                    <span className="block whitespace-nowrap">{rotulo(c.fecha)}</span>
                  </>
                )}
              </th>
            ))}
            <th scope="col" className={`${TH_NUMERO} ${JUNTA}`}>
              Tengo
            </th>
          </tr>
        </thead>
        <tbody>
          {tabla.filas.map((f) => (
            <tr key={f.id}>
              <th scope="row" className={`${CELDA_PRIMERA} ${JUNTA_PRIMERA}`}>
                {f.nombre}
              </th>
              {f.celdas.map((n, i) => (
                <td key={tabla.columnas[i].fecha ?? "antes"} className={`${CELDA_NUMERO} ${JUNTA}`}>
                  <Cantidad n={n} />
                </td>
              ))}
              <td className={`${CELDA_NUMERO} ${JUNTA} font-bold`}>{f.tengo ?? SIN_DATO}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className={FILA_TOTAL}>
            <th scope="row" className={`${TH_TOTAL} ${JUNTA_PRIMERA}`}>
              Total
            </th>
            {tabla.totales.map((n, i) => (
              <td key={tabla.columnas[i].fecha ?? "antes"} className={`${CELDA_TOTAL} ${JUNTA}`}>
                {n}
              </td>
            ))}
            <td className={`${CELDA_TOTAL} ${JUNTA}`}>{tabla.totalTengo ?? SIN_DATO}</td>
          </tr>
        </tfoot>
      </table>
    </ContenedorTabla>
  );
}

/**
 * Contenido de `/mi` (los datos los arma `app/(mi)/mi/page.tsx`). Server
 * Component sin funciones en las props.
 *
 * El orden del DOM es el orden de lectura: saludo y total de botellas, columna
 * de lo que hay que hacer (tabla de botellas, cargar venta, deuda, cuánto paga
 * por cada una) y columna de resultados (ganancia del mes, pagos). En mobile
 * las dos columnas se apilan; cuando el contenedor llega a 48rem (escritorio
 * con el rail, ver `components/mi/mi-shell.tsx`) quedan lado a lado. Se mide el
 * contenedor y no la pantalla porque el ancho libre depende del rail.
 *
 * Si falla una lectura se muestra "—" o un aviso, nunca un cero. Y si no se
 * sabe a quién le debe, no se nombra a nadie (tampoco a Ananja).
 */
export function MiInicioVista({
  nombre,
  debeCentavos,
  pendienteCentavos,
  encargadoNombre,
  valorEnPoderCentavos,
  valorEnPoderDestino,
  stock,
  totalBotellas,
  errores = {},
  movimientos,
  ventas,
  periodoActual,
  feria = null,
}: MiInicioVistaProps) {
  const sinEncargado = errores.encargado === true;
  const destinoPago = sinEncargado ? null : (encargadoNombre ?? NEGOCIO.nombre);
  const quienConfirma = destinoPago ? `${destinoPago} lo confirme` : "te lo confirmen";
  const total = errores.stock ? null : (totalBotellas ?? stock.reduce((acc, p) => acc + p.enPoder, 0));
  const periodo = periodoActual ?? hoyISO().slice(0, 7);
  const gananciaMes = errores.ventas ? null : gananciaDelMes(calcularGananciaRevendedor(ventas).porMes, periodo);
  const tabla =
    total === 0 || errores.productos
      ? null
      : armarTablaPorEntrega(stock, { conFechas: !errores.entregas, conTengo: !errores.stock });
  const conEntregas = errores.entregas ? [] : stock.filter((p) => p.tramos.some((t) => t.quedan > 0));
  const deuda = estadoDeudaHero(debeCentavos, pendienteCentavos);
  const estadoConocido = !errores.deuda && !errores.pagos;
  const sinHistorial = errores.pagos || errores.rendiciones;

  // "Cuando lo vendas le vas a deber…": sin nombre si no se sabe a quién.
  const sinDestino = sinEncargado || errores.margen;
  const lineaValor =
    total !== 0 && (errores.valorStock || valorEnPoderCentavos > 0) ? (
      <div className="flex flex-col gap-1">
        {(sinDestino || errores.valorStock) && (
          <MensajeError>
            {errores.valorStock
              ? "No se pudo cargar cuánto vas a deber."
              : "No se pudo saber a quién se lo vas a deber."}
          </MensajeError>
        )}
        <p className="text-[14px] text-text-muted">
          Cuando lo vendas {sinDestino ? "vas a deber" : `le vas a deber a ${valorEnPoderDestino ?? NEGOCIO.nombre}`}{" "}
          <span className="font-semibold whitespace-nowrap tabular-nums text-text">
            {errores.valorStock ? SIN_DATO : formatCentavos(valorEnPoderCentavos)}
          </span>
        </p>
      </div>
    ) : null;
  const notaTabla = tabla && tabla.columnas.length > 0 && (
    <p className="text-[14px] text-text-muted">Cuándo te las entregaron. Primero salen las más viejas.</p>
  );
  const hayTabla = tabla !== null && tabla.filas.length > 0;

  return (
    <div className="@container w-full">
      <div className="mx-auto flex w-full max-w-[720px] flex-col gap-5 pb-8 @3xl:grid @3xl:max-w-[1100px] @3xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] @3xl:items-start @3xl:gap-x-8">
        <div className="flex flex-col gap-1 @3xl:col-span-2">
          <h1 className="font-display text-[28px] leading-[1.1] font-bold break-words text-text">
            Hola{nombre ? `, ${nombre}` : ""}
          </h1>
          <p className="text-[16px] text-text-muted">
            {total === null
              ? `Tenés ${SIN_DATO} ${envase(2)}`
              : total === 0
                ? `No tenés ${envase(2)} ahora`
                : `Tenés ${total} ${envase(total)}`}
          </p>
        </div>

        {errores.feria ? (
          <div className="@3xl:col-span-2">
            <MensajeError>No se pudo cargar la feria.</MensajeError>
          </div>
        ) : (
          feria && (
            <div className="@3xl:col-span-2">
              <FeriaInicioTarjeta feria={feria} />
            </div>
          )
        )}

        <div className="flex min-w-0 flex-col gap-5">
          {(errores.stock || errores.productos || errores.entregas || hayTabla || lineaValor) && (
            <div className="flex min-w-0 flex-col gap-3">
              {errores.stock && <MensajeError>{`No se pudieron cargar tus ${envase(2)}.`}</MensajeError>}
              {errores.productos && <MensajeError>No se pudieron cargar los tamaños.</MensajeError>}
              {errores.entregas && total !== 0 && (
                <MensajeError>No se pudo cargar cuándo te las entregaron.</MensajeError>
              )}
              {hayTabla ? (
                <TablaStock
                  tabla={tabla}
                  anioActual={periodo.slice(0, 4)}
                  abajo={
                    (notaTabla || lineaValor) && (
                      <div className="flex flex-col gap-2">
                        {notaTabla}
                        {lineaValor}
                      </div>
                    )
                  }
                />
              ) : (
                lineaValor
              )}
            </div>
          )}
          {!errores.productos && stock.length === 0 && (
            <p className="text-[16px] text-text-muted">Todavía no hay productos cargados.</p>
          )}

          <LinkBoton prefetch={false} href="/mi/ventas/nueva" className={`${BOTON_PRIMARIO} flex w-full gap-2 px-4`}>
            <IconMas className="h-5 w-5" />
            Cargar una venta
          </LinkBoton>

          {nombre !== null && (
            <Tarjeta como="section" className="flex flex-col gap-4">
              {errores.deuda && <MensajeError>No se pudo cargar tu deuda.</MensajeError>}
              {sinEncargado && <MensajeError>No se pudo cargar tu encargado.</MensajeError>}
              <NumeroGrande
                etiqueta={sinEncargado ? "Le debés" : `Le debés a ${NEGOCIO.nombre}`}
                tono={estadoConocido && (deuda.tipo === "debe" || deuda.tipo === "parcial") ? "debe" : undefined}
              >
                {errores.deuda ? SIN_DATO : formatCentavos(debeCentavos)}
              </NumeroGrande>
              {errores.pagos && !errores.deuda && <MensajeError>Por confirmar: no se pudo leer.</MensajeError>}
              {estadoConocido && (
                <>
                  {deuda.tipo === "al-dia" && pendienteCentavos <= 0 && (
                    <Pastilla variante="ok" className="w-fit">
                      Al día
                    </Pastilla>
                  )}
                  {deuda.tipo === "todo-pagado" && (
                    <Pastilla variante="confirmar" className="w-fit max-w-full whitespace-normal! leading-snug!">
                      Ya pagaste todo, falta que {quienConfirma}
                    </Pastilla>
                  )}
                  {(deuda.tipo === "parcial" || (deuda.tipo === "al-dia" && pendienteCentavos > 0)) && (
                    <Pastilla variante="confirmar" className="w-fit max-w-full whitespace-normal! leading-snug!">
                      {formatCentavos(pendienteCentavos)} esperando que {quienConfirma}
                    </Pastilla>
                  )}
                  {deuda.tipo === "parcial" && (
                    <p className="text-[14px] text-text-muted">Te queda pagar {formatCentavos(deuda.quedaCentavos)}</p>
                  )}
                </>
              )}
              <LinkBoton prefetch={false} href="/mi/pagar" className={`${BOTON_SECUNDARIO} flex w-full px-4`}>
                {destinoPago ? `Pagarle a ${destinoPago}` : "Pagar"}
              </LinkBoton>
              {!sinEncargado && (
                <p className="text-[14px] text-text-muted">
                  {encargadoNombre
                    ? `Tu encargado es ${encargadoNombre}: le pagás a ${encargadoNombre} y ${encargadoNombre} lo pasa a la cuenta de ${NEGOCIO.nombre}.`
                    : `No tenés encargado: pagás directo a la cuenta de ${NEGOCIO.nombre}.`}
                </p>
              )}
            </Tarjeta>
          )}

          {conEntregas.length > 0 && (
            <details className="group rounded-2xl border border-border bg-surface px-4 py-1 lg:px-5">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 text-[16px] font-semibold text-text [&::-webkit-details-marker]:hidden">
                Cuánto pagás por cada una
                <span aria-hidden="true" className="text-text-muted transition-transform group-open:rotate-90">
                  ›
                </span>
              </summary>
              <div className="flex flex-col gap-3 pt-1 pb-3">
                {conEntregas.map((p) => (
                  <div key={p.id} className="flex flex-col gap-1">
                    <span className="text-[16px] font-semibold text-text">{p.nombre}</span>
                    {p.tramos
                      .filter((t) => t.quedan > 0)
                      .map((t) => (
                        <span key={t.entregaItemId} className="text-[14px] text-text-muted">
                          {t.quedan} de la entrega del {formatFecha(t.fecha)} ·{" "}
                          {t.costoCentavos !== null
                            ? `le debés ${formatCentavos(t.costoCentavos)} c/u`
                            : errores.precios
                              ? `le debés ${SIN_DATO} c/u`
                              : `${sinEncargado ? "" : `${NEGOCIO.nombre} `}todavía no te asignó precio`}
                          {t.sugeridoCentavos !== null && ` · sugerido ${formatCentavos(t.sugeridoCentavos)}`}
                        </span>
                      ))}
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-5">
          <Link
            prefetch={false}
            href="/mi/ganancia"
            className="flex min-h-14 items-center gap-3 rounded-2xl border border-border bg-surface p-4 transition-colors hover:bg-background lg:p-5"
          >
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="text-[15px] text-text-muted">Este mes ganaste</span>
              <span
                className={`font-display text-[28px] leading-none break-words tabular-nums ${
                  gananciaMes !== null && gananciaMes > 0 ? "text-secondary" : "text-text"
                }`}
              >
                {gananciaMes === null ? SIN_DATO : formatCentavos(gananciaMes)}
              </span>
            </div>
            <Chevron />
          </Link>

          <Tarjeta como="section" className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-[20px] leading-tight font-bold text-text">Tus pagos</h2>
              {!sinHistorial && movimientos.length > 3 && (
                <Link
                  prefetch={false}
                  href="/mi/ganancia"
                  className="inline-flex min-h-11 items-center text-[15px] font-semibold text-primary"
                >
                  Ver todos
                </Link>
              )}
            </div>
            {sinHistorial ? (
              <MensajeError>No se pudieron cargar tus pagos.</MensajeError>
            ) : (
              <HistorialPagos
                // Sin encargado leído no se nombra a quién fue la plata.
                movimientos={sinEncargado ? movimientos.map((m) => ({ ...m, destinoTexto: null })) : movimientos}
                limite={3}
                vacio="Todavía no registraste pagos."
              />
            )}
          </Tarjeta>
        </div>
      </div>
    </div>
  );
}
