/**
 * Lectura de "cuántas botellas se le deben a Ananja" — capa `lib/data`
 * (convención en `lib/data/README.md`). El cálculo está en
 * `lib/dominio/botellas-adeudadas.ts` (ver ahí qué es cada estado); acá solo
 * se traen los datos y se pasan a las funciones puras.
 *
 * Consultas separadas + join en memoria (sin embeds implícitos de
 * PostgREST: `ventas_revendedor` y `entrega_items` ya tuvieron problemas de
 * FKs ambiguas, PGRST201), con `leerTodasLasPaginas` y los ids en trozos de
 * 100 para `.in(...)`. Cualquier error se propaga: la página lo atrapa y
 * muestra "No se pudo calcular." en el bloque, sin romper el resto.
 *
 * Solo lectura. Reusa de las otras pantallas: el stock en poder
 * (`stockRevendedorasPorLote`, espejo de `stock_revendedor_por_entrega`) y
 * las mismas fuentes que `cargarLineasPorLote` (`v_rendiciones_ananja`,
 * depósitos, ventas) — acá abiertas para varias personas a la vez.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { listarProductos } from "@/lib/data/catalogos";
import { leerCostosDeEntregaItems } from "@/lib/data/entrega-items-costos";
import {
  armarResumenBotellas,
  calcularSinPagar,
  calcularSinPasar,
  filasEnPoder,
  type FilaBotellas,
  type ProductoRef,
  type ResumenBotellas,
  type VentaBotellas,
} from "@/lib/dominio/botellas-adeudadas";
import type { VentaConLoteYFecha } from "@/lib/dominio/botellas-por-lote";
import type { EnManosFila, EntregaItemVendedor, VentaVendedor } from "@/lib/dominio/lote-en-manos";
import { stockRevendedorasPorLote } from "@/lib/dominio/lote-en-manos";
import type { RendicionConParteAnanja } from "@/lib/dominio/plata-por-lote";
import { leerTodasLasPaginas } from "@/lib/paginado";
import type { Database } from "@/lib/types";
import { normalizarTipoEntrega } from "@/lib/dominio/tipo-entrega";

type Supa = SupabaseClient<Database>;

/** Ids por consulta `.in(...)` — con uuids de 36 caracteres la URL queda muy por debajo del límite. */
const TAMANO_LOTE_IDS = 100;

/**
 * Qué personas se calculan:
 *  - `todo`: todas las revendedoras y todas las coordinadoras (listado).
 *  - `coordinadora`: A y B de las revendedoras que tiene a cargo + su propio C.
 *  - `revendedora`: A y B de una sola revendedora (C no se atribuye a ella).
 */
export type AlcanceBotellas =
  | { tipo: "todo" }
  | { tipo: "coordinadora"; coordinadoraId: string; revendedoraIds: string[] }
  | { tipo: "revendedora"; vendedorId: string };

function orFail<T>(res: { data: T | null; error: { message: string } | null }, que: string): T {
  if (res.error) throw new Error(`cargarBotellasAdeudadas: ${que}: ${res.error.message}`);
  return res.data as T;
}

function trozos<T>(items: T[], tamano: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += tamano) out.push(items.slice(i, i + tamano));
  return out;
}

type Consulta<T> = (
  ids: string[] | null,
  desde: number,
  hasta: number,
) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/** Lee todas las páginas de `consulta`; si `ids` es una lista, la parte en trozos (`null`: sin filtro). */
async function leer<T>(ids: string[] | null, que: string, consulta: Consulta<T>): Promise<T[]> {
  const grupos: (string[] | null)[] = ids === null ? [null] : trozos(ids, TAMANO_LOTE_IDS);
  const partes = await Promise.all(
    grupos.map(async (grupo) =>
      orFail(await leerTodasLasPaginas<T>((desde, hasta) => consulta(grupo, desde, hasta)), que),
    ),
  );
  return partes.flat();
}

type Tabla<T extends keyof Database["public"]["Tables"]> = Database["public"]["Tables"][T]["Row"];

