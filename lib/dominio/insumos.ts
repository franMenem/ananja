import type { AlcancePresentacion } from "@/lib/dominio/botellas";
import type { Tables } from "@/lib/types";

export type StockInsumo = Tables<"v_stock_insumos">;
export type Insumo = Tables<"insumos">;
export type MovimientoInsumo = Tables<"movimientos_insumo">;
export type Receta = Tables<"recetas">;

export type TipoInsumo = "materia_prima" | "envase" | "etiqueta";
export type UnidadInsumo = "litro" | "kilo" | "unidad";

/**
 * Orden fijo de agrupación de `/stock/insumos` (spec §
 * /stock/insumos — listado): materia prima primero, después envases,
 * después etiquetas — NO alfabético ("envase" < "etiqueta" <
 * "materia_prima" alfabéticamente no es el orden que pidió el dueño, que
 * sigue el flujo real de producción).
 */
export const ORDEN_TIPO_INSUMO: TipoInsumo[] = ["materia_prima", "envase", "etiqueta"];

export const TIPO_INSUMO_LABELS: Record<TipoInsumo, string> = {
  materia_prima: "Materia prima",
  envase: "Envases",
  etiqueta: "Etiquetas",
};

export const UNIDAD_INSUMO_LABELS: Record<UnidadInsumo, string> = {
  litro: "Litro",
  kilo: "Kilo",
  unidad: "Unidad",
};

/**
 * ¿Se lista y se ofrece este insumo? Los envases los pone el proveedor: solo
 * se muestran si tienen stock distinto de 0 o algún movimiento, para no
 * esconder datos. Un stock desconocido (`null`) también se muestra.
 */
export function esInsumoVisible(insumo: {
  tipo: string | null;
  stock: number | null;
  tieneMovimientos: boolean;
}): boolean {
  return insumo.tipo !== "envase" || insumo.stock !== 0 || insumo.tieneMovimientos;
}

/**
 * Agrupa las filas de `v_stock_insumos` según `ORDEN_TIPO_INSUMO`,
 * alfabético por nombre dentro de cada grupo — un tipo sin ningún
 * insumo activo no aparece (se filtra, no se muestra un grupo vacío).
 * Usado por `/stock/insumos`.
 */
export function agruparPorTipo(
  filas: StockInsumo[],
): { tipo: TipoInsumo; nombre: string; insumos: StockInsumo[] }[] {
  return ORDEN_TIPO_INSUMO.map((tipo) => ({
    tipo,
    nombre: TIPO_INSUMO_LABELS[tipo],
    insumos: filas
      .filter((f) => f.tipo === tipo)
      .sort((a, b) => (a.nombre ?? "").localeCompare(b.nombre ?? "")),
  })).filter((grupo) => grupo.insumos.length > 0);
}

/**
 * Formatea un número de insumo con hasta 3 decimales, sin ceros de más
 * ("0,5" en vez de "0,500") — las cantidades vienen de columnas
 * `numeric(12,3)` de Postgres, que supabase-js devuelve como `number`.
 */
export function formatNumeroInsumo(cantidad: number): string {
  return cantidad.toLocaleString("es-AR", { maximumFractionDigits: 3 });
}

/**
 * Cantidad + sufijo de unidad para mostrar en pantalla: "0,5 L" (litro),
 * "1 kg" (kilo), "100" (unidad — el nombre del insumo ya dice qué es:
 * "100 · Envase 500" no necesita repetir "unidad").
 */
export function formatCantidadConUnidad(
  cantidad: number,
  unidad: UnidadInsumo | string,
): string {
  const numero = formatNumeroInsumo(cantidad);
  if (unidad === "litro") return `${numero} L`;
  if (unidad === "kilo") return `${numero} kg`;
  return numero;
}

/** "frente"/"retro"/"reverso"/"anverso"/"dorso" al final del nombre — los
 * dos lados de una misma etiqueta (ver `supabase/migrations/0017_insumos.sql`
 * § seed: "Etiqueta chica frente"/"Etiqueta chica retro"). */
const SUFIJO_LADO_ETIQUETA = /\s+(frente|retro|reverso|anverso|dorso)$/i;

