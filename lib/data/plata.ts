/**
 * Lecturas de Plata — capa `lib/data` (convención en `lib/data/README.md`,
 * `lib/data/gastos.ts` es la referencia). Nada de JSX ni agregación acá: eso
 * vive en `app/(app)/plata/**` (UI) y `lib/dominio/movimientos-plata.ts`/
 * `lib/dominio/plata.ts` (funciones puras).
 */

import { FILTRO_ROLES_ENCARGADO } from "@/lib/rol-vendedor";

import type { SupabaseClient } from "@supabase/supabase-js";

import { MEDIO_PAGO_LABELS, type MedioPago } from "@/lib/dominio/caja";
import { describirCobro } from "@/lib/dominio/cobros";
import { type DeudaPendienteResumen, listarDeudasPendientes } from "@/lib/deudas";
import { describirPagoDeuda } from "@/lib/dominio/deudas";
import {
  describirDeposito,
  describirRendicion,
  esVentaPropia,
  detalleDeposito,
  montoEnCuenta,
  montoEnManos,
  textoDonde,
  type FilaMovimiento,
  type MedioCuenta,
} from "@/lib/dominio/movimientos-plata";
import { lugarEnPalabras, opcionEliminarRendicion } from "@/lib/dominio/eliminar-movimientos";
import { parsearViaRendicion } from "@/lib/dominio/plata";
import { agruparPedidosPorPagar, type PedidoPorPagar } from "@/lib/dominio/tareas";
import { insumoDeMovimientos, tituloGasto } from "@/lib/dominio/gastos";
import { compararPorFechaDesc } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";
import { leerTodasLasPaginas } from "@/lib/paginado";
import { getSignedUrls } from "@/lib/storage";
import { describirTransferencia } from "@/lib/dominio/transferencias";
import type { Database, Tables } from "@/lib/types";

export { itemsGenerales, PASO_MOVIMIENTOS, type FilaMovimiento } from "@/lib/dominio/movimientos-plata";

type Supa = SupabaseClient<Database>;

/** Saldo de cada caja (`v_saldos_caja`) — bloque oliva y desglose de
 * "En manos de" de `/plata`. */
export async function listarSaldosCaja(
  supabase: Supa,
): Promise<{ data: Tables<"v_saldos_caja">[]; error: string | null }> {
  const { data, error } = await supabase.from("v_saldos_caja").select("*");
  if (error) {
    console.error("listarSaldosCaja", error);
    return { data: [], error: "No se pudo cargar los saldos de caja." };
  }
  return { data: data ?? [], error: null };
}

/** Lectura de una sola fila: `error` distingue "no se pudo leer" de "no hay
 * fila" (`data: null`, `error: null`). */
export interface Leido<T> {
  data: T | null;
  error: string | null;
}

/** Cuenta Ananja (Mercado Pago + Banco, `v_cuenta_ananja`) — bloque oliva de
 * `/plata`. */
export async function leerCuentaAnanja(supabase: Supa): Promise<Leido<Tables<"v_cuenta_ananja">>> {
  const { data, error } = await supabase.from("v_cuenta_ananja").select("*").maybeSingle();
  if (error) {
    console.error("leerCuentaAnanja", error);
    return { data: null, error: "No se pudo cargar lo que hay en la cuenta." };
  }
  return { data: data ?? null, error: null };
}

/** Plata en manos de cada persona (`v_plata_en_manos`) — lista completa,
 * usada por `/plata` para armar "En manos de". */
export async function listarPlataEnManos(
  supabase: Supa,
): Promise<{ data: Tables<"v_plata_en_manos">[]; error: string | null }> {
  const { data, error } = await supabase.from("v_plata_en_manos").select("*");
  if (error) {
    console.error("listarPlataEnManos", error);
    return { data: [], error: "No se pudo cargar la plata en manos de cada persona." };
  }
  return { data: data ?? [], error: null };
}

/** Una fila de `v_plata_en_manos` por `tenedor_id` — detalle de
 * `/plata/en-manos/[id]`. */
export async function leerPersonaEnManos(
  supabase: Supa,
  tenedorId: string,
): Promise<Leido<Tables<"v_plata_en_manos">>> {
  const { data, error } = await supabase
    .from("v_plata_en_manos")
    .select("*")
    .eq("tenedor_id", tenedorId)
    .maybeSingle();
  if (error) {
    console.error("leerPersonaEnManos", error);
    return { data: null, error: "No se pudo cargar la plata en mano de esta persona." };
  }
  return { data: data ?? null, error: null };
}

