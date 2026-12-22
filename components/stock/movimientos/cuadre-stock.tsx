import { LinkFiltro } from "@/components/stock/movimientos/link-filtro";
import { Tarjeta } from "@/components/ui/tarjeta";
import {
  etiquetaTipo,
  hrefMovimientos,
  rotulosCuadre,
  type Cuadre,
  type FiltroMovimientos,
  type NumerosCuadre,
  type RangoPeriodo,
  type TipoMovimientoStock,
} from "@/lib/dominio/cuadre-stock";
import { formatPresentacion } from "@/lib/negocio";

export interface PresentacionCuadre {
  productoId: string;
  nombre: string | null;
  presentacionMl: number | null;
}

export function nombreDePresentacion(p: Pick<PresentacionCuadre, "nombre" | "presentacionMl">): string {
  return p.nombre || formatPresentacion(p.presentacionMl);
}

// Celdas de TEXTO llevan el padding en el `td`; las que tienen un link/div
// adentro lo llevan en ese hijo (`INTERIOR`), y el `td` va en `p-0`. Nunca
// `px-*` y `p-0` juntos en el mismo className (bug de 262e550: ganaba el px
// del td y el botón sumaba el suyo, corriendo los números respecto del total).
const CELDA_CON_BOTON = "border-b border-line p-0 text-right align-middle";
const CELDA_PIE = "p-0 text-right align-middle";
const INTERIOR = "flex min-h-11 w-full items-center justify-end pl-3 pr-3";
const INTERIOR_ULTIMA = "flex min-h-11 w-full items-center justify-end pl-3 pr-4 lg:pr-5";
const INTERIOR_LINK = "transition-colors hover:bg-background";
const SELECCIONADA = "bg-primary-2 shadow-[inset_0_0_0_2px_var(--color-primary)] hover:bg-primary-2";
const TH = "border-b border-line py-2 pl-3 pr-3 text-right align-bottom font-normal whitespace-normal";

// Angosto (tarjeta de menos de 48rem): la tabla dada vuelta, una columna por
// tamaño. Mismo criterio de `p-0` + padding en el hijo; `th` y `td` de una
// columna usan el mismo padding lateral para quedar alineados.
const INTERIOR_ANGOSTO = "flex min-h-11 w-full items-center justify-end px-1 text-[15px] @max-[18rem]:text-[14px]";
const INTERIOR_ANGOSTO_ULTIMA = "flex min-h-11 w-full items-center justify-end pl-1 pr-4 text-[15px] @max-[18rem]:text-[14px] lg:pr-5";
const TH_ANGOSTO = "border-b border-line px-1 py-2 text-right align-bottom text-[13px] font-normal @md:text-[15px]";
const TH_ANGOSTO_ULTIMA = "border-b border-line py-2 pl-1 pr-4 text-right align-bottom text-[13px] font-normal @md:text-[15px] lg:pr-5";
const CONCEPTO =
  "sticky left-0 z-10 border-b border-line pl-4 pr-1 py-1 text-left align-middle text-[13px] leading-tight @max-[18rem]:pr-0.5 @max-[18rem]:text-[12px] @md:text-[15px] lg:pl-5";

type ClaveNumero = "entraron" | "entregas" | "ventas" | "devoluciones" | "otras";

const COLUMNAS: { clave: ClaveNumero; titulo: string; tipo: TipoMovimientoStock; signo: 1 | -1 }[] = [
  { clave: "entraron", titulo: "Entraron", tipo: "entrada", signo: 1 },
  { clave: "entregas", titulo: "Entregas a revendedoras", tipo: "entrega", signo: -1 },
  { clave: "ventas", titulo: "Ventas directas (neto)", tipo: "venta", signo: -1 },
  { clave: "devoluciones", titulo: "Devoluciones", tipo: "devolucion", signo: 1 },
  { clave: "otras", titulo: "Otras salidas", tipo: "salida", signo: -1 },
];

/** "+300", "−279", "0". */
function conSigno(valor: number, signo: 1 | -1): string {
  const v = valor * signo;
  if (v === 0) return "0";
  return `${v > 0 ? "+" : "−"}${Math.abs(v)}`;
}

function Numero({
  valor,
  signo,
  href,
  elegida,
  aria,
  interior = INTERIOR,
}: {
  valor: number;
  signo: 1 | -1;
  href: string;
  elegida: boolean;
  aria: string;
  interior?: string;
}) {
  const color = signo === 1 && valor !== 0 ? "text-secondary" : "text-text";
  if (valor === 0) {
    return <div className={`${interior} text-text-muted tabular-nums`}>0</div>;
  }
  return (
    <LinkFiltro
      href={href}
      aria-label={aria}
      aria-current={elegida ? "true" : undefined}
      className={`${interior} ${INTERIOR_LINK} ${elegida ? SELECCIONADA : ""}`}
    >
      <span className={`font-semibold tabular-nums ${color}`}>{conSigno(valor, signo)}</span>
    </LinkFiltro>
  );
}

