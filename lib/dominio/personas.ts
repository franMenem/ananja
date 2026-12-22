/**
 * Funciones puras del sector Personas (rediseño 2026-10, fase 5): lista de
 * revendedores, ficha y clientes. Sin I/O ni JSX; solo ordenan, resumen y
 * deciden qué estado mostrar. Los números salen de las mismas fuentes que
 * ya leían las pantallas.
 */

import type { MovimientoPago } from "@/lib/dominio/pagos-revendedor";
import type { MovimientoRevendedor } from "@/lib/dominio/movimientos-revendedor";
import { formatDiaMesAbrev, formatFecha } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";
import { envase } from "@/lib/negocio";

/** Minúsculas y sin acentos, para buscar por nombre. */
export function sinAcentos(texto: string): string {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** "Laura Pérez" -> "LP"; "Tamara" -> "T"; vacío -> "?". */
export function iniciales(nombre: string): string {
  const palabras = nombre.trim().split(/\s+/).filter(Boolean);
  if (palabras.length === 0) return "?";
  const letras = palabras.length === 1 ? [palabras[0]] : [palabras[0], palabras[1]];
  return letras
    .map((p) => Array.from(p)[0] ?? "")
    .join("")
    .toLocaleUpperCase("es-AR");
}

/**
 * Estado de la columna "Debe" de una fila de `/revendedores`. La columna de
 * escritorio, su sublínea y la sublínea de celular dibujan este mismo
 * resultado. "desconocida": no se pudo leer o esa persona no tiene deuda en
 * la base (coordinadora, admin con el espacio apagado).
 */
export type EstadoDeudaDeFila =
  | { tipo: "debe"; debeCentavos: number; porConfirmarCentavos: number | null }
  | { tipo: "confirmar"; porConfirmarCentavos: number }
  | { tipo: "al-dia" }
  /** No se pudieron leer los pagos por confirmar: nunca "Al día". */
  | { tipo: "sin-confirmar"; debeCentavos: number }
  | { tipo: "desconocida" };

export function estadoDeudaDeFila(
  debeCentavos: number | null,
  porConfirmarCentavos: number | null,
): EstadoDeudaDeFila {
  if (debeCentavos === null) return { tipo: "desconocida" };
  if (porConfirmarCentavos === null) return { tipo: "sin-confirmar", debeCentavos: Math.max(debeCentavos, 0) };
  const porConfirmar = porConfirmarCentavos > 0 ? porConfirmarCentavos : null;
  if (debeCentavos > 0) return { tipo: "debe", debeCentavos, porConfirmarCentavos: porConfirmar };
  if (porConfirmar !== null) return { tipo: "confirmar", porConfirmarCentavos: porConfirmar };
  return { tipo: "al-dia" };
}

/** Lo mismo, en una línea (sublínea de celular). */
export function textoDeudaDeFila(estado: EstadoDeudaDeFila): string {
  switch (estado.tipo) {
    case "debe":
      return estado.porConfirmarCentavos === null
        ? `debe ${formatCentavos(estado.debeCentavos)}`
        : `debe ${formatCentavos(estado.debeCentavos)} · ${formatCentavos(estado.porConfirmarCentavos)} por confirmar`;
    case "confirmar":
      return `${formatCentavos(estado.porConfirmarCentavos)} por confirmar`;
    case "al-dia":
      return "al día";
    case "sin-confirmar":
      return `debe ${formatCentavos(estado.debeCentavos)} · por confirmar: no se pudo leer`;
    case "desconocida":
      return "—";
  }
}

/** "10 dic"; con el año solo si no es el actual. */
export function fechaDeTabla(fecha: string, anioActual: string): string {
  const anio = fecha.slice(0, 4);
  return anio === anioActual ? formatDiaMesAbrev(fecha) : `${formatDiaMesAbrev(fecha)} ${anio}`;
}

export type PersonaDeFila = { id: string; nombre: string; activo: boolean; rol: string };

export type FilaRevendedora = {
  id: string;
  nombre: string;
  esCoordinadora: boolean;
  esAdmin: boolean;
  dadaDeBaja: boolean;
  /** Es fila por su rol (no solo por tener botellas): alimenta "Botellas vendidas por lote". */
  porRol: boolean;
  /** Revendedoras a cargo (solo coordinadoras); `null` si no se pudo leer. */
  aCargo: number | null;
  /** En poder por producto; `null` si no se pudo leer el stock. */
  botellas: Record<string, number> | null;
  total: number | null;
  /** `null`: no se pudo leer o no tiene deuda en la base. */
  debeCentavos: number | null;
  /** `null`: no se pudieron leer los pagos por confirmar. */
  porConfirmarCentavos: number | null;
  /** Fecha de la última entrega manual; `null` si no tiene o no se pudo leer. */
  ultimaEntrega: string | null;
};

export type FuentesLista = {
  /** Las que son fila por su rol: revendedoras, admins con espacio y coordinadoras activas. */
  porRol: PersonaDeFila[];
  /** Las demás que tienen botellas (consulta por id). */
  porBotellas: PersonaDeFila[];
  /** `v_stock_revendedor`; `null` si falló. */
  stock: { vendedor_id: string | null; producto_id: string | null; en_poder: number | null }[] | null;
  /** `v_resumen_revendedor`; `null` si falló. */
  resumenes: { vendedor_id: string | null; debe_centavos: number | null }[] | null;
  porConfirmar: Map<string, number> | null;
  encargados: { encargado_id: string | null }[] | null;
  entregas: { vendedor_id: string; tipo: string; fecha: string; automatica?: boolean | null }[] | null;
};

/** Ids con algo en poder que no son fila por su rol. */
export function idsConBotellas(
  stock: FuentesLista["stock"],
  yaSonFila: ReadonlySet<string>,
): string[] {
  const ids = new Set<string>();
  for (const f of stock ?? []) {
    if (f.vendedor_id && (f.en_poder ?? 0) !== 0 && !yaSonFila.has(f.vendedor_id)) ids.add(f.vendedor_id);
  }
  return [...ids];
}

/**
 * Las filas de la tabla, una por persona: mayor deuda primero (sin deuda
 * conocida, por nombre) y las dadas de baja al final.
 */
export function armarFilasRevendedoras(fuentes: FuentesLista): FilaRevendedora[] {
  const { stock, resumenes, porConfirmar, encargados, entregas } = fuentes;

  const botellasPor = new Map<string, Record<string, number>>();
  for (const f of stock ?? []) {
    if (!f.vendedor_id || !f.producto_id) continue;
    const propias = botellasPor.get(f.vendedor_id) ?? {};
    propias[f.producto_id] = (propias[f.producto_id] ?? 0) + (f.en_poder ?? 0);
    botellasPor.set(f.vendedor_id, propias);
  }
  const debePor = new Map(
    (resumenes ?? []).flatMap((r): [string, number][] => (r.vendedor_id ? [[r.vendedor_id, r.debe_centavos ?? 0]] : [])),
  );
  const aCargoPor = new Map<string, number>();
  for (const f of encargados ?? []) {
    if (f.encargado_id) aCargoPor.set(f.encargado_id, (aCargoPor.get(f.encargado_id) ?? 0) + 1);
  }
  const ultimaPor = new Map<string, string>();
  for (const e of entregas ?? []) {
    if (e.tipo !== "entrega" || e.automatica) continue;
    if (e.fecha > (ultimaPor.get(e.vendedor_id) ?? "")) ultimaPor.set(e.vendedor_id, e.fecha);
  }

  const filas = new Map<string, FilaRevendedora>();
  const agregar = (p: PersonaDeFila, porRol: boolean) => {
    if (filas.has(p.id)) return;
    const esCoordinadora = p.rol === "coordinador";
    const botellas = stock === null ? null : (botellasPor.get(p.id) ?? {});
    filas.set(p.id, {
      id: p.id,
      nombre: p.nombre,
      esCoordinadora,
      esAdmin: p.rol === "admin",
      dadaDeBaja: !p.activo,
      porRol,
      aCargo: encargados === null ? null : (aCargoPor.get(p.id) ?? 0),
      botellas,
      total: botellas === null ? null : Object.values(botellas).reduce((acc, n) => acc + n, 0),
      debeCentavos: esCoordinadora ? null : (debePor.get(p.id) ?? null),
      porConfirmarCentavos: porConfirmar === null ? null : (porConfirmar.get(p.id) ?? 0),
      ultimaEntrega: ultimaPor.get(p.id) ?? null,
    });
  };
  for (const p of fuentes.porRol) agregar(p, true);
  for (const p of fuentes.porBotellas) agregar(p, false);

  const todas = [...filas.values()];
  return [
    ...ordenarPorDeuda(todas.filter((f) => !f.dadaDeBaja)),
    ...ordenarPorDeuda(todas.filter((f) => f.dadaDeBaja)),
  ];
}

export type TotalesLista = {
  porProducto: Record<string, number> | null;
  total: number | null;
  debeCentavos: number | null;
};

/**
 * Pie "Total" y subtítulo. La deuda suma solo a quienes la tienen (saltea
 * coordinadoras y admins con el espacio apagado) y un saldo a favor no resta.
 */
export function totalesDeLista(filas: FilaRevendedora[], resumenLeido: boolean, stockLeido: boolean): TotalesLista {
  const porProducto: Record<string, number> = {};
  let total = 0;
  let debe = 0;
  for (const f of filas) {
    for (const [id, n] of Object.entries(f.botellas ?? {})) porProducto[id] = (porProducto[id] ?? 0) + n;
    total += f.total ?? 0;
    debe += Math.max(f.debeCentavos ?? 0, 0);
  }
  return {
    porProducto: stockLeido ? porProducto : null,
    total: stockLeido ? total : null,
    debeCentavos: resumenLeido ? debe : null,
  };
}

/** Mayor deuda primero; los que no deben (o no se sabe), por nombre. */
export function ordenarPorDeuda<T extends { nombre: string; debeCentavos: number | null }>(filas: T[]): T[] {
  return [...filas].sort((a, b) => {
    const da = Math.max(a.debeCentavos ?? 0, 0);
    const db = Math.max(b.debeCentavos ?? 0, 0);
    if (da !== db) return db - da;
    return a.nombre.localeCompare(b.nombre, "es");
  });
}

/** Botellas vendidas en el mes de `hoy` ("yyyy-mm-dd"). */
export function botellasVendidasEnMes(ventas: { fecha: string; cantidad: number }[], hoy: string): number {
  const mes = hoy.slice(0, 7);
  return ventas.filter((v) => v.fecha.slice(0, 7) === mes).reduce((acc, v) => acc + v.cantidad, 0);
}

export type ItemLineaDeTiempo =
  | { clase: "movimiento"; movimiento: MovimientoRevendedor }
  | { clase: "pago"; pago: MovimientoPago };

/**
 * Une el hilo de entregas/devoluciones/ventas con los pagos en una sola
 * línea de tiempo, más reciente primero. Cada lista ya viene ordenada; se
 * intercalan por fecha y, a igual fecha, va primero el movimiento.
 */
export function armarLineaDeTiempo(
  movimientos: MovimientoRevendedor[],
  pagos: MovimientoPago[],
): ItemLineaDeTiempo[] {
  const salida: ItemLineaDeTiempo[] = [];
  let i = 0;
  let j = 0;
  while (i < movimientos.length || j < pagos.length) {
    const m = movimientos[i];
    const p = pagos[j];
    if (m && (!p || m.fecha >= p.fecha)) {
      salida.push({ clase: "movimiento", movimiento: m });
      i += 1;
    } else if (p) {
      salida.push({ clase: "pago", pago: p });
      j += 1;
    }
  }
  return salida;
}

/** Cuántas botellas mueve una entrega o devolución. */
export function botellasDeMovimiento(m: MovimientoRevendedor): number {
  return m.tipo === "venta" ? m.cantidad : m.items.reduce((acc, it) => acc + it.cantidad, 0);
}

/** Etiqueta de una cantidad de botellas: "1 botella", "5 botellas". */
export function textoBotellas(n: number): string {
  return `${n} ${envase(n)}`;
}

/** Detalle de una fila de `/clientes`: "3 compras · última 12/09/2026" o "Sin compras". */
export function detalleCliente(c: { cantidadCompras: number; ultimaCompra: string | null }): string {
  if (c.cantidadCompras === 0 || !c.ultimaCompra) return "Sin compras";
  const compras = `${c.cantidadCompras} ${c.cantidadCompras === 1 ? "compra" : "compras"}`;
  return `${compras} · última ${formatFecha(c.ultimaCompra)}`;
}