/** Solo `tenedor_id`/`total_centavos` de `v_plata_en_manos` — precarga de
 * montos por persona en `/plata/depositar`. */
export async function listarMontosPlataEnManos(
  supabase: Supa,
): Promise<{ data: Pick<Tables<"v_plata_en_manos">, "tenedor_id" | "total_centavos">[]; error: string | null }> {
  const { data, error } = await supabase.from("v_plata_en_manos").select("tenedor_id, total_centavos");
  if (error) {
    console.error("listarMontosPlataEnManos", error);
    return { data: [], error: "No se pudo cargar la plata en manos de cada persona." };
  }
  return { data: data ?? [], error: null };
}

/** Deuda de cada revendedora (`v_deuda_vendedor`) — bloque "Le deben" de
 * `/plata`. */
export async function listarDeudaVendedor(
  supabase: Supa,
): Promise<{ data: Tables<"v_deuda_vendedor">[]; error: string | null }> {
  const { data, error } = await supabase.from("v_deuda_vendedor").select("*");
  if (error) {
    console.error("listarDeudaVendedor", error);
    return { data: [], error: "No se pudo cargar la deuda de las revendedoras." };
  }
  return { data: data ?? [], error: null };
}

/** Solo `deuda_centavos` de `v_deuda_cliente` — lo único que necesita
 * `resumirClientes` (`lib/dominio/inicio.ts`) para el bloque "Le deben" de
 * `/plata`. */
export async function listarDeudaClienteMontos(
  supabase: Supa,
): Promise<{ data: Pick<Tables<"v_deuda_cliente">, "deuda_centavos">[]; error: string | null }> {
  const { data, error } = await supabase.from("v_deuda_cliente").select("deuda_centavos");
  if (error) {
    console.error("listarDeudaClienteMontos", error);
    return { data: [], error: "No se pudo cargar la deuda de los clientes." };
  }
  return { data: data ?? [], error: null };
}

/** Saldo de una cuenta puntual (`v_saldos_caja.saldo_centavos`, Mercado Pago
 * o Banco) — cabecera de `/plata/cuenta/[medio]`. */
export async function leerSaldoCuentaMedio(
  supabase: Supa,
  medio: MedioCuenta,
): Promise<Leido<Pick<Tables<"v_saldos_caja">, "saldo_centavos">>> {
  const { data, error } = await supabase
    .from("v_saldos_caja")
    .select("saldo_centavos")
    .eq("medio_pago", medio)
    .maybeSingle();
  if (error) {
    console.error("leerSaldoCuentaMedio", error);
    return { data: null, error: "No se pudo cargar el saldo." };
  }
  return { data: data ?? null, error: null };
}

/** Saldo inicial de una caja (`cajas.saldo_inicial_centavos`) — dato fijo
 * mostrado bajo el saldo en `/plata/cuenta/[medio]`. */
export async function leerCajaSaldoInicial(
  supabase: Supa,
  medio: MedioCuenta,
): Promise<Leido<Pick<Tables<"cajas">, "saldo_inicial_centavos">>> {
  const { data, error } = await supabase
    .from("cajas")
    .select("saldo_inicial_centavos")
    .eq("medio_pago", medio)
    .maybeSingle();
  if (error) {
    console.error("leerCajaSaldoInicial", error);
    return { data: null, error: "No se pudo cargar el saldo inicial." };
  }
  return { data: data ?? null, error: null };
}

/** Admins y coordinadores activos (los que pueden tener plata en mano,
 * `registrar_deposito_cuenta`/`v_plata_en_manos` desde 0055), para elegir
 * "quién tenía la plata" en `/plata/depositar`. */
export async function listarTenedoresActivos(
  supabase: Supa,
): Promise<{ data: Pick<Tables<"vendedores">, "id" | "nombre">[]; error: string | null }> {
  const { data, error } = await supabase
    .from("vendedores")
    .select("id, nombre")
    .in("rol", FILTRO_ROLES_ENCARGADO)
    .eq("activo", true)
    .order("nombre");
  if (error) {
    console.error("listarTenedoresActivos", error);
    return { data: [], error: "No se pudo cargar la lista de personas." };
  }
  return { data: data ?? [], error: null };
}

/** Saldo restante de una deuda puntual (`v_saldo_deuda`) — cabecera de
 * `/plata/deudas/[id]/pago`. `null` si no existe o si falla. */
