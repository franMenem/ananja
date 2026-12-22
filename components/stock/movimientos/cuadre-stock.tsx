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
}: {
  valor: number;
  signo: 1 | -1;
  href: string;
  elegida: boolean;
  aria: string;
}) {
  const color = signo === 1 && valor !== 0 ? "text-secondary" : "text-text";
  if (valor === 0) {
    return <div className={`${INTERIOR} text-text-muted tabular-nums`}>0</div>;
  }
  return (
    <LinkFiltro
      href={href}
      aria-label={aria}
      aria-current={elegida ? "true" : undefined}
      className={`${INTERIOR} ${INTERIOR_LINK} ${elegida ? SELECCIONADA : ""}`}
    >
      <span className={`font-semibold tabular-nums ${color}`}>{conSigno(valor, signo)}</span>
    </LinkFiltro>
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
          <Numero
            valor={n[c.clave]}
            signo={c.signo}
            href={hrefMovimientos({ productoId, tipo: c.tipo }, filtro)}
            elegida={filtro.productoId === productoId && filtro.tipo === c.tipo}
            aria={`${nombre}, ${etiquetaTipo(c.tipo)}: ${conSigno(n[c.clave], c.signo)}. Ver los movimientos`}
          />
        </td>
      ))}
    </>
  );
}

/**
 * Tarjeta "Cuadre": una fila por tamaño + Total. Había + Entraron − Entregas
 * − Ventas (neto) + Devoluciones − Otras salidas = Hay. Tocar un número del
 * medio filtra la lista de abajo (por tamaño y tipo; en Total, solo por tipo).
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
          <table className="w-full min-w-[760px] border-separate border-spacing-0 text-[16px]">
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
                    <Numero
                      valor={cuadre.total[c.clave]}
                      signo={c.signo}
                      href={hrefMovimientos({ productoId: "", tipo: c.tipo }, filtro)}
                      elegida={filtro.productoId === "" && filtro.tipo === c.tipo}
                      aria={`Total, ${etiquetaTipo(c.tipo)}: ${conSigno(cuadre.total[c.clave], c.signo)}. Ver los movimientos`}
                    />
                  </td>
                ))}
                <td className={CELDA_PIE}>
                  <div className={`${INTERIOR_ULTIMA} font-bold tabular-nums text-text`}>{cuadre.total.hay}</div>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
      <p className="text-[13px] text-text-muted">
        Si se elimina o se deshace algo, los números de meses anteriores se corrigen.
      </p>
    </Tarjeta>
  );
}