/** Nombre "base" de un insumo de etiqueta sin el lado — "Etiqueta chica
 * frente" -> "Etiqueta chica" (build "costos del pedido simple": un solo
 * campo de precio para frente + reverso de la misma presentación, ver
 * `agruparEtiquetasPorLado`). Un nombre sin ese sufijo (una etiqueta de un
 * solo lado) se devuelve tal cual — queda en un grupo de un solo miembro. */
export function nombreBaseEtiqueta(nombre: string): string {
  return nombre.replace(SUFIJO_LADO_ETIQUETA, "").trim();
}

export interface EtiquetaInsumoNombre {
  insumoId: string;
  nombre: string;
}

export interface GrupoEtiquetas {
  /** `nombreBaseEtiqueta` en minúsculas — clave estable para `key` de React
   * y para el id del campo en pantalla. */
  clave: string;
  /** `nombreBaseEtiqueta` tal cual, para el rótulo del campo. */
  nombre: string;
  /** Uno (sin lado) o dos (frente + reverso) `insumoId`. */
  insumoIds: string[];
}

/**
 * Agrupa insumos de etiqueta por `nombreBaseEtiqueta`: frente y reverso de
 * la misma presentación quedan en un solo grupo — `CostosLoteCampos`
 * muestra un campo de precio por grupo en vez de uno por insumo (el dueño:
 * "un solo campo para las chicas y uno solo para las grandes"). Conserva
 * el orden de aparición de `etiquetas`.
 */
export function agruparEtiquetasPorLado(etiquetas: EtiquetaInsumoNombre[]): GrupoEtiquetas[] {
  const grupos: GrupoEtiquetas[] = [];
  const porClave = new Map<string, GrupoEtiquetas>();
  for (const etiqueta of etiquetas) {
    const nombreBase = nombreBaseEtiqueta(etiqueta.nombre);
    const clave = nombreBase.toLowerCase();
    let grupo = porClave.get(clave);
    if (!grupo) {
      grupo = { clave, nombre: nombreBase, insumoIds: [] };
      porClave.set(clave, grupo);
      grupos.push(grupo);
    }
    grupo.insumoIds.push(etiqueta.insumoId);
  }
  return grupos;
}

/** Fila cruda del `select` de `obtenerUltimasComprasInsumos`
 * (`lib/data/insumos.ts`) — separada del fetch para que "quedarse con la
 * compra más reciente por insumo" sea testeable sin mockear supabase
 * (`tests/insumos.test.ts`). */
type FilaCompraInsumo = {
  insumo_id: string;
  cantidad: number;
  gastos: { fecha: string; monto_centavos: number } | null;
};

export type UltimaCompraInsumo = {
  /** Cantidad de esa compra puntual (el movimiento de ingreso). */
  cantidad: number;
  /** `gasto.monto_centavos / movimiento.cantidad` de esa compra puntual —
   * no un promedio (a diferencia de `v_tanque_aceite`, que promedia TODAS
   * las compras de un insumo de materia prima). */
  precioUnitarioCentavos: number;
  /** Fecha (YYYY-MM-DD) del gasto de esa compra — para mostrar de dónde
   * salió el precio ("Precio de la última compra — 05/09"). */
  fecha: string;
};

/**
 * De todas las filas de ingreso-con-gasto de uno o más insumos, se queda
 * con la de fecha de gasto MÁS RECIENTE por `insumo_id` — precio =
 * `monto_centavos / cantidad` de esa compra puntual (no un promedio, a
 * diferencia de `v_tanque_aceite`). Una fila sin `gastos` (no debería
 * llegar acá, el `!inner` del query las filtra) o con `cantidad` 0/null se
 * ignora. Función pura, extraída de `obtenerUltimasComprasInsumos`
 * (`lib/data/insumos.ts`) para poder testearla sin supabase.
 */
export function elegirUltimasComprasPorInsumo(
  filas: FilaCompraInsumo[],
): Record<string, UltimaCompraInsumo> {
  const resultado: Record<string, UltimaCompraInsumo> = {};
  for (const fila of filas) {
    if (!fila.gastos || !fila.cantidad) continue;
    const actual = resultado[fila.insumo_id];
    if (actual && actual.fecha >= fila.gastos.fecha) continue;
    resultado[fila.insumo_id] = {
      cantidad: fila.cantidad,
      precioUnitarioCentavos: Math.round(fila.gastos.monto_centavos / fila.cantidad),
      fecha: fila.gastos.fecha,
    };
  }
  return resultado;
}