/**
 * Todo lo que se lee de la base para un alcance: catálogos, ventas (con
 * `fecha` y ordenadas por `(fecha, created_at, id)`, porque `calcularSinPagar`
 * depende de ese orden), rendiciones, entregas, ítems con sus costos y lo de
 * la plata de las coordinadoras. Es el único juego de consultas: lo usan
 * `cargarBotellasAdeudadas` y la tabla "Botellas vendidas por lote"
 * (`datosParaTablaPorLote`) en la página de /revendedores, así no se lee dos
 * veces lo mismo.
 */
export interface DatosBotellas {
  alcance: AlcanceBotellas;
  productos: ProductoRef[];
  vendedores: Pick<Tabla<"vendedores">, "id" | "nombre" | "rol">[];
  lotes: Pick<Tabla<"lotes_produccion">, "id" | "fecha">[];
  /** `null` = todas las revendedoras. */
  idsAB: string[] | null;
  coordinadoraIds: string[];
  ventasDb: Pick<
    Tabla<"ventas_revendedor">,
    "id" | "vendedor_id" | "producto_id" | "cantidad" | "precio_costo_centavos" | "lote_id" | "entrega_item_id" | "fecha"
  >[];
  rendicionesDb: Pick<Tabla<"rendiciones">, "id" | "vendedor_id" | "tenedor_id" | "monto_centavos" | "via">[];
  entregasDb: Pick<
    Tabla<"entregas_revendedor">,
    "id" | "vendedor_id" | "tipo" | "fecha" | "created_at" | "automatica"
  >[];
  partesDb: { rendicion_id: string | null; monto_ananja_centavos: number | null }[];
  depositosDb: { tenedor_id: string; monto_centavos: number }[];
  totalesDb: { tenedor_id: string | null; total_centavos: number | null }[];
  itemsDb: (Pick<
    Tabla<"entrega_items">,
    | "id"
    | "entrega_id"
    | "producto_id"
    | "lote_id"
    | "cantidad"
    | "costo_ananja_unitario_centavos"
    | "precio_sugerido_centavos"
  > & { costo_lote_unitario_centavos: number | null })[];
}

/**
 * Lee de la base todo lo que necesita `alcance`. Lanza si falla cualquier
 * lectura. Para el alcance `todo`, una misma lectura se puede compartir entre
 * `cargarBotellasAdeudadas` y `datosParaTablaPorLote` (ver `DatosBotellas`).
 */
