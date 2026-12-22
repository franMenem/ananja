/**
 * Estilo común de las tablas (mismo que "Botellas por tamaño y pedido" de
 * `/stock`): encabezado chico, primera columna fija, números a la derecha y
 * pie "Total". El scroll horizontal queda dentro de la tarjeta.
 *
 * Una celda con link usa la variante `*_CON_LINK` (`p-0`) y el padding lo pone
 * el link (`LINK_*`): nunca se mezclan padding y `p-0` en la misma celda.
 */

import type { HTMLAttributes, ReactNode } from "react";

import { Tarjeta } from "@/components/ui/tarjeta";

/** `<table>`. Para exigir un ancho mínimo, agregar `min-w-[…]` en vez de usar esta constante. */
export const TABLA = "w-full min-w-max border-separate border-spacing-0 text-[16px]";

/** `<table>` sin `min-w-max` (a diferencia de `TABLA`): los textos bajan de línea. */
export const TABLA_AJUSTADA = "w-full border-separate border-spacing-0 text-[16px]";

/** `<tr>` del `<thead>`. */
export const FILA_ENCABEZADO = "text-[14px] text-text-muted";

/** `<th scope="col">` de la primera columna (fija). */
export const TH_PRIMERA =
  "sticky left-0 z-10 border-b border-line bg-surface px-4 py-2 text-left align-middle font-normal whitespace-normal lg:px-5";
/** `<th scope="col">` de una columna de texto. */
export const TH_TEXTO =
  "border-b border-line px-3 py-2 text-left align-middle font-normal whitespace-normal last:pr-4 lg:last:pr-5";
/** `<th scope="col">` de una columna numérica. */
export const TH_NUMERO =
  "border-b border-line px-3 py-2 text-right align-middle font-normal whitespace-normal last:pr-4 lg:last:pr-5";

/** `<th scope="row">`: primera columna fija del cuerpo. */
export const CELDA_PRIMERA =
  "sticky left-0 z-10 max-w-[10rem] border-b border-line bg-surface px-4 py-2 text-left align-middle font-semibold break-words text-text lg:px-5";
export const CELDA_TEXTO = "border-b border-line px-3 py-2 text-left align-middle last:pr-4 lg:last:pr-5";
export const CELDA_NUMERO =
  "border-b border-line px-3 py-2 text-right align-middle tabular-nums last:pr-4 lg:last:pr-5";

/** Primera columna fija cuando la celda entera es un link (va con `LINK_PRIMERA`). */
export const CELDA_PRIMERA_CON_LINK =
  "sticky left-0 z-10 max-w-[10rem] border-b border-line bg-surface p-0 text-left align-middle font-semibold break-words text-text";
export const LINK_PRIMERA = "flex min-h-11 w-full items-center px-4 py-2 lg:px-5";
/** Otra celda con link (va con `LINK_CELDA`; si es numérica, sumarle `justify-end text-right` al link). */
export const CELDA_CON_LINK = "border-b border-line p-0 align-middle";
export const LINK_CELDA = "flex min-h-11 w-full items-center px-3 py-1";

/** `<tr>` del `<tfoot>`. */
export const FILA_TOTAL = "bg-background";
/** `<th scope="row">` "Total", fijo como la primera columna. */
export const TH_TOTAL =
  "sticky left-0 z-10 bg-background px-4 py-2 text-left font-semibold text-text lg:px-5";
export const CELDA_TOTAL =
  "px-3 py-2 text-right font-bold tabular-nums text-text last:pr-4 lg:last:pr-5";

/**
 * Para el contenido de una fila de detalle (`<td colSpan>`): queda fijo a la
 * izquierda y con el ancho visible de la tarjeta (el `@container` de
 * `ContenedorTabla` más los márgenes que el scroll le come a la tarjeta),
 * aunque la tabla esté deslizada.
 */
export const BLOQUE_FIJO_VISIBLE = "sticky left-0 w-[calc(100cqw+2rem)] lg:w-[calc(100cqw+2.5rem)]";

type ContenedorTablaProps = Omit<HTMLAttributes<HTMLElement>, "children"> & {
  /** El `<table>`. */
  children: ReactNode;
  /** Contenido de la tarjeta antes de la tabla (nota, aviso). No se desliza. */
  arriba?: ReactNode;
  /** Contenido de la tarjeta después de la tabla. No se desliza. */
  abajo?: ReactNode;
};

/**
 * Tarjeta + `@container` + scroll horizontal de borde a borde. La contención de
 * ancho evita que `min-w-max` de la tabla ensanche la página. El `isolate`
 * encierra el `z-10` de la primera columna fija: si no, se pinta encima del
 * encabezado sticky de la app al bajar.
 */
export function ContenedorTabla({ children, arriba, abajo, className = "", ...rest }: ContenedorTablaProps) {
  return (
    <Tarjeta como="section" {...rest} className={`flex min-w-0 flex-col gap-3 ${className}`}>
      {arriba}
      <div className="@container">
        <div className="isolate -mx-4 overflow-x-auto lg:-mx-5">{children}</div>
      </div>
      {abajo}
    </Tarjeta>
  );
}