export async function obtenerSaldoDeuda(
  supabase: Supa,
  deudaId: string,
): Promise<Pick<
  Tables<"v_saldo_deuda">,
  "descripcion" | "moneda" | "restante_centavos" | "saldada_en"
> | null> {
  const { data, error } = await supabase
    .from("v_saldo_deuda")
    .select("descripcion, moneda, restante_centavos, saldada_en")
    .eq("deuda_id", deudaId)
    .maybeSingle();
  if (error) console.error("obtenerSaldoDeuda", error);
  return data ?? null;
}

/**
 * Medio configurado como destino de las transferencias de efectivo
 * (`cajas.destino_efectivo`). `data: null` sin error = ninguna fila lo tiene
 * marcado — el caller decide el fallback (`DESTINO_EFECTIVO_DEFAULT`,
 * `lib/dominio/transferencias.ts`).
 */
export async function leerDestinoEfectivo(supabase: Supa): Promise<Leido<MedioPago>> {
  const { data, error } = await supabase
    .from("cajas")
    .select("medio_pago")
    .eq("destino_efectivo", true)
    .maybeSingle();

  if (error) {
    console.error("leerDestinoEfectivo", error);
    return { data: null, error: "No se pudo leer la cuenta destino del efectivo." };
  }

  return { data: (data?.medio_pago as MedioPago | undefined) ?? null, error: null };
}

/** Como {@link leerDestinoEfectivo}, sin el error (Inicio y Tareas, que
 * preseleccionan la cuenta en "Pasar a la cuenta"). */
export async function obtenerDestinoEfectivo(supabase: Supa): Promise<MedioPago | null> {
  return (await leerDestinoEfectivo(supabase)).data;
}

/** Lo que Ananja debe, de las dos fuentes que arma este archivo para el
 * bloque "Lo que debe Ananja" de Inicio/Plata. */
export interface DeudaAnanja {
  pedidosPorPagar: PedidoPorPagar[];
  deudasNegocio: DeudaPendienteResumen[];
  /** No se pudieron leer los pedidos por pagar (no se sabe cuánto son). */
  errorPedidos: boolean;
  /** Se leyeron los saldos pero no su detalle por concepto (el monto está bien). */
  errorDetallePedidos: boolean;
  errorDeudas: boolean;
}

/**
 * Carga las dos fuentes de "lo que Ananja debe" — pedidos al proveedor por
 * pagar (`v_saldo_lote` + `v_saldo_lote_concepto`) y deudas del negocio
 * (`listarDeudasPendientes`, `lib/deudas.ts` — la misma fuente que ya usaba
 * el bloque "Deudas" de `/caja`) — para el bloque "Ananja debe" de `/plata`
 * (reemplaza a `/caja`). Inicio arma estas mismas listas por su cuenta,
 * dentro de `cargarFuentesTareas` (`lib/data/tareas.ts`, que también
 * calcula las Tareas) y no se toca en esta tanda.
 *
 * `pedidosPorPagar` usa acá las mismas consultas y filtros que
 * `cargarFuentesTareas`; `deudasNegocio` usa el mismo criterio
 * (`deudaSigueDebiendose`, `lib/dominio/deudas.ts`) aunque con otra
 * consulta (acá sin `fecha`, vía `listarDeudasPendientes`).
 *
 * Un error en cualquier fuente se loguea y se avisa en su bandera — no
 * tira abajo el resto del bloque.
 */
export async function leerDeudaAnanja(supabase: Supa): Promise<DeudaAnanja> {
  const [saldoLoteRes, saldoConceptoRes, productosRes, deudasNegocioRes] =
    await Promise.all([
      supabase.from("v_saldo_lote").select("lote_id, fecha, saldo_centavos").gt("saldo_centavos", 0),
      supabase
        .from("v_saldo_lote_concepto")
        .select("lote_id, concepto, producto_id, saldo_centavos")
        .gt("saldo_centavos", 0),
      supabase.from("productos").select("id, presentacion_ml"),
      listarDeudasPendientes(supabase),
    ]);

  if (saldoLoteRes.error) console.error("leerDeudaAnanja: saldoLote", saldoLoteRes.error);
  if (saldoConceptoRes.error) console.error("leerDeudaAnanja: saldoConcepto", saldoConceptoRes.error);
  if (productosRes.error) console.error("leerDeudaAnanja: productos", productosRes.error);

  const presentacionPorProducto = new Map<string, number | null>(
    (productosRes.data ?? []).map((p) => [p.id, p.presentacion_ml]),
  );

  const errorDetallePedidos = Boolean(saldoConceptoRes.error || productosRes.error);
  const pedidosPorPagar = agruparPedidosPorPagar(
    (saldoLoteRes.data ?? [])
      .filter((l) => l.lote_id && l.fecha)
      .map((l) => ({
        lote_id: l.lote_id as string,
        fecha: l.fecha as string,
        saldo_centavos: l.saldo_centavos ?? 0,
      })),
    (errorDetallePedidos ? [] : (saldoConceptoRes.data ?? []))
      .filter((c) => c.lote_id && c.concepto)
      .map((c) => ({
        lote_id: c.lote_id as string,
        concepto: c.concepto as string,
        producto_id: c.producto_id,
        saldo_centavos: c.saldo_centavos ?? 0,
      })),
    presentacionPorProducto,
  );

  return {
    pedidosPorPagar,
    deudasNegocio: deudasNegocioRes.data,
    errorPedidos: Boolean(saldoLoteRes.error),
    errorDetallePedidos,
    errorDeudas: Boolean(deudasNegocioRes.error),
  };
}

