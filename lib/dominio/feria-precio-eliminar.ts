/**
 * Eliminar una feria y cambiar lo que se le cobra a cada revendedora por lo que
 * llevó (migración 0104) — cálculos puros: qué se muestra antes de confirmar y
 * qué se le manda a la base.
 */

import { participacionCerrada } from "@/lib/dominio/feria-admin";
import { formatCentavos } from "@/lib/money";

/** Un renglón de lo que una persona llevó a la feria. */
export type ItemFeria = {
  id: string;
  vendedorId: string;
  productoId: string;
  cantidad: number;
  /** Lo que se le cobra por botella; `null` en ítems viejos sin precio. */
  cobradoCentavos: number | null;
  /** Costo Ananja del pedido al entregar (la foto); `null` = sin dato. */
  costoAnanjaCentavos: number | null;
  /** Ventas atadas a este renglón, con lo que se le cobra en cada una. */
  ventas: { cantidad: number; cobradoCentavos: number }[];
};

/** Lo que hace falta para eliminar la feria o cambiar precios. */
export type CuentasFeria = {
  items: ItemFeria[];
  personas: Record<
    string,
    {
      nombre: string;
      /** `null` = no figura entre las deudas. */
      deudaCentavos: number | null;
      /** Ya le hicieron algún pago por ella. */
      pago: boolean;
      /** Coordinadora o encargado que le cobra; `null` si no tiene. */
      encargado: string | null;
    }
  >;
};

const vendidasDe = (item: ItemFeria) => item.ventas.reduce((a, v) => a + v.cantidad, 0);

// --- Eliminar ----------------------------------------------------------------

export type PersonaDeFeria = {
  vendedorId: string;
  nombre: string;
  entregadas: number;
  vendidas: number;
  degustadasCarga: number;
};

/** Participantes más los dueños de las entregas de la feria, como en la base. */
export function personasDeFeria(
  participantes: { vendedor_id: string | null; vendedor_nombre: string | null; degustadas_carga: number | null }[],
  cuentas: CuentasFeria,
): PersonaDeFeria[] {
  const ids = new Set([
    ...participantes.flatMap((p) => (p.vendedor_id ? [p.vendedor_id] : [])),
    ...cuentas.items.map((i) => i.vendedorId),
  ]);
  return [...ids].map((vendedorId) => {
    const p = participantes.find((x) => x.vendedor_id === vendedorId);
    const suyos = cuentas.items.filter((i) => i.vendedorId === vendedorId);
    return {
      vendedorId,
      nombre: p?.vendedor_nombre ?? cuentas.personas[vendedorId]?.nombre ?? "Alguien",
      entregadas: suyos.reduce((a, i) => a + i.cantidad, 0),
      vendidas: suyos.reduce((a, i) => a + vendidasDe(i), 0),
      degustadasCarga: p?.degustadas_carga ?? 0,
    };
  });
}

/** Qué pasa con lo de esta persona al eliminar la feria. */
export function textoEliminarPersona(p: PersonaDeFeria): string {
  if (p.vendidas > 0) {
    return (
      `${p.nombre} ya vendió ${p.vendidas}: sus botellas y ventas quedan en su ficha como una entrega común. ` +
      "Después no vas a poder cambiar lo que le cobrás por esas botellas: si hay que corregirlo, hacelo antes."
    );
  }
  const deg = p.degustadasCarga;
  if (p.entregadas === 0 && deg === 0) return `${p.nombre} no tiene botellas cargadas.`;
  if (p.entregadas === 0) {
    return deg === 1
      ? `La botella de degustación de ${p.nombre} vuelve al depósito.`
      : `Las ${deg} botellas de degustación de ${p.nombre} vuelven al depósito.`;
  }
  const botellas =
    p.entregadas === 1 ? `La botella de ${p.nombre} vuelve` : `Las ${p.entregadas} botellas de ${p.nombre} vuelven`;
  return `${botellas} al depósito${deg > 0 ? `, y ${deg} de degustación` : ""}.`;
}

/** Por qué no se puede eliminar con alguna parte cerrada; `null` si no hay. */
export function textoPartesCerradas(
  participantes: { estado: string | null; vendedor_nombre: string | null }[],
): string | null {
  const nombres = participantes
    .filter((p) => participacionCerrada(p.estado))
    .map((p) => p.vendedor_nombre ?? "una participante");
  if (nombres.length === 0) return null;
  return nombres.length === 1
    ? `No se puede eliminar: ${nombres[0]} ya cerró su parte. Si la reabrís para eliminarla, se borran las ventas de su cierre.`
    : `No se puede eliminar: ${listar(nombres)} ya cerraron su parte. Si las reabrís para eliminarla, se borran las ventas de sus cierres.`;
}

