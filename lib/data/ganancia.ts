/**
 * Lecturas de Ganancia — capa `lib/data` (convención en
 * `lib/data/README.md`). Nada de JSX ni agregación acá: eso vive en
 * `app/(app)/ganancia/page.tsx` (UI) y `lib/dominio/margen.ts`/
 * `lib/dominio/graficos.ts` (funciones puras) — esta pantalla lee
 * `v_margen_ventas` una sola vez, sin volver a repetirla (vista cara, ~90 ms
 * solo de planificación).
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { listarVendedoresNombre as listarVendedoresNombreCatalogo } from "@/lib/data/catalogos";
import type { ItemVendido, VentaConFecha } from "@/lib/dominio/graficos";
import {
  desgloseResultadoDelPeriodo,
  filtrarGastosOperativos,
  mapearFilasMargenVentas,
  type DesgloseResultado,
  type FilaMargenVentasCruda,
  type GastoConCategoriaCrudo,
} from "@/lib/dominio/margen";
import { leerTodasLasPaginas } from "@/lib/paginado";
import type { Database } from "@/lib/types";

type Supa = SupabaseClient<Database>;

export interface VentaRevendedor {
  fecha: string; // "YYYY-MM-DD"
  producto_id: string;
  cantidad: number;
  precio_costo_centavos: number;
}

export interface ProductoPresentacion {
  id: string;
  presentacion_ml: number;
}

export interface DatosGraficos {
  /** Comprobantes, tal cual llegan de la tabla — la página arma con esto
   * las ventas para el gráfico de líneas (junto con `ventasRevendedor`). */
  comprobantes: VentaConFecha[];
  /** Ventas de revendedor — se usan dos veces en la página: como ingreso
   * (a `precio_costo_centavos`, no `precio_venta_centavos` — ver
   * `/ganancia`) para el gráfico de líneas, y como unidades vendidas para
   * la torta. */
  ventasRevendedor: VentaRevendedor[];
  /** `comprobante_items` con la fecha ya resuelta desde `comprobantes`
   * (la tabla no tiene columna `fecha` propia — se trae con el embed de
   * Supabase `comprobantes(fecha)`, mismo mecanismo que ya usa el resto de
   * la app para traer datos relacionados en una sola query). */
  comprobanteItems: ItemVendido[];
  /** Para combinar las filas de `unidadesPorProducto` (`lib/dominio/graficos.ts`,
   * agrupadas por `producto_id`) en porciones por presentación
   * (`resumenBotellasPorPresentacion`, también en `lib/dominio/graficos.ts`). */
  productos: ProductoPresentacion[];
}

const DATOS_VACIOS: DatosGraficos = {
  comprobantes: [],
  ventasRevendedor: [],
  comprobanteItems: [],
  productos: [],
};

type ComprobanteItemRow = {
  producto_id: string;
  cantidad: number;
  comprobantes: { fecha: string } | null;
};

/** Descarta ítems cuyo comprobante no se pudo resolver por el embed (no
 * debería pasar — `comprobante_id` es `NOT NULL` en la tabla real — pero
 * el tipo generado para un embed a-uno puede salir nullable igual, mismo
 * criterio ya usado en otros lugares de esta app). Un ítem sin fecha se
 * omite en vez de romper el gráfico. */
function tieneFecha(
  item: ComprobanteItemRow,
): item is ComprobanteItemRow & { comprobantes: { fecha: string } } {
  return item.comprobantes !== null;
}

/**
 * Todo lo que necesita `/ganancia` (gráfico de líneas + resumen de botellas
 * vendidas) en una sola carga en paralelo (`Promise.all`). Errores no
 * silenciosos: si falla cualquiera de las cuatro consultas, se loguea y se
 * devuelve un mensaje para mostrar en la pantalla — nunca se completa a
 * medias.
 */
export async function cargarDatosGraficos(
  supabase: Supa,
): Promise<{ data: DatosGraficos; error: string | null }> {
  const [comprobantesRes, ventasRevendedorRes, itemsRes, productosRes] = await Promise.all([
    supabase.from("comprobantes").select("fecha, monto_centavos"),
    supabase
      .from("ventas_revendedor")
      .select("fecha, producto_id, cantidad, precio_costo_centavos"),
    supabase
      .from("comprobante_items")
      .select("producto_id, cantidad, comprobantes(fecha)")
      .returns<ComprobanteItemRow[]>(),
    supabase.from("productos").select("id, presentacion_ml"),
  ]);

  if (
    comprobantesRes.error ||
    ventasRevendedorRes.error ||
    itemsRes.error ||
    productosRes.error
  ) {
    console.error(
      "cargarDatosGraficos",
      comprobantesRes.error ?? ventasRevendedorRes.error ?? itemsRes.error ?? productosRes.error,
    );
    return { data: DATOS_VACIOS, error: "No se pudo cargar la información de ventas." };
  }

  const comprobanteItems: ItemVendido[] = (itemsRes.data ?? [])
    .filter(tieneFecha)
    .map((i) => ({
      fecha: i.comprobantes.fecha,
      producto_id: i.producto_id,
      cantidad: i.cantidad,
    }));

  return {
    data: {
      comprobantes: comprobantesRes.data ?? [],
      ventasRevendedor: ventasRevendedorRes.data ?? [],
      comprobanteItems,
      productos: productosRes.data ?? [],
    },
    error: null,
  };
}