export async function leerDatosBotellas(supabase: Supa, alcance: AlcanceBotellas): Promise<DatosBotellas> {
  // 1) Catálogos chicos (productos, personas, lotes) y, para una coordinadora,
  //    las revendedoras cuyas rendiciones recibió (su C las necesita aunque ya
  //    no las tenga a cargo).
  const [productosRes, vendedores, lotes, vendedoresDeSuC] = await Promise.all([
    listarProductos(supabase),
    leer(null, "vendedores", (_ids, desde, hasta) =>
      supabase.from("vendedores").select("id, nombre, rol").order("id").range(desde, hasta),
    ),
    leer(null, "lotes", (_ids, desde, hasta) =>
      supabase.from("lotes_produccion").select("id, fecha").order("id").range(desde, hasta),
    ),
    alcance.tipo === "coordinadora"
      ? leer(null, "rendiciones de la coordinadora", (_ids, desde, hasta) =>
          supabase
            .from("rendiciones")
            .select("vendedor_id")
            .eq("via", "encargado")
            .eq("tenedor_id", alcance.coordinadoraId)
            .order("id")
            .range(desde, hasta),
        )
      : Promise.resolve([] as { vendedor_id: string }[]),
  ]);
  if (productosRes.error) throw new Error(`cargarBotellasAdeudadas: productos: ${productosRes.error}`);
  const productos: ProductoRef[] = productosRes.data.map((p) => ({
    id: p.id,
    nombre: p.nombre,
    presentacionMl: p.presentacion_ml ?? 0,
  }));

  // 2) Quiénes entran. `null` = todos.
  let idsAB: string[] | null; // revendedoras de las que se muestran A y B
  let idsVentas: string[] | null; // revendedoras de las que se leen ventas/rendiciones (A, B y el recorrido de C)
  let coordinadoraIds: string[];
  if (alcance.tipo === "todo") {
    idsAB = null;
    idsVentas = null;
    coordinadoraIds = vendedores.filter((v) => v.rol === "coordinador").map((v) => v.id);
  } else if (alcance.tipo === "coordinadora") {
    idsAB = alcance.revendedoraIds;
    idsVentas = [...new Set([...alcance.revendedoraIds, ...vendedoresDeSuC.map((r) => r.vendedor_id)])];
    coordinadoraIds = [alcance.coordinadoraId];
  } else {
    idsAB = [alcance.vendedorId];
    idsVentas = [alcance.vendedorId];
    coordinadoraIds = [];
  }

  const base = { alcance, productos, vendedores, lotes, idsAB, coordinadoraIds };
  if (idsVentas !== null && idsVentas.length === 0 && coordinadoraIds.length === 0) {
    return { ...base, ventasDb: [], rendicionesDb: [], entregasDb: [], partesDb: [], depositosDb: [], totalesDb: [], itemsDb: [] };
  }

  // 3) Ventas, rendiciones, entregas y lo de la plata de las coordinadoras.
  const [ventasDb, rendicionesDb, entregasDb, partesDb, depositosDb, totalesDb] = await Promise.all([
    leer(idsVentas, "ventas", (ids, desde, hasta) => {
      const consulta = supabase
        .from("ventas_revendedor")
        .select("id, vendedor_id, producto_id, cantidad, precio_costo_centavos, lote_id, entrega_item_id, fecha");
      return (ids ? consulta.in("vendedor_id", ids) : consulta)
        .order("fecha")
        .order("created_at")
        .order("id")
        .range(desde, hasta);
    }),
    leer(idsVentas, "rendiciones", (ids, desde, hasta) => {
      const consulta = supabase.from("rendiciones").select("id, vendedor_id, tenedor_id, monto_centavos, via");
      return (ids ? consulta.in("vendedor_id", ids) : consulta).order("created_at").order("id").range(desde, hasta);
    }),
    leer(idsVentas, "entregas", (ids, desde, hasta) => {
      const consulta = supabase.from("entregas_revendedor").select("id, vendedor_id, tipo, fecha, created_at, automatica");
      return (ids ? consulta.in("vendedor_id", ids) : consulta).order("id").range(desde, hasta);
    }),
    coordinadoraIds.length === 0
      ? Promise.resolve([] as { rendicion_id: string | null; monto_ananja_centavos: number | null }[])
      : leer(idsVentas, "v_rendiciones_ananja", (ids, desde, hasta) => {
          const consulta = supabase.from("v_rendiciones_ananja").select("rendicion_id, monto_ananja_centavos");
          return (ids ? consulta.in("vendedor_id", ids) : consulta).order("rendicion_id").range(desde, hasta);
        }),
    coordinadoraIds.length === 0
      ? Promise.resolve([] as { tenedor_id: string; monto_centavos: number }[])
      : leer(coordinadoraIds, "depósitos", (ids, desde, hasta) =>
          supabase
            .from("depositos_cuenta")
            .select("tenedor_id, monto_centavos")
            .in("tenedor_id", ids ?? [])
            .order("id")
            .range(desde, hasta),
        ),
    coordinadoraIds.length === 0
      ? Promise.resolve([] as { tenedor_id: string | null; total_centavos: number | null }[])
      : leer(coordinadoraIds, "v_plata_en_manos", (ids, desde, hasta) =>
          supabase
            .from("v_plata_en_manos")
            .select("tenedor_id, total_centavos")
            .in("tenedor_id", ids ?? [])
            .order("tenedor_id")
            .range(desde, hasta),
        ),
  ]);

  // 4) Ítems de esas entregas (lote, costos, producto). La foto del costo
  //    Ananja (`costo_lote_unitario_centavos`) no se puede pedir a la tabla
  //    (0074): sale de `entrega_items_costos()`, para los ítems de los que
  //    salió alguna venta (los únicos de los que se usa, más abajo en B).
  const [itemsCrudos, costosRes] = await Promise.all([
    leer(
      entregasDb.map((e) => e.id),
      "entrega_items",
      (ids, desde, hasta) =>
        supabase
          .from("entrega_items")
          .select(
            "id, entrega_id, producto_id, lote_id, cantidad, costo_ananja_unitario_centavos, precio_sugerido_centavos",
          )
          .in("entrega_id", ids ?? [])
          .order("id")
          .range(desde, hasta),
    ),
    leerCostosDeEntregaItems(
      supabase,
      ventasDb.flatMap((v) => (v.entrega_item_id ? [v.entrega_item_id] : [])),
    ),
  ]);
  const costoPorItem = orFail(costosRes, "entrega_items_costos");
  const itemsDb = itemsCrudos.map((i) => ({
    ...i,
    costo_lote_unitario_centavos: costoPorItem.get(i.id)?.costo_lote_unitario_centavos ?? null,
  }));
  return { ...base, ventasDb, rendicionesDb, entregasDb, partesDb, depositosDb, totalesDb, itemsDb };
}