/**
 * ¿Es un ajuste manual (`ajustar_insumo`) y por lo tanto se puede eliminar
 * desde el historial? Los movimientos con `gasto_id` (compra) o `lote_id`
 * (consumo de un pedido) se corrigen borrando el gasto o desde el pedido.
 * Espejo de `MOVIMIENTO_NO_MANUAL` de `eliminar_ajuste_insumo` (0091).
 */
export function esAjusteInsumoEliminable(m: { gasto_id: string | null; lote_id: string | null }): boolean {
  return m.gasto_id === null && m.lote_id === null;
}

/** Cartel de confirmación al eliminar un ajuste manual de insumo: dice cómo
 * queda el stock. Un ingreso borrado lo baja; un egreso borrado lo sube. */
export function mensajeEliminarAjusteInsumo(
  tipo: "ingreso" | "egreso",
  cantidad: number,
  unidad: UnidadInsumo | string,
  nombreInsumo: string,
): string {
  const monto = formatCantidadConUnidad(cantidad, unidad);
  return tipo === "ingreso"
    ? `Se va a borrar este ajuste de +${monto}: el stock de ${nombreInsumo} baja ${monto}.`
    : `Se va a borrar este ajuste de −${monto}: el stock de ${nombreInsumo} sube ${monto}.`;
}

const MILESIMAS = 1000;

/** Una cantidad de insumo (`numeric(12,3)`) en milésimas enteras: sin error de punto flotante al sumar. */
export function aMilesimas(cantidad: number): number {
  return Math.round(cantidad * MILESIMAS);
}

/**
 * "Alcanza para" de UN insumo: para cada receta que lo usa, cuántas botellas
 * de ese tamaño salen con lo que queda de este insumo (no con el mínimo de
 * todos los insumos de la receta: eso es "Para producir" de `/stock`).
 * Ordenado de mayor a menor tamaño; `[]` = el insumo no tiene receta.
 * El cociente se redondea a 6 decimales antes del `floor` (0,3 / 0,1 da
 * 2,9999… en JS y bajaría a 2).
 */
export function alcanceDeInsumo(input: {
  insumoId: string;
  stock: number;
  recetas: { producto_id: string; insumo_id: string; cantidad: number }[];
  productos: { id: string; presentacion_ml: number }[];
}): AlcancePresentacion[] {
  const filas: AlcancePresentacion[] = [];
  for (const receta of input.recetas) {
    if (receta.insumo_id !== input.insumoId || !(receta.cantidad > 0)) continue;
    const producto = input.productos.find((p) => p.id === receta.producto_id);
    if (!producto) continue;
    const cociente = Math.round((input.stock / receta.cantidad) * 1e6) / 1e6;
    filas.push({ presentacionMl: producto.presentacion_ml, unidades: Math.max(Math.floor(cociente), 0) });
  }
  return filas.sort((a, b) => b.presentacionMl - a.presentacionMl);
}

export type TipoRenglonInsumo = "compra" | "uso_pedido" | "devuelto_pedido" | "ajuste";

export type MovimientoParaHistorial = {
  id: string;
  tipo: string;
  cantidad: number;
  created_at: string;
  gasto_id: string | null;
  lote_id: string | null;
  nota: string | null;
  vendedores?: { nombre: string } | null;
  gastos?: { fecha: string } | null;
};

export type RenglonHistorialInsumo = {
  clave: string;
  tipo: TipoRenglonInsumo;
  esIngreso: boolean;
  /** Cantidad (positiva) del renglón; el signo lo da `esIngreso`. Si se agruparon varios usos, la suma. */
  cantidad: number;
  /** Saldo después de aplicar este renglón, formateado desde milésimas enteras. */
  saldoDespues: number;
  /** El saldo quedó negativo: se cargó un uso antes que la compra. */
  saldoNegativo: boolean;
  createdAt: string;
  gastoId: string | null;
  loteId: string | null;
  nota: string | null;
  vendedor: string | null;
  /** Fecha del gasto de la compra (`yyyy-mm-dd`), si es una compra. */
  fechaCompra: string | null;
  /** Movimientos originales que forman el renglón (ajuste eliminable = uno solo). */
  movimientos: MovimientoParaHistorial[];
};