const COLUMNAS_MARGEN_VENTAS =
  "origen, fecha, vendedor_id, cantidad, margen_ananja_centavos, ingreso_ananja_centavos, margen_vendedor_centavos, precio_unitario_venta_centavos, costo_estimado";

/** Filas de `v_margen_ventas` para toda la vida de la app — `/ganancia`
 * agrupa por mes/año en memoria (`lib/margen.ts`), no hay filtro de fecha
 * que empujar acá. */
export async function listarMargenVentas(
  supabase: Supa,
  /** "yyyy-mm-dd": solo filas desde esa fecha (Hoy necesita el mes actual y
   * el anterior, no toda la vida). Sin esto, trae todo, como `/ganancia`. */
  desde?: string,
): Promise<{ data: FilaMargenVentasCruda[]; error: string | null }> {
  // Completa, por páginas. La vista no tiene `id`: se ordena por todas las
  // columnas que se piden (dos filas empatadas en todas suman igual).
  const { data, error } = await leerTodasLasPaginas((inicio, fin) => {
    let consulta = supabase.from("v_margen_ventas").select(COLUMNAS_MARGEN_VENTAS);
    if (desde) consulta = consulta.gte("fecha", desde);
    for (const columna of COLUMNAS_MARGEN_VENTAS.split(", ")) consulta = consulta.order(columna);
    return consulta.range(inicio, fin);
  });
  if (error) {
    console.error("listarMargenVentas", error);
    return { data: [], error: "No se pudo cargar la información de ganancia." };
  }
  return { data, error: null };
}

/** Gastos con su categoría (`categorias_gasto.es_costo_produccion`) — para
 * separar los gastos OPERATIVOS de los de producción (`filtrarGastosOperativos`,
 * `lib/margen.ts`). */
export async function listarGastosConCategoria(
  supabase: Supa,
  /** "yyyy-mm-dd": solo gastos desde esa fecha (ver `listarMargenVentas`). */
  desde?: string,
): Promise<{ data: GastoConCategoriaCrudo[]; error: string | null }> {
  const { data, error } = await leerTodasLasPaginas((inicio, fin) => {
    let consulta = supabase.from("gastos").select("fecha, monto_centavos, categorias_gasto(es_costo_produccion)");
    if (desde) consulta = consulta.gte("fecha", desde);
    return consulta.order("id").range(inicio, fin);
  });
  if (error) {
    console.error("listarGastosConCategoria", error);
    return { data: [], error: "No se pudo cargar la información de ganancia." };
  }
  return { data: data as unknown as GastoConCategoriaCrudo[], error: null };
}

/** Ids de las coordinadoras (`vendedores.rol = 'coordinador'`) — `/ganancia`
 * las deja fuera de "Ganancia de los vendedores": venden a precio = costo
 * (0073) y saldrían con $0. Si la consulta falla devuelve `[]` y la tabla las
 * muestra (no tira la pantalla por un dato decorativo). */
export async function listarCoordinadorIds(supabase: Supa): Promise<string[]> {
  const { data, error } = await supabase.from("vendedores").select("id").eq("rol", "coordinador");
  if (error) {
    console.error("listarCoordinadorIds", error);
    return [];
  }
  return (data ?? []).map((v) => v.id);
}

export interface VendedorNombre {
  id: string;
  nombre: string;
}

/** `id`/`nombre` de todos los vendedores — para mostrar el nombre en la
 * tabla de "Ganancia de los vendedores". Mismo catálogo sin filtrar que usa
 * la ficha de Lote → `lib/data/catalogos.ts`. */
export async function listarVendedoresNombre(
  supabase: Supa,
): Promise<{ data: VendedorNombre[]; error: string | null }> {
  const { data, error } = await listarVendedoresNombreCatalogo(supabase);
  if (error) return { data: [], error: "No se pudo cargar la información de ganancia." };
  return { data, error: null };
}

/**
 * Resultado del mes de `/plata` ("Resultado de <mes>"): `v_margen_ventas` (la
 * lectura más lenta) y los gastos con categoría, acotados a ese mes, con la
 * misma función que `/ganancia` (`desgloseResultadoDelPeriodo`). `periodoMes`
 * es "yyyy-mm". `null` si cualquiera de las dos lecturas falla (la tarjeta
 * avisa, no muestra un cero). Nunca rechaza: la página la lanza sin esperar y
 * la consume dentro de `<Suspense>`.
 */
export async function cargarResultadoMes(
  supabase: Supa,
  periodoMes: string,
): Promise<DesgloseResultado | null> {
  try {
    const desde = `${periodoMes}-01`;
    const [margenRes, gastosRes] = await Promise.all([
      listarMargenVentas(supabase, desde),
      listarGastosConCategoria(supabase, desde),
    ]);
    if (margenRes.error || gastosRes.error) return null;
    return desgloseResultadoDelPeriodo(
      mapearFilasMargenVentas(margenRes.data),
      filtrarGastosOperativos(gastosRes.data),
      "mes",
      periodoMes,
    );
  } catch (error) {
    console.error("cargarResultadoMes", error);
    return null;
  }
}