/** Ítems de entrega y ventas con la forma que usa el reparto FIFO del stock en poder. */
function paraStock(datos: DatosBotellas): { items: EntregaItemVendedor[]; ventas: VentaVendedor[] } {
  const entregaPorId = new Map(datos.entregasDb.map((e) => [e.id, e]));
  const items = datos.itemsDb.flatMap((i): EntregaItemVendedor[] => {
    const entrega = entregaPorId.get(i.entrega_id);
    if (!entrega) return [];
    return [
      {
        id: i.id,
        vendedorId: entrega.vendedor_id,
        entregaId: i.entrega_id,
        tipo: normalizarTipoEntrega(entrega.tipo),
        fecha: entrega.fecha,
        createdAt: entrega.created_at,
        productoId: i.producto_id,
        loteId: i.lote_id,
        cantidad: i.cantidad,
        costoAnanjaUnitarioCentavos: i.costo_ananja_unitario_centavos,
        precioSugeridoCentavos: i.precio_sugerido_centavos,
      },
    ];
  });
  const ventas = datos.ventasDb.map(
    (v): VentaVendedor => ({
      vendedorId: v.vendedor_id,
      productoId: v.producto_id,
      cantidad: v.cantidad,
      entregaItemId: v.entrega_item_id,
    }),
  );
  return { items, ventas };
}

/**
 * Lo que necesita `tablaPorLote` (lib/dominio/botellas-por-lote.ts), sacado
 * de la lectura compartida: stock en poder por lote, ventas con su lote
 * (`venta.lote_id ?? item.lote_id ?? null`, la misma regla que `ventas_base`
 * de la vista, 0061) y las fechas de los lotes. No hace ninguna lectura más.
 */
export function datosParaTablaPorLote(datos: DatosBotellas): {
  enManos: EnManosFila[];
  ventas: VentaConLoteYFecha[];
  lotes: { id: string; fecha: string }[];
} {
  const { items, ventas: ventasStock } = paraStock(datos);
  const itemPorId = new Map(datos.itemsDb.map((i) => [i.id, i]));
  return {
    enManos: stockRevendedorasPorLote(items, ventasStock),
    ventas: datos.ventasDb.map((v) => ({
      vendedorId: v.vendedor_id,
      cantidad: v.cantidad,
      fecha: v.fecha,
      loteId: v.lote_id ?? (v.entrega_item_id ? itemPorId.get(v.entrega_item_id)?.lote_id : null) ?? null,
    })),
    lotes: datos.lotes.map((l) => ({ id: l.id, fecha: l.fecha })),
  };
}

/** Identifica un alcance, para saber si una lectura compartida sirve. */
function claveDeAlcance(a: AlcanceBotellas): string {
  if (a.tipo === "todo") return "todo";
  if (a.tipo === "revendedora") return `revendedora:${a.vendedorId}`;
  return `coordinadora:${a.coordinadoraId}:${[...a.revendedoraIds].sort().join(",")}`;
}

/**
 * Botellas que se le deben a Ananja, abiertas por estado, producto, lote y
 * persona, para el `alcance` pedido. Lanza si falla cualquier lectura.
 *
 * `datos` (opcional): la lectura ya hecha (o su promesa) por
 * `leerDatosBotellas` con el MISMO alcance, para no leer dos veces lo mismo.
 * Sin ella, esta función lee sola.
 */
