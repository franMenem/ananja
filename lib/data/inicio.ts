/**
 * Lecturas de Inicio — capa `lib/data` (convención en `lib/data/README.md`).
 * Reusa las fuentes de Tareas (`cargarFuentesTareas`, `lib/data/tareas.ts`)
 * en vez de repetir consultas. Nada de JSX ni agregación: eso vive en
 * `app/(app)/page.tsx` y en las funciones puras de `lib/dominio/inicio.ts`.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import type { MedioPago } from "@/lib/dominio/caja";
import { listarGastosConCategoria, listarMargenVentas } from "@/lib/data/ganancia";
import {
  listarDeudaClienteMontos,
  listarDeudaVendedor,
  leerDestinoEfectivo,
} from "@/lib/data/plata";
import { cargarFuentesTareas, completarComprobantes, type FuentesTareas } from "@/lib/data/tareas";
import { DESTINO_EFECTIVO_DEFAULT } from "@/lib/dominio/transferencias";
import {
  aceiteDeInicio,
  cuantoQueda,
  inicioMesAnterior,
  insumosPorAcabarse,
  periodoDeMes,
  periodoMesAnterior,
  resumirPlataEnManos,
  totalLeDeben,
  variacionPorcentual,
  type AceiteInicio,
  type CuantoQueda,
  type InsumoPorAcabarse,
} from "@/lib/dominio/inicio";
import {
  filtrarGastosOperativos,
  gananciaAnanjaDelPeriodo,
  mapearFilasMargenVentas,
} from "@/lib/dominio/margen";
import { calcularTareas, contarTareasPendientes, type Tarea } from "@/lib/dominio/tareas";
import { NOMBRES_MES, hoyISO, partesFechaHoraArgentina } from "@/lib/fechas";
import { sesionActual } from "@/lib/sesion-actual";
import type { Database } from "@/lib/types";

/** Todo lo que muestra Inicio — datos planos (sin funciones ni `Map`), listos
 * para pasar del Server Component a la vista: cuánto queda, qué está por
 * acabarse, qué hay que hacer y la plata. Cada cifra sale de la misma función
 * que la pantalla de origen (`/stock`, `/plata`, `/ganancia`). En todos los
 * campos, `null` = no se pudo leer (nunca se muestra como 0). */
export interface InicioDatos {
  fechaLarga: string;
  /** "diciembre": el mes de la ganancia. */
  nombreMes: string;
  /** "Cuánto queda" (`v_stock_actual` + `v_stock_revendedor`). No depende de
   * las tareas. */
  stock: CuantoQueda | null;
  /** Insumos bajo su mínimo, sin envases. */
  insumosBajos: InsumoPorAcabarse[] | null;
  aceite: AceiteInicio | null;
  /** Las 3 más urgentes (mismo cálculo que `/tareas`). */
  tareasTop: Tarea[];
  /** Mismo número que el badge y que "N pendientes" de `/tareas`: el total
   * de tareas que le tocan a quien mira (`contarTareasPendientes`). */
  totalTareasBadge: number | null;
  /** Cuántas tareas hay en total, contando las informativas (las que
   * muestra `/tareas`). */
  totalTareas: number;
  errorTareas: boolean;
  /** Alguna lectura secundaria de Tareas falló (`FuentesTareas.aviso`). */
  avisoTareas: string | null;
  /** Cuenta preseleccionada en "Pasar a la cuenta"; `null` = no se pudo leer. */
  medioDeposito: MedioPago | null;
  /** `v_cuenta_ananja.total_centavos` — la cifra de `/plata`. */
  cuentaTotalCentavos: number | null;
  /** Plata en manos de personas, con el criterio de `/plata`. */
  enManosCentavos: number | null;
  /** "Le deben a Ananja" (revendedoras + clientes) — la cifra de `/plata`. */
  leDebenCentavos: number | null;
}

/** "Ganancia de Ananja" de este mes — la de `/ganancia` › "Este mes". Sale
 * de {@link cargarGananciaInicio}, aparte de {@link InicioDatos}: la lectura
 * de `v_margen_ventas` es la más lenta de Inicio y llega por streaming. */
export interface GananciaInicio {
  centavos: number;
  /** `false` = ningún costo cargado todavía: no hay un monto real. */
  algunCostoCargado: boolean;
  /** Variación % vs. el mes anterior; `null` si no hay contra qué comparar. */
  variacionPct: number | null;
  nombreMesAnterior: string;
}

