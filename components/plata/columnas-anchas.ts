/**
 * Columnas de las tablas de Plata que en la tarjeta angosta (celular) no se
 * ven: su dato pasa a la sublínea de la primera columna, abajo del monto o a
 * la fila abierta. La celda queda en la tabla con ancho 0 (en vez de
 * `display: none`) para que el `colSpan` de las filas de detalle y vacías siga
 * valiendo y el Total quede alineado.
 *
 * `SM`: tablas de tres columnas (desde 24rem de tarjeta). `XL2`: tablas de
 * cuatro o cinco (desde 42rem). Las clases van completas para que Tailwind las
 * encuentre.
 */
export const ANCHA_SM = {
  th: "border-b border-line p-0 align-middle font-normal @sm:px-3 @sm:py-2 @sm:last:pr-4 @sm:lg:last:pr-5",
  td: "border-b border-line p-0 align-middle @sm:px-3 @sm:py-2 @sm:last:pr-4 @sm:lg:last:pr-5",
  pie: "p-0 @sm:px-3 @sm:py-2 @sm:last:pr-4 @sm:lg:last:pr-5",
  /** El contenido de la celda. */
  ver: "hidden @sm:block",
  /** Lo que reemplaza a la columna en la tarjeta angosta. */
  angosta: "@sm:hidden",
} as const;

export const ANCHA_2XL = {
  th: "border-b border-line p-0 align-middle font-normal @2xl:px-3 @2xl:py-2 @2xl:last:pr-4 @2xl:lg:last:pr-5",
  td: "border-b border-line p-0 align-middle @2xl:px-3 @2xl:py-2 @2xl:last:pr-4 @2xl:lg:last:pr-5",
  pie: "p-0 @2xl:px-3 @2xl:py-2 @2xl:last:pr-4 @2xl:lg:last:pr-5",
  ver: "hidden @2xl:block",
  angosta: "@2xl:hidden",
} as const;

/** Monto principal de la fila: un punto más chico en la tarjeta más angosta
 * (320px), para que entren millones sin deslizar. */
export const MONTO = "text-[14px] @min-[18rem]:text-[16px]";
/** Monto dentro de una sublínea: en la tarjeta más angosta puede bajar de renglón. */
export const MONTO_EN_NOTA = "@min-[18rem]:whitespace-nowrap";