function tipoDeRenglon(m: MovimientoParaHistorial): TipoRenglonInsumo {
  if (m.gasto_id) return "compra";
  if (m.lote_id) return m.tipo === "ingreso" ? "devuelto_pedido" : "uso_pedido";
  return "ajuste";
}

/**
 * Historial de un insumo con saldo corrido ("Queda después"). Orden por CARGA
 * (`created_at`, desempate por `id`): `movimientos_insumo` no tiene fecha
 * propia. Acumula en milésimas enteras. Los egresos con `lote_id` del mismo
 * pedido y mismo `created_at` (un movimiento por tamaño) se juntan en un solo
 * renglón "Uso en pedido". Devuelve los renglones del más nuevo al más viejo.
 */
export function historialConSaldo(movimientos: MovimientoParaHistorial[]): {
  renglones: RenglonHistorialInsumo[];
  saldoFinal: number;
  saldoCierra: (stockActual: number) => boolean;
} {
  const ordenados = [...movimientos].sort((a, b) => {
    const dif = Date.parse(a.created_at) - Date.parse(b.created_at);
    if (dif !== 0) return dif;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const grupos: { clave: string; tipo: TipoRenglonInsumo; movs: MovimientoParaHistorial[] }[] = [];
  const porClave = new Map<string, (typeof grupos)[number]>();
  for (const m of ordenados) {
    const tipo = tipoDeRenglon(m);
    const clave = tipo === "uso_pedido" ? `uso:${m.lote_id}:${Date.parse(m.created_at)}` : `mov:${m.id}`;
    const existente = porClave.get(clave);
    if (existente) {
      existente.movs.push(m);
      continue;
    }
    const nuevo = { clave, tipo, movs: [m] };
    porClave.set(clave, nuevo);
    grupos.push(nuevo);
  }

  let saldo = 0;
  const renglones: RenglonHistorialInsumo[] = grupos.map((g) => {
    const primero = g.movs[0];
    const esIngreso = primero.tipo === "ingreso";
    const milesimas = g.movs.reduce((acc, m) => acc + aMilesimas(m.cantidad), 0);
    saldo += esIngreso ? milesimas : -milesimas;
    return {
      clave: g.clave,
      tipo: g.tipo,
      esIngreso,
      cantidad: milesimas / MILESIMAS,
      saldoDespues: saldo / MILESIMAS,
      saldoNegativo: saldo < 0,
      createdAt: primero.created_at,
      gastoId: primero.gasto_id,
      loteId: primero.lote_id,
      nota: primero.nota,
      vendedor: primero.vendedores?.nombre ?? null,
      fechaCompra: g.tipo === "compra" ? (primero.gastos?.fecha ?? null) : null,
      movimientos: g.movs,
    };
  });

  const saldoFinal = saldo;
  return {
    renglones: renglones.reverse(),
    saldoFinal: saldoFinal / MILESIMAS,
    saldoCierra: (stockActual) => aMilesimas(stockActual) === saldoFinal,
  };
}

/**
 * Costo por litro de aceite de un pedido: USD por litro x dólar del pedido.
 * `precio_litro_aceite_usd_centavos` y `dolar_centavos` son centavos; el
 * resultado `litroCentavos` es centavos de peso por litro (350 x 140000 / 100
 * = 490000 = $4.900). `null` si el pedido no tiene alguno de los dos datos.
 */
export function costoPorLitroDePedido(lote: {
  precio_litro_aceite_usd_centavos: number | null;
  dolar_centavos: number | null;
}): { usdCentavos: number; dolarCentavos: number; litroCentavos: number } | null {
  const usd = lote.precio_litro_aceite_usd_centavos;
  const dolar = lote.dolar_centavos;
  if (usd === null || dolar === null || usd <= 0 || dolar <= 0) return null;
  return { usdCentavos: usd, dolarCentavos: dolar, litroCentavos: Math.round((usd * dolar) / 100) };
}