function formatFechaLarga(fecha: Date): string {
  const texto = new Intl.DateTimeFormat("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(fecha);
  return texto.charAt(0).toUpperCase() + texto.slice(1).replace(",", "");
}

/**
 * Loader único de Inicio: un solo `getUser`, las fuentes de Tareas (que ya
 * traen plata en manos, deudas e insumos — Inicio las reusa en vez de repetir
 * consultas) y en paralelo lo propio de Inicio: Cuenta Ananja, el destino del
 * efectivo ("Pasar a la cuenta"), lo que tienen las revendedoras, las recetas
 * y el tanque de aceite.
 *
 * `v_stock_actual` se consulta una sola vez, acá, y se le pasa a las fuentes
 * de Tareas: así el stock se ve igual aunque fallen las tareas.
 *
 * NO incluye la ganancia del mes: depende de `v_margen_ventas` (la lectura
 * más lenta) y se pide aparte con {@link cargarGananciaInicio}, para que el
 * resto de Inicio no espere.
 */
export async function cargarInicio(supabase: SupabaseClient<Database>): Promise<InicioDatos> {
  const ahora = new Date();
  const hoy = hoyISO();
  const { mes } = partesFechaHoraArgentina(ahora);

  const { vendedor: yo } = await sesionActual();
  const miVendedorId = yo?.id ?? null;

  // `Promise.resolve`: el builder de Supabase vuelve a pedir en cada `then`.
  const stockActual = Promise.resolve(
    supabase.from("v_stock_actual").select("*").order("presentacion_ml", { ascending: true }),
  );

  const [fuentes, stockRes, enManosRes, recetasRes, tanqueRes, cuentaRes, destinoRes] = await Promise.all([
    cargarFuentesTareas(supabase, { miVendedorId, hoy, stockActual }).catch(
      (error: unknown): FuentesTareas | null => {
        console.error("cargarInicio: tareas", error);
        return null;
      },
    ),
    stockActual,
    supabase.from("v_stock_revendedor").select("producto_id, en_poder"),
    supabase.from("recetas").select("producto_id, insumo_id, cantidad, insumos(tipo)"),
    supabase.from("v_tanque_aceite").select("*"),
    supabase.from("v_cuenta_ananja").select("*").maybeSingle(),
    leerDestinoEfectivo(supabase),
  ]);

  if (stockRes.error) console.error("cargarInicio: stock", stockRes.error);
  if (enManosRes.error) console.error("cargarInicio: revendedoras", enManosRes.error);
  if (recetasRes.error) console.error("cargarInicio: recetas", recetasRes.error);
  if (tanqueRes.error) console.error("cargarInicio: tanque", tanqueRes.error);
  if (cuentaRes.error) console.error("cargarInicio: cuenta", cuentaRes.error);

  // "Te deben": las mismas vistas (`v_deuda_vendedor` / `v_deuda_cliente`,
  // `select *` sin filtros) que ya leyó `cargarFuentesTareas` — se reusan.
  // Solo si las fuentes fallaron se leen acá, para que esa cifra siga
  // saliendo igual que en `/plata`.
  let leDebenCentavos: number | null;
  if (fuentes) {
    leDebenCentavos = totalLeDeben(fuentes.deudaVendedor, fuentes.deudaCliente);
  } else {
    const [vendedor, cliente] = await Promise.all([
      listarDeudaVendedor(supabase),
      listarDeudaClienteMontos(supabase),
    ]);
    leDebenCentavos = vendedor.error || cliente.error ? null : totalLeDeben(vendedor.data, cliente.data);
  }

  // ── Tareas ──
  const tareas = fuentes ? calcularTareas(fuentes.input) : [];
  const tareasTop = await completarComprobantes(supabase, tareas.slice(0, 3));

  return {
    fechaLarga: formatFechaLarga(ahora),
    nombreMes: NOMBRES_MES[mes].toLowerCase(),
    stock: stockRes.error
      ? null
      : cuantoQueda(stockRes.data ?? [], enManosRes.error ? null : (enManosRes.data ?? [])),
    insumosBajos: fuentes ? insumosPorAcabarse(fuentes.insumos) : null,
    aceite:
      fuentes && !recetasRes.error && !tanqueRes.error
        ? aceiteDeInicio({
            tanque: tanqueRes.data ?? [],
            insumos: fuentes.insumos,
            productos: fuentes.stock,
            recetas: recetasRes.data ?? [],
          })
        : null,
    tareasTop,
    totalTareasBadge: fuentes?.completas ? contarTareasPendientes(tareas) : null,
    totalTareas: tareas.length,
    errorTareas: fuentes === null,
    avisoTareas: fuentes?.aviso ?? null,
    medioDeposito: destinoRes.error ? null : (destinoRes.data ?? DESTINO_EFECTIVO_DEFAULT),
    cuentaTotalCentavos: cuentaRes.error ? null : (cuentaRes.data?.total_centavos ?? null),
    enManosCentavos: fuentes ? resumirPlataEnManos(fuentes.plataEnManos).totalCentavos : null,
    leDebenCentavos,
  };
}

/**
 * Ganancia del mes de Inicio: `v_margen_ventas` (acotado a mes actual +
 * anterior — es lo único que necesita la comparación "+X% vs mes anterior")
 * y los gastos con categoría, con la misma función que `/ganancia` › "Este
 * mes". Se lee UNA vez por carga. `null` si cualquiera de las dos lecturas
 * falla (se muestra "—"). Nunca rechaza: la página la lanza sin
 * esperar y la consume dentro de `<Suspense>`.
 */
export async function cargarGananciaInicio(
  supabase: SupabaseClient<Database>,
): Promise<GananciaInicio | null> {
  try {
    const { anio, mes } = partesFechaHoraArgentina(new Date());
    const desdeMargen = inicioMesAnterior(anio, mes);
    const [margenRes, gastosRes] = await Promise.all([
      listarMargenVentas(supabase, desdeMargen),
      listarGastosConCategoria(supabase, desdeMargen),
    ]);
    if (margenRes.error || gastosRes.error) return null;
    const filasMargen = mapearFilasMargenVentas(margenRes.data);
    const gastos = filtrarGastosOperativos(gastosRes.data);
    const esteMes = gananciaAnanjaDelPeriodo(filasMargen, gastos, "mes", periodoDeMes(anio, mes));
    const mesAnterior = gananciaAnanjaDelPeriodo(filasMargen, gastos, "mes", periodoMesAnterior(anio, mes));
    return {
      centavos: esteMes.gananciaAnanjaCentavos,
      algunCostoCargado: esteMes.algunCostoCargado,
      variacionPct: variacionPorcentual(esteMes.gananciaAnanjaCentavos, mesAnterior.gananciaAnanjaCentavos),
      nombreMesAnterior: NOMBRES_MES[mes === 0 ? 11 : mes - 1],
    };
  } catch (error) {
    console.error("cargarGananciaInicio", error);
    return null;
  }
}