/** Número tocable de un concepto: mismo link, `aria-label` y resaltado en las dos versiones. */
function NumeroDeConcepto({
  columna,
  n,
  filtro,
  productoId,
  nombre,
  interior,
}: {
  columna: (typeof COLUMNAS)[number];
  n: NumerosCuadre;
  filtro: FiltroMovimientos;
  /** "" = columna o fila Total. */
  productoId: string;
  nombre: string;
  interior?: string;
}) {
  return (
    <Numero
      valor={n[columna.clave]}
      signo={columna.signo}
      href={hrefMovimientos({ productoId, tipo: columna.tipo }, filtro)}
      elegida={filtro.productoId === productoId && filtro.tipo === columna.tipo}
      aria={`${nombre}, ${etiquetaTipo(columna.tipo)}: ${conSigno(n[columna.clave], columna.signo)}. Ver los movimientos`}
      interior={interior}
    />
  );
}

function Fila({
  n,
  filtro,
  productoId,
  nombre,
}: {
  n: NumerosCuadre;
  filtro: FiltroMovimientos;
  productoId: string;
  nombre: string;
}) {
  return (
    <>
      <td className={CELDA_CON_BOTON}>
        <div className={`${INTERIOR} text-text-muted tabular-nums`}>{n.habia === null ? "—" : n.habia}</div>
      </td>
      {COLUMNAS.map((c) => (
        <td key={c.clave} className={CELDA_CON_BOTON}>
          <NumeroDeConcepto columna={c} n={n} filtro={filtro} productoId={productoId} nombre={nombre} />
        </td>
      ))}
    </>
  );
}

/**
 * El cuadre para la tarjeta angosta: la misma información dada vuelta (una
 * fila por concepto, una columna por tamaño y Total), así se lee como una
 * cuenta y entra sin deslizar.
 */