/** Qué movimientos traer:
 *  - `todo`: los últimos `limite` de cada tipo (lista general de /plata).
 *  - `cuenta`: los que tocan Mercado Pago o Banco (`limite` por tipo).
 *  - `manos`: TODOS los que tocan la plata en mano de esas personas.
 * En todos los casos la lista final pasa por las reglas puras de
 * `lib/dominio/movimientos-plata.ts`, así que reconcilia con el saldo que
 * muestra. */
export type FiltroMovimientos =
  | { tipo: "todo"; limite: number }
  | { tipo: "cuenta"; medio: MedioCuenta; limite: number }
  /** `personaIds: null` = las de TODAS las personas, sin firmar comprobantes:
   * para pedir la lista "en manos de" en paralelo con el resto de `/plata`
   * (todavía no se sabe quién tiene plata) y filtrar después en memoria con
   * `filtrarEnManosDe`. */
  | { tipo: "manos"; personaIds: string[] | null };

type Pagina<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/** Cuántos ids van en cada `.in(...)` — PostgREST los manda en la URL, y
 * una lista larga de uuids la pasa del largo permitido. */
const IDS_POR_CONSULTA = 100;

function enTandas(ids: string[]): string[][] {
  const tandas: string[][] = [];
  for (let i = 0; i < ids.length; i += IDS_POR_CONSULTA) tandas.push(ids.slice(i, i + IDS_POR_CONSULTA));
  return tandas;
}

/** Avisos de coordinadora (`depositos_informados`) detrás de los depósitos
 * dados, por `deposito_id`. Consulta aparte, no un embed implícito (en este
 * proyecto un embed ya se rompió por FKs duplicadas, PGRST201). */
type AvisoDeposito = { resueltoPor: string | null; imagenPath: string | null };

async function avisosPorDeposito(
  supabase: Supa,
  depositoIds: string[],
): Promise<{ avisos: Map<string, AvisoDeposito>; fallo: boolean }> {
  const avisos = new Map<string, AvisoDeposito>();
  let fallo = false;
  const lotes = enTandas(depositoIds);
  const respuestas = await Promise.all(
    lotes.map((ids) =>
      supabase.from("depositos_informados").select("deposito_id, imagen_path, resuelto_por").in("deposito_id", ids),
    ),
  );
  for (const { data, error } of respuestas) {
    if (error) {
      console.error("cargarMovimientosPlata: depositosInformados", error);
      fallo = true;
      continue;
    }
    for (const a of data ?? []) {
      if (a.deposito_id) avisos.set(a.deposito_id, { resueltoPor: a.resuelto_por, imagenPath: a.imagen_path });
    }
  }
  return { avisos, fallo };
}

/**
 * Pega el link firmado del comprobante a los depósitos de la lista FINAL
 * (ya recortada/filtrada): se firma solo lo que se va a mostrar, no todo lo
 * que se leyó. Si firmar falla, las filas quedan sin link y la pantalla
 * sigue andando.
 */
async function conComprobantes(
  supabase: Supa,
  filas: FilaMovimiento[],
  avisos: Map<string, AvisoDeposito>,
): Promise<FilaMovimiento[]> {
  const pathDe = (f: FilaMovimiento) => (f.mov.tipo === "deposito" ? (avisos.get(f.id)?.imagenPath ?? null) : null);
  const paths = [...new Set(filas.flatMap((f) => pathDe(f) ?? []))];
  if (paths.length === 0) return filas;

  let urls: Record<string, string | null> = {};
  try {
    urls = await getSignedUrls(paths, 3600, supabase);
  } catch (error) {
    console.error("cargarMovimientosPlata: comprobantes", error);
  }
  return filas.map((f) => {
    const path = pathDe(f);
    return path ? { ...f, comprobanteUrl: urls[path] ?? null } : f;
  });
}