export async function cargarBotellasAdeudadas(
  supabase: Supa,
  alcance: AlcanceBotellas,
  datos?: DatosBotellas | Promise<DatosBotellas>,
): Promise<ResumenBotellas> {
  const d = datos ? await datos : await leerDatosBotellas(supabase, alcance);
  if (claveDeAlcance(d.alcance) !== claveDeAlcance(alcance)) {
    throw new Error("cargarBotellasAdeudadas: la lectura compartida es de otro alcance");
  }
  const { productos, vendedores, lotes, idsAB, coordinadoraIds, ventasDb, rendicionesDb, partesDb, depositosDb, totalesDb, itemsDb } = d;

  const nombres = new Map(vendedores.map((v) => [v.id, v.nombre]));
  const armar = (filas: FilaBotellas[], sinBotella: { coordinadoraId: string; centavos: number }[]) =>
    armarResumenBotellas({
      filas,
      sinBotella,
      productos,
      nombres,
      coordinadoraIds: new Set(coordinadoraIds),
      lotes,
    });
  const itemPorId = new Map(itemsDb.map((i) => [i.id, i]));

  // A. En poder.
  const { items: itemsFifo, ventas: ventasStock } = paraStock(d);
  const filasA = filasEnPoder(stockRevendedorasPorLote(itemsFifo, ventasStock));

  // B. Vendidas sin pagar. La misma cadena de costo y lote que `ventas_base` de la vista (0061).
  const ventas: VentaBotellas[] = ventasDb.map((v) => {
    const item = v.entrega_item_id ? itemPorId.get(v.entrega_item_id) : undefined;
    return {
      vendedorId: v.vendedor_id,
      productoId: v.producto_id,
      cantidad: v.cantidad,
      precioCostoCentavos: v.precio_costo_centavos,
      costoAnanjaCentavos:
        item?.costo_lote_unitario_centavos ?? item?.costo_ananja_unitario_centavos ?? v.precio_costo_centavos,
      loteId: v.lote_id ?? item?.lote_id ?? null,
    };
  });
  const rindioPorVendedor = new Map<string, number>();
  for (const r of rendicionesDb) {
    rindioPorVendedor.set(r.vendedor_id, (rindioPorVendedor.get(r.vendedor_id) ?? 0) + r.monto_centavos);
  }
  const filasB = calcularSinPagar(ventas, rindioPorVendedor);

  // C. Cobradas por la coordinadora, sin pasar a Ananja.
  const parteAnanjaPorId = new Map(partesDb.map((p) => [p.rendicion_id, p.monto_ananja_centavos]));
  const rendicionesEncargado: RendicionConParteAnanja[] = rendicionesDb
    .filter((r) => r.via === "encargado")
    .map((r) => ({
      id: r.id,
      // Sin tenedor entra al recorrido igual (como en la vista) pero no cuenta para nadie.
      tenedorId: r.tenedor_id ?? "",
      vendedorId: r.vendedor_id,
      montoCentavos: r.monto_centavos,
      // Si por algo no figura en la vista, su parte queda en 0 (igual que `cargarLineasPorLote`).
      montoAnanjaCentavos: parteAnanjaPorId.get(r.id) ?? 0,
    }));
  const depositosPorTenedor = new Map<string, number>();
  for (const dep of depositosDb) {
    depositosPorTenedor.set(dep.tenedor_id, (depositosPorTenedor.get(dep.tenedor_id) ?? 0) + dep.monto_centavos);
  }
  const totalPorTenedor = new Map(totalesDb.map((t) => [t.tenedor_id, t.total_centavos ?? 0]));
  const sinPasar = calcularSinPasar({
    ventas,
    rendiciones: rendicionesEncargado,
    coordinadoras: coordinadoraIds.map((id) => ({
      id,
      depositosCentavos: depositosPorTenedor.get(id) ?? 0,
      totalCentavos: totalPorTenedor.get(id) ?? 0,
    })),
    lotes,
    productos,
  });

  // Se leyeron más revendedoras que las que se muestran (el recorrido de C
  // necesita las de su plata): A y B quedan solo para las pedidas.
  const mostrar = idsAB === null ? null : new Set(idsAB);
  const deLasPedidas = (f: FilaBotellas) => mostrar === null || mostrar.has(f.personaId);
  return armar([...filasA.filter(deLasPedidas), ...filasB.filter(deLasPedidas), ...sinPasar.filas], sinPasar.sinBotella);
}
