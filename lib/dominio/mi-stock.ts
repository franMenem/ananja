/**
 * La tabla "tamaño × fecha de entrega" de `/mi`. La revendedora solo conoce
 * CUÁNDO le entregaron cada botella (nunca de qué pedido salió): por eso acá
 * entran únicamente cantidades y fechas de entrega. Función pura.
 */

/** Cuántas fechas de entrega tienen columna propia; las anteriores van a "Antes". */
export const MAX_FECHAS_ENTREGA = 3;

export type ProductoConTramos = {
  id: string;
  nombre: string | null;
  /** `v_stock_revendedor.en_poder`: la cifra que manda ("Tengo"). */
  enPoder: number;
  tramos: { fecha: string; quedan: number }[];
};

export type TablaPorEntrega = {
  /** De la más vieja a la más nueva; `fecha: null` = "Antes" (siempre primera). */
  columnas: { fecha: string | null }[];
  filas: {
    id: string;
    nombre: string | null;
    /** Una por columna, en el mismo orden. */
    celdas: number[];
    /** `null` = no se pudo leer. */
    tengo: number | null;
  }[];
  totales: number[];
  totalTengo: number | null;
};

const sumar = (ns: number[]) => ns.reduce((a, b) => a + b, 0);

/**
 * - Filas: los tamaños con botellas. Si no se pudo leer cuántas tiene
 *   (`conTengo: false`), las que tienen alguna entrega con botellas.
 * - Si las entregas suman menos que "Tengo", la diferencia va a "Antes"; si
 *   suman más, las fechas no son confiables y queda solo "Tengo".
 * - `conFechas: false` (no se pudieron leer las entregas): solo "Tengo".
 */
export function armarTablaPorEntrega(
  productos: ProductoConTramos[],
  { conFechas = true, conTengo = true }: { conFechas?: boolean; conTengo?: boolean } = {},
): TablaPorEntrega {
  const visibles = productos
    .map((p) => ({ ...p, tramos: conFechas ? p.tramos.filter((t) => t.quedan > 0) : [] }))
    .filter((p) => (conTengo ? p.enPoder > 0 : p.tramos.length > 0))
    .map((p) => ({ ...p, sobrante: conTengo ? p.enPoder - sumar(p.tramos.map((t) => t.quedan)) : 0 }));

  const mostrarFechas = conFechas && visibles.every((p) => p.sobrante >= 0);
  const fechas = mostrarFechas
    ? [...new Set(visibles.flatMap((p) => p.tramos.map((t) => t.fecha)))].sort()
    : [];
  const recientes = fechas.slice(-MAX_FECHAS_ENTREGA);
  const hayAntes =
    mostrarFechas && (fechas.length > recientes.length || visibles.some((p) => p.sobrante > 0));

  const columnas = [...(hayAntes ? [null] : []), ...recientes].map((fecha) => ({ fecha }));

  const filas = visibles.map((p) => ({
    id: p.id,
    nombre: p.nombre,
    celdas: columnas.map(({ fecha }) =>
      fecha === null
        ? p.sobrante + sumar(p.tramos.filter((t) => !recientes.includes(t.fecha)).map((t) => t.quedan))
        : sumar(p.tramos.filter((t) => t.fecha === fecha).map((t) => t.quedan)),
    ),
    tengo: conTengo ? p.enPoder : null,
  }));

  return {
    columnas,
    filas,
    totales: columnas.map((_, i) => sumar(filas.map((f) => f.celdas[i]))),
    totalTengo: conTengo ? sumar(visibles.map((p) => p.enPoder)) : null,
  };
}
