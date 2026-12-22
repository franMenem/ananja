import { AvisoPagoRechazado } from "@/components/mi/aviso-pago-rechazado";
import { CoordinadorHome } from "@/components/mi/coordinador-home";
import { MiInicioVista, type StockProductoMi } from "@/components/mi/inicio-vista";
import { listarMisRevendedoras } from "@/lib/coordinador";
import {
  leerStockCobradoConMargen,
  listarProductosPublicos,
  leerMiPlataEnMano,
  listarValorStockMi,
} from "@/lib/data/mi";
import { leerDeudaVendedor } from "@/lib/data/revendedores";
import { feriaAbiertaDe } from "@/lib/data/ferias";
import { accionFeriaInicio, type FeriaInicio } from "@/lib/dominio/feria-mi";
import { hoyISO } from "@/lib/fechas";
import {
  calcularDeudaConPendientes,
  historialPagos,
  pagoEstado,
  pagoRechazadoParaAvisar,
  ponerTextoDestino,
} from "@/lib/dominio/pagos-revendedor";
import { stockPorEntrega } from "@/lib/dominio/revendedor-stock";
import { pagoComoHistorial, rendicionComoHistorial, ventasComoFifo } from "@/lib/dominio/revendedores";
import {
  listarEntregaItemsFifo,
  listarPagosRevendedor,
  listarPreciosRevendedor,
  listarRendicionesRevendedor,
  listarStockRevendedor,
  listarVentasRevendedor,
  leerMiEncargado,
} from "@/lib/revendedores";
import { esCoordinador } from "@/lib/rol-vendedor";
import { sesionActual } from "@/lib/sesion-actual";
import { createClient } from "@/lib/supabase/server";

// Datos en vivo: el stock en poder, la deuda y los pagos cambian con cada
// entrega, venta o confirmación — nunca cachear (mismo criterio que /stock).
export const dynamic = "force-dynamic";

/**
 * `/mi` — inicio de la revendedora (o de un admin en su espacio de
 * revendedor): cuánto le debe a Ananja y cuánto informó sin confirmar, con
 * la acción principal "Pagar a {encargado}" / "Pagar a Ananja"; su stock
 * por tamaño y fecha de entrega (nunca de qué pedido salió) y cuánto le debe
 * por cada botella (0040_revendedores_pagos_precios.sql); sus últimos pagos y su
 * ganancia. Esta página solo junta los datos; cómo se ven (una columna en
 * mobile, dos en escritorio) está en `components/mi/inicio-vista.tsx`.
 */