function CuadreAngosto({
  cuadre,
  presentaciones,
  nombres,
  rango,
  filtro,
}: {
  cuadre: Cuadre;
  presentaciones: PresentacionCuadre[];
  nombres: ReadonlyMap<string, string>;
  rango: RangoPeriodo;
  filtro: FiltroMovimientos;
}) {
  const rotulos = rotulosCuadre(rango);
  const cortos = new Map(
    presentaciones.map((p) => [
      p.productoId,
      p.presentacionMl === null ? nombreDePresentacion(p) : formatPresentacion(p.presentacionMl),
    ]),
  );
  const columnas = [
    ...cuadre.filas.map((n) => ({
      productoId: n.productoId,
      n: n as NumerosCuadre,
      nombre: nombres.get(n.productoId) ?? "Producto",
      titulo: cortos.get(n.productoId) ?? "Producto",
      // La presentación corta no se parte ("500 ml"); un nombre sí puede.
      corto: presentaciones.some((p) => p.productoId === n.productoId && p.presentacionMl !== null),
      interior: INTERIOR_ANGOSTO,
    })),
    { productoId: "", n: cuadre.total, nombre: "Total", titulo: "Total", corto: true, interior: INTERIOR_ANGOSTO_ULTIMA },
  ];
  return (
    <table className="w-full border-separate border-spacing-0 text-[16px] @3xl:hidden">
      <thead>
        <tr className="text-[14px] text-text-muted">
          <th scope="col" className={`${CONCEPTO} bg-surface`}>
            <span className="sr-only">Concepto</span>
          </th>
          {columnas.map((col) => (
            <th key={col.productoId} scope="col" className={`${col.productoId ? TH_ANGOSTO : TH_ANGOSTO_ULTIMA} ${col.corto ? "whitespace-nowrap" : ""}`}>
              {col.titulo}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        <tr>
          <th scope="row" className={`${CONCEPTO} bg-surface font-normal text-text`}>
            {rotulos.habia}
          </th>
          {columnas.map((col) => (
            <td key={col.productoId} className={CELDA_CON_BOTON}>
              <div className={`${col.interior} text-text-muted tabular-nums`}>{col.n.habia === null ? "—" : col.n.habia}</div>
            </td>
          ))}
        </tr>
        {COLUMNAS.map((c) => (
          <tr key={c.clave}>
            <th scope="row" className={`${CONCEPTO} bg-surface font-normal text-text`}>
              {c.titulo}
            </th>
            {columnas.map((col) => (
              <td key={col.productoId} className={CELDA_CON_BOTON}>
                <NumeroDeConcepto
                  columna={c}
                  n={col.n}
                  filtro={filtro}
                  productoId={col.productoId}
                  nombre={col.nombre}
                  interior={col.interior}
                />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="bg-background">
          <th scope="row" className={`${CONCEPTO} bg-background font-bold text-text`}>
            {rotulos.hay}
          </th>
          {columnas.map((col) => (
            <td key={col.productoId} className={CELDA_PIE}>
              <div className={`${col.interior} font-bold tabular-nums text-text`}>{col.n.hay}</div>
            </td>
          ))}
        </tr>
      </tfoot>
    </table>
  );
}

/**
 * Tarjeta "Cuadre": una fila por tamaño + Total. Había + Entraron − Entregas
 * − Ventas (neto) + Devoluciones − Otras salidas = Hay. Tocar un número del
 * medio filtra la lista de abajo (por tamaño y tipo; en Total, solo por tipo).
 * Con la tarjeta angosta se muestra dada vuelta (`CuadreAngosto`): la otra
 * queda en `display: none`, así un lector de pantalla lee una sola.
 */
export function CuadreStock({
  cuadre,
  presentaciones,
  rango,
  filtro,
}: {
  cuadre: Cuadre;
  presentaciones: PresentacionCuadre[];
  rango: RangoPeriodo;
  filtro: FiltroMovimientos;
}) {
  if (presentaciones.length === 0) {
    return (
      <Tarjeta>
        <p className="text-[16px] text-text-muted">Todavía no hay presentaciones cargadas.</p>
      </Tarjeta>
    );
  }
  const rotulos = rotulosCuadre(rango);
  const nombres = new Map(presentaciones.map((p) => [p.productoId, nombreDePresentacion(p)]));
  return (
    <Tarjeta como="section" aria-label="Cuadre de botellas" className="flex flex-col gap-3">
      <h2 className="text-[20px] leading-tight font-semibold text-text">Cuadre</h2>
      {/* `@container` evita que el `min-w` de la tabla ensanche la página: el scroll queda dentro de la tarjeta. */}
      <div className="@container">
        <div className="isolate -mx-4 overflow-x-auto lg:-mx-5">
          <table className="hidden w-full min-w-[760px] border-separate border-spacing-0 text-[16px] @3xl:table">
            <thead>
              <tr className="text-[14px] text-text-muted">
                <th
                  scope="col"
                  className="sticky left-0 z-10 border-b border-line bg-surface px-4 py-2 text-left align-bottom font-normal lg:px-5"
                >
                  Tamaño
                </th>
                <th scope="col" className={TH}>
                  {rotulos.habia}
                </th>
                {COLUMNAS.map((c) => (
                  <th key={c.clave} scope="col" className={TH}>
                    {c.titulo}
                  </th>
                ))}
                <th scope="col" className="border-b border-line py-2 pl-3 pr-4 text-right align-bottom font-normal whitespace-normal lg:pr-5">
                  {rotulos.hay}
                </th>
              </tr>
            </thead>
            <tbody>
              {cuadre.filas.map((f) => {
                const nombre = nombres.get(f.productoId) ?? "Producto";
                return (
                  <tr key={f.productoId}>
                    <th
                      scope="row"
                      className="sticky left-0 z-10 max-w-[9rem] border-b border-line bg-surface px-4 py-2 text-left align-middle font-semibold break-words text-text lg:px-5"
                    >
                      {nombre}
                    </th>
                    <Fila n={f} filtro={filtro} productoId={f.productoId} nombre={nombre} />
                    <td className={CELDA_CON_BOTON}>
                      <div className={`${INTERIOR_ULTIMA} font-bold tabular-nums text-text`}>{f.hay}</div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-background">
                <th
                  scope="row"
                  className="sticky left-0 z-10 bg-background px-4 py-2 text-left font-semibold text-text lg:px-5"
                >
                  Total
                </th>
                {/* Mismo `INTERIOR` que el cuerpo: los números quedan alineados a la derecha con los de arriba. */}
                <td className={CELDA_PIE}>
                  <div className={`${INTERIOR} text-text-muted tabular-nums`}>
                    {cuadre.total.habia === null ? "—" : cuadre.total.habia}
                  </div>
                </td>
                {COLUMNAS.map((c) => (
                  <td key={c.clave} className={CELDA_PIE}>
                    <NumeroDeConcepto columna={c} n={cuadre.total} filtro={filtro} productoId="" nombre="Total" />
                  </td>
                ))}
                <td className={CELDA_PIE}>
                  <div className={`${INTERIOR_ULTIMA} font-bold tabular-nums text-text`}>{cuadre.total.hay}</div>
                </td>
              </tr>
            </tfoot>
          </table>
          <CuadreAngosto
            cuadre={cuadre}
            presentaciones={presentaciones}
            nombres={nombres}
            rango={rango}
            filtro={filtro}
          />
        </div>
      </div>
      <p className="text-[13px] text-text-muted">
        Si se elimina o se deshace algo, los números de meses anteriores se corrigen.
      </p>
    </Tarjeta>
  );
}