/** "Ana, Bea y Caro". */
export function listar(nombres: string[]): string {
  return nombres.length < 2 ? (nombres[0] ?? "") : `${nombres.slice(0, -1).join(", ")} y ${nombres[nombres.length - 1]}`;
}

/** `p_antes` de `feria_eliminar`: lo que se vio en pantalla. */
export function antesDeEliminar(personas: PersonaDeFeria[]) {
  return personas.map((p) => ({
    vendedor_id: p.vendedorId,
    entregadas: p.entregadas,
    vendidas: p.vendidas,
    degustadas_carga: p.degustadasCarga,
  }));
}

// --- Lo que se le cobra --------------------------------------------------------

export type PrecioDeTamano = {
  productoId: string;
  /** Precios distintos de hoy, de menor a mayor (sin los que faltan). */
  precios: number[];
  /** Algún renglón no tiene precio. */
  faltaPrecio: boolean;
  vendidas: number;
  /** La foto más alta entre sus pedidos; `null` = sin dato. */
  costoAnanjaCentavos: number | null;
};

/** Lo que se le cobra a una persona, por tamaño. */
export function preciosPorTamano(items: ItemFeria[]): Map<string, PrecioDeTamano> {
  const mapa = new Map<string, PrecioDeTamano>();
  for (const item of items) {
    const t = mapa.get(item.productoId) ?? {
      productoId: item.productoId,
      precios: [],
      faltaPrecio: false,
      vendidas: 0,
      costoAnanjaCentavos: null,
    };
    if (item.cobradoCentavos === null) t.faltaPrecio = true;
    else if (!t.precios.includes(item.cobradoCentavos)) t.precios.push(item.cobradoCentavos);
    t.precios.sort((a, b) => a - b);
    t.vendidas += vendidasDe(item);
    if (item.costoAnanjaCentavos !== null) {
      t.costoAnanjaCentavos = Math.max(t.costoAnanjaCentavos ?? 0, item.costoAnanjaCentavos);
    }
    mapa.set(item.productoId, t);
  }
  return mapa;
}

/** "$5.400", "$5.400 a $6.000" o "—". */
export function textoLeCobras(t: PrecioDeTamano | undefined): string {
  if (!t || t.precios.length === 0) return "—";
  const menor = formatCentavos(t.precios[0]);
  return t.precios.length === 1 ? menor : `${menor} a ${formatCentavos(t.precios[t.precios.length - 1])}`;
}

/** El único precio de hoy de ese tamaño; `null` si hay varios o falta alguno. */
export function precioUnico(t: PrecioDeTamano): number | null {
  return t.precios.length === 1 && !t.faltaPrecio ? t.precios[0] : null;
}

/** Los tamaños en los que `nuevos` cambia algo (un renglón o una venta suya). */
export function preciosQueCambian(items: ItemFeria[], nuevos: ReadonlyMap<string, number>) {
  return [...nuevos]
    .filter(([productoId, precio]) =>
      items.some(
        (i) =>
          i.productoId === productoId &&
          (i.cobradoCentavos !== precio || i.ventas.some((v) => v.cobradoCentavos !== precio)),
      ),
    )
    .map(([productoId, precioCentavos]) => ({ productoId, precioCentavos }));
}

/** Cuánto cambia su deuda: solo por lo ya vendido. */
export function diferenciaDeuda(items: ItemFeria[], nuevos: ReadonlyMap<string, number>): number {
  let total = 0;
  for (const item of items) {
    const precio = nuevos.get(item.productoId);
    if (precio === undefined) continue;
    for (const v of item.ventas) total += v.cantidad * (precio - v.cobradoCentavos);
  }
  return total;
}

/** Botellas ya vendidas de los tamaños que cambian. */
export function vendidasDeTamanos(items: ItemFeria[], productos: ReadonlySet<string>): number {
  return items.reduce((a, i) => a + (productos.has(i.productoId) ? vendidasDe(i) : 0), 0);
}

/** "$X", o "$X a favor" cuando pagó de más. */
export function textoDeuda(centavos: number): string {
  return centavos < 0 ? `${formatCentavos(-centavos)} a favor` : formatCentavos(centavos);
}

/** `p_antes` de `feria_cambiar_precio`: todos los renglones de la persona. */
export function antesDePrecio(items: ItemFeria[]) {
  return items.map((i) => ({
    item_id: i.id,
    costo_centavos: i.cobradoCentavos,
    cantidad: i.cantidad,
    vendidas: vendidasDe(i),
  }));
}