type VendedoresPromise = PromiseLike<{ data: { id: string; nombre: string }[] | null; error: unknown }>;

/**
 * `/plata` llama esta función dos veces por request (lista general "todo" y
 * "en manos de" con `personaIds`) y las dos necesitan el mismo catálogo de
 * `vendedores` sin filtrar. `vendedoresPromise` deja pasar una consulta ya
 * en curso (ej. `listarVendedoresNombre`, `lib/data/catalogos.ts`) para no
 * repetirla — si no se pasa nada, se pide acá adentro como antes.
 */
export async function leerMovimientosPlata(
  supabase: Supa,
  filtro: FiltroMovimientos,
  vendedoresPromise?: VendedoresPromise,
): Promise<{ filas: FilaMovimiento[]; error: string | null }> {
  if (filtro.tipo === "manos" && filtro.personaIds?.length === 0) return { filas: [], error: null };
  // Cualquier lectura que falle deja la lista incompleta: firmar el link de un
  // comprobante no cuenta.
  let fallo = false;

  const leer = <T,>(pagina: (desde: number, hasta: number) => Pagina<T>) =>
    filtro.tipo === "manos"
      ? leerTodasLasPaginas(pagina)
      : Promise.resolve(pagina(0, filtro.limite - 1)).then((r) => ({
          data: r.data ?? [],
          error: r.error,
        }));

  const medio: MedioPago | null =
    filtro.tipo === "cuenta" ? filtro.medio : filtro.tipo === "manos" ? "efectivo" : null;
  const personas = filtro.tipo === "manos" ? filtro.personaIds : null;
  const todasLasManos = filtro.tipo === "manos" && filtro.personaIds === null;

  const [vendedores, comprobantes, cobros, gastos, pagosDeuda, ajustes, rendiciones, transferencias, depositos] =
    await Promise.all([
      vendedoresPromise ?? supabase.from("vendedores").select("id, nombre"),
      leer((desde, hasta) => {
        let q = supabase
          .from("comprobantes")
          .select("id, cobrado_centavos, medio_pago, fecha, created_at, vendedor_id")
          .gt("cobrado_centavos", 0);
        if (medio) q = q.eq("medio_pago", medio);
        if (personas) q = q.in("vendedor_id", personas);
        return q.order("created_at", { ascending: false }).order("id").range(desde, hasta);
      }),
      leer((desde, hasta) => {
        let q = supabase
          .from("cobros")
          .select("id, monto_centavos, medio_pago, fecha, created_at, vendedor_id, comprobantes(clientes(nombre))");
        if (medio) q = q.eq("medio_pago", medio);
        if (personas) q = q.in("vendedor_id", personas);
        return q.order("created_at", { ascending: false }).order("id").range(desde, hasta);
      }),
      leer((desde, hasta) => {
        let q = supabase
          .from("gastos")
          .select(
            "id, monto_centavos, medio_pago, fecha, created_at, vendedor_id, concepto_pago, categorias_gasto(nombre), productos(presentacion_ml), movimientos_insumo(insumos(nombre))",
          );
        if (medio) q = q.eq("medio_pago", medio);
        if (personas) q = q.in("vendedor_id", personas);
        return q.order("created_at", { ascending: false }).order("id").range(desde, hasta);
      }),
      leer((desde, hasta) => {
        let q = supabase
          .from("pagos_deuda")
          .select("id, monto_centavos, monto_caja_centavos, medio_pago, fecha, created_at, vendedor_id, deudas(descripcion, moneda)");
        if (medio) q = q.eq("medio_pago", medio);
        if (personas) q = q.in("vendedor_id", personas);
        return q.order("created_at", { ascending: false }).order("id").range(desde, hasta);
      }),
      leer((desde, hasta) => {
        let q = supabase
          .from("ajustes_caja")
          .select("id, monto_centavos, medio_pago, nota, fecha, created_at, vendedor_id");
        if (medio) q = q.eq("medio_pago", medio);
        if (personas) q = q.in("vendedor_id", personas);
        return q.order("created_at", { ascending: false }).order("id").range(desde, hasta);
      }),
      leer((desde, hasta) => {
        let q = supabase
          .from("rendiciones")
          .select("id, monto_centavos, medio_pago, via, fecha, created_at, nota, vendedor_id, tenedor_id, venta_grupo_id");
        if (filtro.tipo === "cuenta") {
          q = q.eq("medio_pago", filtro.medio).in("via", ["directo_cuenta", "cliente_directo"]);
        }
        if (personas) q = q.eq("via", "encargado").in("tenedor_id", personas);
        else if (todasLasManos) q = q.eq("via", "encargado");
        return q.order("created_at", { ascending: false }).order("id").range(desde, hasta);
      }),
      leer((desde, hasta) => {
        let q = supabase
          .from("transferencias_caja")
          .select("id, monto_centavos, origen, destino, fecha, created_at, nota, vendedor_id");
        if (medio) q = q.or(`origen.eq.${medio},destino.eq.${medio}`);
        if (personas) q = q.in("vendedor_id", personas);
        return q.order("created_at", { ascending: false }).order("id").range(desde, hasta);
      }),
      leer((desde, hasta) => {
        let q = supabase
          .from("depositos_cuenta")
          .select("id, monto_centavos, medio_pago, fecha, created_at, nota, tenedor_id, vendedor_id");
        if (filtro.tipo === "cuenta") q = q.eq("medio_pago", filtro.medio);
        if (personas) q = q.in("tenedor_id", personas);
        return q.order("created_at", { ascending: false }).order("id").range(desde, hasta);
      }),
    ]);

  for (const [nombre, res] of Object.entries({
    vendedores,
    comprobantes,
    cobros,
    gastos,
    pagosDeuda,
    ajustes,
    rendiciones,
    transferencias,
    depositos,
  })) {
    if (res.error) {
      console.error(`cargarMovimientosPlata: ${nombre}`, res.error);
      fallo = true;
    }
  }

  // Parte Ananja de cada rendición `via = 'encargado'` de esta tanda —
  // 0058_plata_coordinador_costo.sql, BLOCKER 2 de la revisión
  // adversarial: antes se mostraba `rendiciones.monto_centavos` crudo acá
  // (lo que le cobró SU encargado, con margen si es un coordinador), y la
  // suma de la lista no daba el total de `v_plata_en_manos` para un
  // coordinador con margen propio. Se pide por `rendicion_id` exacto (no
  // repitiendo los filtros/paginado de la query de arriba) para no
  // depender de que las dos consultas paginen en el mismo orden.
  const idsEncargado = rendiciones.data.filter((r) => r.via === "encargado").map((r) => r.id);
  const avisosPromise = avisosPorDeposito(
    supabase,
    depositos.data.map((d) => d.id),
  );
  const parteAnanjaPorId = new Map<string, number>();
  const partes = await Promise.all(
    enTandas(idsEncargado).map((ids) =>
      supabase.from("v_rendiciones_ananja").select("rendicion_id, monto_ananja_centavos").in("rendicion_id", ids),
    ),
  );
  for (const { data, error } of partes) {
    if (error) {
      console.error("cargarMovimientosPlata: rendicionesAnanja", error);
      fallo = true;
      continue;
    }
    for (const r of data ?? []) {
      if (r.rendicion_id && r.monto_ananja_centavos !== null) {
        parteAnanjaPorId.set(r.rendicion_id, r.monto_ananja_centavos);
      }
    }
  }

  const { avisos, fallo: falloAvisos } = await avisosPromise;
  fallo ||= falloAvisos;

  const nombrePorId = new Map((vendedores.data ?? []).map((v) => [v.id, v.nombre]));
  const nombreDe = (id: string | null) => (id ? (nombrePorId.get(id) ?? "—") : "—");
  const base = (tipo: string, r: { id: string; fecha: string; created_at: string }) => ({
    key: `${tipo}-${r.id}`,
    id: r.id,
    fecha: r.fecha,
    createdAt: r.created_at,
    href: null as string | null,
    ajuste: null as FilaMovimiento["ajuste"],
    deposito: null as FilaMovimiento["deposito"],
    comprobanteUrl: null as FilaMovimiento["comprobanteUrl"],
    eliminar: null as FilaMovimiento["eliminar"],
    corregirEn: null as FilaMovimiento["corregirEn"],
  });
  const unir = (...partes: (string | null | undefined)[]) =>
    partes.filter((p): p is string => Boolean(p && p.trim())).join(" · ") || null;

  const filas: Omit<FilaMovimiento, "donde">[] = [
    ...comprobantes.data.map((c) => ({
      ...base("comprobante", c),
      mov: {
        tipo: "comprobante" as const,
        medioPago: c.medio_pago,
        vendedorId: c.vendedor_id,
        montoCentavos: c.cobrado_centavos,
      },
      titulo: `Venta · ${MEDIO_PAGO_LABELS[c.medio_pago]}`,
      detalle: nombreDe(c.vendedor_id),
      href: `/comprobantes/${c.id}`,
      corregirEn: { texto: "Editar o eliminar en el detalle", href: `/comprobantes/${c.id}` },
    })),
    ...cobros.data.map((c) => ({
      ...base("cobro", c),
      mov: { tipo: "cobro" as const, medioPago: c.medio_pago, vendedorId: c.vendedor_id, montoCentavos: c.monto_centavos },
      titulo: `${describirCobro(c.comprobantes?.clientes?.nombre ?? "—")} · ${MEDIO_PAGO_LABELS[c.medio_pago]}`,
      detalle: nombreDe(c.vendedor_id),
      eliminar: {
        tipo: "cobro" as const,
        montoCentavos: c.monto_centavos,
        lugar: lugarEnPalabras(c.medio_pago, nombreDe(c.vendedor_id)),
      },
    })),
    ...gastos.data.map((g) => {
      const { titulo, categoria } = tituloGasto({
        categoriaNombre: g.categorias_gasto?.nombre,
        conceptoPago: g.concepto_pago,
        presentacionMl: g.productos?.presentacion_ml,
        insumoNombre: insumoDeMovimientos(g.movimientos_insumo),
      });
      return {
        ...base("gasto", g),
        mov: { tipo: "gasto" as const, medioPago: g.medio_pago, vendedorId: g.vendedor_id, montoCentavos: g.monto_centavos },
        titulo: `Gasto · ${titulo}`,
        detalle: unir(categoria, nombreDe(g.vendedor_id)),
        href: `/gastos/${g.id}`,
        corregirEn: { texto: "Editar o eliminar en el detalle", href: `/gastos/${g.id}` },
      };
    }),
    ...pagosDeuda.data.map((p) => ({
      ...base("pago_deuda", p),
      mov: {
        tipo: "pago_deuda" as const,
        medioPago: p.medio_pago,
        vendedorId: p.vendedor_id,
        montoCentavos: p.monto_caja_centavos,
      },
      titulo: describirPagoDeuda(p.deudas?.descripcion ?? "—"),
      detalle: nombreDe(p.vendedor_id),
      eliminar: {
        tipo: "pago_deuda" as const,
        moneda: (p.deudas?.moneda === "USD" ? "USD" : "ARS") as "USD" | "ARS",
        montoCentavos: p.monto_centavos,
        montoCajaCentavos: p.monto_caja_centavos,
        lugar: lugarEnPalabras(p.medio_pago, nombreDe(p.vendedor_id)),
      },
    })),
    ...ajustes.data.map((a) => ({
      ...base("ajuste", a),
      mov: { tipo: "ajuste" as const, medioPago: a.medio_pago, vendedorId: a.vendedor_id, montoCentavos: a.monto_centavos },
      titulo: `Corrección de saldo · ${MEDIO_PAGO_LABELS[a.medio_pago]}`,
      detalle: unir(a.nota, nombreDe(a.vendedor_id)),
      ajuste: { medioPago: a.medio_pago, nota: a.nota, montoCentavos: a.monto_centavos },
    })),
    ...rendiciones.data.map((r) => {
      const via = parsearViaRendicion(r.via);
      // Para `via = 'encargado'`, lo que mueve la plata en manos del
      // tenedor es la parte Ananja, no el rendido completo (0058) — con
      // fallback defensivo al crudo si por algo faltara en el mapa (no
      // debería pasar, `idsEncargado` sale de esta misma `rendiciones.data`).
      const montoAnanja = via === "encargado" ? (parteAnanjaPorId.get(r.id) ?? r.monto_centavos) : r.monto_centavos;
      // "Cobró $X" en chico cuando la parte Ananja es distinta de lo que
      // le cobró el encargado a su revendedora (coordinador con margen
      // propio) — su ganancia no se muestra, solo que cobró más.
      const notaCobrado =
        via === "encargado" && montoAnanja !== r.monto_centavos
          ? `cobró ${formatCentavos(r.monto_centavos)}`
          : null;
      const opcion = opcionEliminarRendicion({
        ventaGrupoId: r.venta_grupo_id,
        revendedora: nombreDe(r.vendedor_id),
        montoCentavos: r.monto_centavos,
        via,
        medioPago: r.medio_pago,
        tenedor: nombreDe(r.tenedor_id),
      });
      return {
        ...base("rendicion", r),
        mov: {
          tipo: "rendicion" as const,
          via,
          medioPago: r.medio_pago,
          tenedorId: r.tenedor_id,
          montoCentavos: montoAnanja,
          ventaPropia: esVentaPropia(r.vendedor_id, r.tenedor_id),
        },
        titulo: describirRendicion({
          via,
          medioPago: r.medio_pago,
          revendedora: nombreDe(r.vendedor_id),
          tenedor: nombreDe(r.tenedor_id),
          ventaPropia: esVentaPropia(r.vendedor_id, r.tenedor_id),
        }),
        detalle: unir(via === "encargado" ? notaCobrado : MEDIO_PAGO_LABELS[r.medio_pago], r.nota),
        ...(opcion.puede
          ? { eliminar: opcion.accion }
          : { corregirEn: { texto: opcion.motivo, href: `/revendedores/${r.vendedor_id}` } }),
      };
    }),
    ...transferencias.data.map((t) => ({
      ...base("transferencia", t),
      mov: {
        tipo: "transferencia" as const,
        origen: t.origen,
        destino: t.destino,
        vendedorId: t.vendedor_id,
        montoCentavos: t.monto_centavos,
      },
      titulo: describirTransferencia(t.origen, t.destino),
      detalle: unir(t.nota, nombreDe(t.vendedor_id)),
      eliminar: {
        tipo: "transferencia" as const,
        montoCentavos: t.monto_centavos,
        origenLugar: lugarEnPalabras(t.origen, nombreDe(t.vendedor_id)),
        destino: t.destino,
      },
    })),
    ...depositos.data.map((d) => ({
      ...base("deposito", d),
      mov: { tipo: "deposito" as const, medioPago: d.medio_pago, tenedorId: d.tenedor_id, montoCentavos: d.monto_centavos },
      titulo: `${describirDeposito(nombreDe(d.tenedor_id))} · ${MEDIO_PAGO_LABELS[d.medio_pago]}`,
      detalle: detalleDeposito({
        nota: d.nota,
        tenedorId: d.tenedor_id,
        autorId: d.vendedor_id,
        avisado: avisos.has(d.id),
        confirmoId: avisos.get(d.id)?.resueltoPor,
        nombreDe,
      }),
      deposito: { medioPago: d.medio_pago, montoCentavos: d.monto_centavos, tenedor: nombreDe(d.tenedor_id) },
    })),
  ];

  const conDonde: FilaMovimiento[] = filas.map((f) => ({ ...f, donde: textoDonde(f.mov, nombreDe) }));
  const propias =
    filtro.tipo === "cuenta"
      ? conDonde.filter((f) => montoEnCuenta(f.mov, filtro.medio) !== null)
      : filtro.tipo === "manos"
        ? personas === null
          ? conDonde
          : conDonde.filter((f) => personas.some((id) => montoEnManos(f.mov, id) !== null))
        : conDonde;

  const ordenadas = propias.sort(compararPorFechaDesc);
  const finales = filtro.tipo === "todo" ? ordenadas.slice(0, filtro.limite) : ordenadas;
  // Sin personas puntuales no hay comprobantes que mostrar (solo se usa
  // para calcular antigüedades): no se firma nada.
  return {
    filas: todasLasManos ? finales : await conComprobantes(supabase, finales, avisos),
    error: fallo ? "No se pudieron cargar todos los movimientos." : null,
  };
}

/** Solo las filas de {@link leerMovimientosPlata}. */
export async function cargarMovimientosPlata(
  supabase: Supa,
  filtro: FiltroMovimientos,
  vendedoresPromise?: VendedoresPromise,
): Promise<FilaMovimiento[]> {
  return (await leerMovimientosPlata(supabase, filtro, vendedoresPromise)).filas;
}

/** De la lista "en manos de" de TODAS las personas, deja solo lo que pasa
 * por la plata en mano de las `personaIds` dadas: el mismo criterio que
 * aplica `cargarMovimientosPlata` cuando se le pasan esas personas. */
export function filtrarEnManosDe(filas: FilaMovimiento[], personaIds: string[]): FilaMovimiento[] {
  return filas.filter((f) => personaIds.some((id) => montoEnManos(f.mov, id) !== null));
}