export default async function MiPage() {
  const supabase = await createClient();

  const { vendedor: revendedor } = await sesionActual();

  // Un coordinador (0055_coordinador.sql) ve una pantalla completamente
  // distinta acá — sin stock propio, sin ventas: solo sus revendedoras.
  // `app/(mi)/layout.tsx` ya deja pasar a un coordinador con
  // `puedeUsarShellMi`, así que este chequeo tiene que ir ANTES de las
  // queries de revendedor (que no le corresponden).
  if (revendedor && esCoordinador(revendedor)) {
    const [{ data: revendedoras, error: errorRevendedoras }, productos, plata] = await Promise.all([
      listarMisRevendedoras(supabase, revendedor.id),
      listarProductosPublicos(supabase),
      // 0057_coordinador_plata_stock.sql: un coordinador ahora puede
      // consultar v_plata_en_manos, pero la vista ya filtra a SOLO su
      // propia fila — no hace falta (ni se puede) filtrar por id acá.
      leerMiPlataEnMano(supabase),
    ]);

    return (
      <CoordinadorHome
        vendedorId={revendedor.id}
        nombre={revendedor.nombre}
        revendedoras={revendedoras}
        errorRevendedoras={errorRevendedoras}
        errorProductos={productos.error}
        productos={productos.data.filter(
          (p): p is typeof p & { id: string; nombre: string } => Boolean(p.id && p.nombre),
        ).map((p) => ({ id: p.id, nombre: p.nombre, presentacionMl: p.presentacion_ml }))}
        plataEnManoCentavos={plata.error ? null : (plata.data ?? 0)}
      />
    );
  }

  // `app/(mi)/layout.tsx` ya garantiza `puedeRevender(revendedor)` antes
  // de renderizar esta página — `revendedor` nunca debería ser `null`
  // acá, pero se cubre igual (todo vacío) en vez de asumirlo con `!`.
  const vacio = Promise.resolve({ data: [], error: null });
  const sinDato = Promise.resolve({ data: null, error: null });
  // Cada lectura conserva su `error`: si falla, la vista muestra "—" o un
  // aviso en ese bloque, nunca $0, "Al día" ni "No tenés botellas".
  const [productos, stock, precios, items, ventas, pagos, rendiciones, deuda, valorStock, margen, encargado, feriaAbierta] =
    await Promise.all([
      listarProductosPublicos(supabase),
      revendedor ? listarStockRevendedor(supabase, revendedor.id) : vacio,
      revendedor ? listarPreciosRevendedor(supabase, revendedor.id) : vacio,
      revendedor ? listarEntregaItemsFifo(supabase, revendedor.id) : vacio,
      revendedor ? listarVentasRevendedor(supabase, revendedor.id) : vacio,
      revendedor ? listarPagosRevendedor(supabase, revendedor.id) : vacio,
      revendedor ? listarRendicionesRevendedor(supabase, revendedor.id) : vacio,
      // RLS de `v_deuda_vendedor` ya filtra a la fila propia para un
      // revendedor; el `.eq` explícito cubre al admin con espacio propio.
      revendedor ? leerDeudaVendedor(supabase, revendedor.id) : sinDato,
      // "Valor en poder" (0059_valor_stock_revendedor_costo_real.sql): acá,
      // a diferencia de la ficha de admin, se usa `valor_en_poder_centavos`
      // (lo que se le cobró A ELLA, no el costo real de Ananja) — es SU
      // deuda, al precio de quien se lo entregó.
      revendedor ? listarValorStockMi(supabase, revendedor.id) : vacio,
      // ¿Lo que tiene en poder se lo cobraron distinto de lo que cuesta
      // realmente? Solo el sí/no: el costo real ya no se le muestra a quien no
      // es admin (0074_fotos_costo_entrega_solo_admin.sql).
      revendedor
        ? leerStockCobradoConMargen(supabase, revendedor.id)
        : Promise.resolve({ data: false, error: null }),
      revendedor ? leerMiEncargado(supabase) : sinDato,
      // Feria abierta donde participa (0078).
      revendedor ? feriaAbiertaDe(supabase, revendedor.id) : sinDato,
    ]);

  const feriaData = feriaAbierta.data;
  const feria: FeriaInicio | null =
    feriaData && feriaData.participante
      ? {
          nombre: feriaData.feria.nombre,
          fecha: feriaData.feria.fecha,
          lugar: feriaData.feria.lugar,
          accion: accionFeriaInicio(feriaData.participante.estado, feriaData.feria.fecha, hoyISO()),
          llevadas: Number(feriaData.participante.entregadas ?? 0),
          vendidas: Number(feriaData.participante.vendidas ?? 0),
          devueltas: Number(feriaData.participante.devueltas ?? 0),
          degustadasCarga: Number(feriaData.participante.degustadas_carga ?? 0),
        }
      : null;

  // "Valor en poder" total y a quién se lo debe (0059): si lo que le
  // cobraron (valor_en_poder_centavos) es distinto de lo que cuesta
  // realmente (`margen`), quien se lo entregó le
  // cobra con margen — un coordinador, nunca un admin (que siempre cobra
  // al costo real) — así que corresponde el nombre de su encargado. Si
  // coinciden (no hay margen, o no tiene nada en poder todavía), sigue
  // siendo "Ananja" — mismo criterio que ya usa esta pantalla para "Le
  // debés a {encargado}" en la deuda de lo vendido.
  const valorEnPoderCentavos = valorStock.data.reduce((acc, f) => acc + (f.valor_en_poder_centavos ?? 0), 0);

  const stockPorProducto = new Map(stock.data.map((s) => [s.producto_id, s.en_poder ?? 0]));
  const precioManualPorProducto = new Map(precios.data.map((p) => [p.producto_id, p.precio_centavos]));
  const tramos = stockPorEntrega(items.data, ventasComoFifo(ventas.data)).filter((t) => t.quedan > 0);
  const deudaResumen = calcularDeudaConPendientes(
    deuda.data ?? 0,
    pagos.data.map((p) => ({ montoCentavos: p.monto_centavos, estado: pagoComoHistorial(p).estado })),
  );
  // A quién se lo dio: la revendedora solo conoce a su encargado actual
  // (RLS); cualquier otro destinatario figura como "Un encargado de Ananja".
  const movimientos = ponerTextoDestino(
    historialPagos(pagos.data.map(pagoComoHistorial), rendiciones.data.map(rendicionComoHistorial)),
    {
      nombrePorId: new Map(encargado.data ? [[encargado.data.id, encargado.data.nombre]] : []),
      contexto: "revendedora",
    },
  );

  // `v_productos_publicos` reporta columnas nullable (toda vista lo hace en
  // los tipos generados), pero `id` es la PK de `productos` — nunca es null
  // en la práctica. Filtrarlo acá deja el resto del componente sin `?`/`!`.
  const catalogo: StockProductoMi[] = productos.data
    .filter((p): p is typeof p & { id: string } => p.id !== null)
    .map((p) => {
      const precioManual = precioManualPorProducto.get(p.id) ?? null;
      return {
        id: p.id,
        nombre: p.nombre,
        enPoder: stockPorProducto.get(p.id) ?? 0,
        tramos: tramos
          .filter((t) => t.productoId === p.id)
          .map((t) => ({
            entregaItemId: t.entregaItemId,
            quedan: t.quedan,
            fecha: t.fecha,
            costoCentavos: t.costoAnanjaUnitarioCentavos ?? precioManual,
            sugeridoCentavos: t.precioSugeridoCentavos,
          })),
      };
    });

  // Aviso de pago rechazado: solo si todavía debe, se rechazó hace poco y
  // no hubo después otro pago ni una rendición (ver la función). Si no se
  // pudo leer alguna de las tres cosas, no se sabe si corresponde.
  const pagoRechazado = pagos.error || rendiciones.error || deuda.error ? null : pagoRechazadoParaAvisar(
    pagos.data.map((p) => ({
      estado: pagoEstado(p.estado),
      createdAt: p.created_at,
      resueltoEn: p.resuelto_en,
      montoCentavos: p.monto_centavos,
      fecha: p.fecha,
      motivoRechazo: p.motivo_rechazo,
    })),
    rendiciones.data.map((r) => ({ createdAt: r.created_at })),
    deudaResumen.debeCentavos,
    hoyISO(),
  );

  return (
    <>
    {pagoRechazado && (
      <AvisoPagoRechazado
        montoCentavos={pagoRechazado.montoCentavos}
        fecha={pagoRechazado.fecha}
        motivo={pagoRechazado.motivoRechazo}
      />
    )}
    <MiInicioVista
      nombre={revendedor?.nombre ?? null}
      debeCentavos={deudaResumen.debeCentavos}
      pendienteCentavos={deudaResumen.pendienteCentavos}
      encargadoNombre={encargado.data?.nombre ?? null}
      valorEnPoderCentavos={valorEnPoderCentavos}
      valorEnPoderDestino={margen.data ? (encargado.data?.nombre ?? null) : null}
      stock={catalogo}
      // Se suma de `v_stock_revendedor`, no del catálogo: vale aunque ese falle.
      totalBotellas={stock.data.reduce((acc, s) => acc + (s.en_poder ?? 0), 0)}
      errores={{
        productos: productos.error !== null,
        stock: stock.error !== null,
        precios: precios.error !== null,
        entregas: items.error !== null || ventas.error !== null,
        ventas: ventas.error !== null,
        pagos: pagos.error !== null,
        rendiciones: rendiciones.error !== null,
        deuda: deuda.error !== null,
        valorStock: valorStock.error !== null,
        margen: margen.error !== null,
        encargado: encargado.error !== null,
        feria: feriaAbierta.error !== null,
      }}
      feria={feria}
      movimientos={movimientos}
      ventas={ventas.data.map((v) => ({
        fecha: v.fecha,
        cantidad: v.cantidad,
        precioVentaCentavos: v.precio_venta_centavos,
        precioCostoCentavos: v.precio_costo_centavos,
      }))}
    />
    </>
  );
}
