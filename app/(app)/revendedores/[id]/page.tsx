import { BotellasAdeudadas } from "@/components/revendedores/botellas-adeudadas";
import { AccionesFicha } from "@/components/revendedores/ficha/acciones";
import { AjustesFicha } from "@/components/revendedores/ficha/ajustes";
import { CabeceraFicha } from "@/components/revendedores/ficha/cabecera";
import { EnPoderFicha, PreciosViejos } from "@/components/revendedores/ficha/en-poder";
import { FichaCoordinador } from "@/components/revendedores/ficha/ficha-coordinador";
import { HeroeRevendedora } from "@/components/revendedores/ficha/heroe";
import { LoQuePasoFicha } from "@/components/revendedores/ficha/lo-que-paso";
import { Plegado } from "@/components/revendedores/plegado";
import { Aviso } from "@/components/ui/aviso";
import { VolverLink } from "@/components/volver-link";
import { listarMisRevendedoras } from "@/lib/coordinador";
import { cargarBotellasAdeudadas, datosParaTablaPorLote, leerDatosBotellas } from "@/lib/data/botellas-adeudadas";
import {
  cargarEntregasDeVendedores,
  listarEncargadosPosibles,
  listarEntregaItemsDeVendedor,
  listarEntregasBorradasDeVendedor,
  listarEntregasDeVendedor,
  listarFechasDeLotes,
  listarProductos,
  listarRendicionesDeVendedor,
  listarVendedoresPorIds,
  listarVentasBorradasDeVendedor,
  listarValorStockDeVendedor,
  leerDeudaVendedor,
  leerPlataEnManoDeTenedor,
  leerVendedorPorId,
} from "@/lib/data/revendedores";
import { leerLotesConStock } from "@/lib/data/lotes";
import { ventasPorItem } from "@/lib/dominio/corregir-entrega";
import { armarEntregasBorradas } from "@/lib/dominio/entregas-borradas";
import { armarEntregasCoordinadora } from "@/lib/dominio/entregas-coordinador";
import { agruparVentasPropias } from "@/lib/dominio/venta-coordinador";
import {
  entregasComoMovimientos,
  fusionarMovimientos,
  primerGrupoSinPrecio,
  ventasComoMovimientos,
} from "@/lib/dominio/movimientos-revendedor";
import { opcionEliminarRendicion, type OpcionEliminarRendicion } from "@/lib/dominio/eliminar-movimientos";
import { parsearViaRendicion } from "@/lib/dominio/plata";
import { calcularDeudaConPendientes, historialPagos, ponerTextoDestino } from "@/lib/dominio/pagos-revendedor";
import { tablaEnManoDePersona } from "@/lib/dominio/ficha-botellas";
import { esUuid } from "@/lib/dominio/invitaciones";
import { armarLineaDeTiempo, botellasVendidasEnMes } from "@/lib/dominio/personas";
import { hoyISO } from "@/lib/fechas";
import { obtenerVersionVigente } from "@/lib/precios";
import { pagoComoHistorial, rendicionComoHistorial } from "@/lib/dominio/revendedores";
import {
  listarPagosRevendedor,
  listarPreciosRevendedor,
  listarStockRevendedor,
  listarVentasRevendedor,
  obtenerResumenRevendedor,
} from "@/lib/revendedores";
import { capitalizar, envase, formatPresentacion } from "@/lib/negocio";
import { createClient } from "@/lib/supabase/server";
import { agruparVentasBorradas } from "@/lib/dominio/ventas-revendedor";

export const dynamic = "force-dynamic";

/**
 * `/revendedores/[id]` — "¿cómo está X conmigo?" (rediseño "de 10 bloques a
 * 5", 2026-09-16): cabecera con la deuda, dos acciones, en poder, pagos, un
 * hilo único de movimientos y dos `<details>` al pie. Carga los datos y los
 * arma; cada bloque vive en `components/revendedores/ficha/*`.
 *
 * Un coordinador (0055/0057_coordinador_plata_stock.sql) no es una
 * revendedora — sin stock, sin ventas, sin deuda — así que después de
 * saber el rol la página se bifurca: acciones/en poder/pagos/movimientos/
 * ganancia no le corresponden (saldrían todos en 0, "números raros" que
 * no significan nada); en su lugar arma `FichaCoordinador` con sus
 * revendedoras a cargo y su plata en mano.
 *
 * Todas las fuentes (las de la ficha de revendedora Y las de la ficha de
 * coordinador) se piden en UNA sola tanda, antes de saber el rol: no hay
 * forma de saberlo sin traer primero la fila de `vendedores`, así que en
 * vez de esperarla sola y recién después pedir el resto (dos tandas
 * seriadas), se piden todas en paralelo y las que no corresponden al rol
 * final simplemente no se usan — más barato que una tanda extra.
 *
 * 2026-09-21: `/revendedores` (el listado) YA sabe el rol de cada fila
 * cuando arma el link — se lo pasa acá como pista, `?rol=coordinador`
 * (revendedor/admin no manda nada, que es el caso común). La pista es
 * SOLO una optimización: se valida siempre contra `revendedor.rol` de
 * esta misma tanda (fuente de verdad) y, si faltaba o era falsa, se pide
 * la tanda que realmente hace falta como segunda tanda — nunca se
 * confía en la pista sola. Así un coordinador (minoría, ver
 * `/revendedores`) no arrastra las ~14 consultas de la ficha de
 * revendedora que no va a usar, y viceversa si la pista fallara.
 */
export default async function RevendedorDetallePage({
  params,
  searchParams,
}: PageProps<"/revendedores/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const rolParam = Array.isArray(sp.rol) ? sp.rol[0] : sp.rol;
  const pistaCoordinador = rolParam === "coordinador";
  const supabase = await createClient();

  const cargarTandaCoordinador = async () => {
    const [
      { data: revendedoras, error: errorRevendedoras },
      plataEnMano,
      { data: productos, error: errorProductos },
      { data: ventasPropiasCrudas, error: errorVentasPropias },
      lotesDeposito,
    ] = await Promise.all([
      listarMisRevendedoras(supabase, id),
      leerPlataEnManoDeTenedor(supabase, id),
      listarProductos(supabase),
      // Lo que vendió ella misma (0073): sus propias filas de ventas_revendedor.
      listarVentasRevendedor(supabase, id),
      // Lotes con stock y costo para la hoja "Vendió ella".
      leerLotesConStock(supabase),
    ]);
    const { data: lotesVentasPropias } = await listarFechasDeLotes(
      supabase,
      ventasPropiasCrudas.flatMap((v) => (v.lote_id ? [v.lote_id] : [])),
    );

    // "Entregas a sus revendedoras": las de las revendedoras que HOY tiene a
    // cargo. Depende de saber quiénes son, así que va después; y los
    // nombres de quienes cargaron una entrega (un admin, que no está entre
    // las revendedoras) dependen de las entregas.
    // Las botellas que se le deben a Ananja (sus revendedoras + su plata)
    // se piden en paralelo; si fallan, el bloque dice "No se pudo calcular."
    // Sin la lista no se sabe quién es el equipo: ni entregas ni botellas
    // (con una lista vacía dirían "no hay").
    const [{ data: datosEntregas, error: errorEntregas }, botellas] = await Promise.all([
      cargarEntregasDeVendedores(
        supabase,
        (revendedoras ?? []).map((r) => r.id),
      ),
      revendedoras === null
        ? null
        : cargarBotellasAdeudadas(supabase, {
            tipo: "coordinadora",
            coordinadoraId: id,
            revendedoraIds: revendedoras.map((r) => r.id),
          }).catch((error) => {
            console.error("cargarBotellasAdeudadas", error);
            return null;
          }),
    ]);
    const nombrePorVendedor = new Map((revendedoras ?? []).map((r) => [r.id, r.nombre]));
    const idsSinNombre = [
      ...new Set(datosEntregas.entregas.map((e) => e.admin_id).filter((adminId) => !nombrePorVendedor.has(adminId))),
    ];
    const { data: quienes } = await listarVendedoresPorIds(supabase, idsSinNombre);
    for (const q of quienes) nombrePorVendedor.set(q.id, q.nombre);

    const entregas = errorEntregas || revendedoras === null
      ? null
      : armarEntregasCoordinadora({
          coordinadorId: id,
          entregas: datosEntregas.entregas,
          items: datosEntregas.items,
          nombrePorVendedor,
          nombrePorProducto: new Map(productos.map((p) => [p.id, p.nombre])),
          fechaPorLote: datosEntregas.fechaPorLote,
        });
    const ventasPropias = errorVentasPropias
      ? null
      : agruparVentasPropias(
          ventasPropiasCrudas.map((v) => ({
            id: v.id,
            grupo_id: v.grupo_id,
            fecha: v.fecha,
            created_at: v.created_at,
            producto_id: v.producto_id,
            lote_id: v.lote_id,
            cantidad: v.cantidad,
            precio_costo_centavos: v.precio_costo_centavos,
          })),
          new Map(productos.map((p) => [p.id, p.nombre])),
          new Map(lotesVentasPropias.map((l) => [l.id, l.fecha])),
        );
    return {
      revendedoras,
      avisoRevendedoras: errorRevendedoras,
      avisoProductos: errorProductos ? "No se pudieron cargar los nombres de los productos." : null,
      errorCargaVenta: errorProductos ?? lotesDeposito.error,
      plataEnMano: plataEnMano.error ? null : (plataEnMano.data ?? 0),
      entregas,
      botellas,
      ventasPropias,
      productos: productos.map((p) => ({ id: p.id, nombre: p.nombre })),
      lotesAdmin: lotesDeposito.data.map((l) => ({
        loteId: l.loteId,
        productoId: l.productoId,
        fecha: l.fecha,
        quedan: l.quedan,
        costoAnanjaCentavos: l.costoAnanjaCentavos,
      })),
    };
  };

  const cargarTandaRevendedora = async () => {
    // "Le debe a Ananja N botellas" y las columnas por pedido salen de la misma lectura.
    const alcance = { tipo: "revendedora", vendedorId: id } as const;
    const lecturaBotellas = leerDatosBotellas(supabase, alcance);
    const [
      productos,
      precios,
      stock,
      entregas,
      entregaItems,
      ventas,
      rendiciones,
      resumen,
      deuda,
      pagos,
      encargados,
      borradas,
      valorStock,
      vigente,
      botellas,
      datosBotellas,
      entregasBorradas,
    ] = await Promise.all([
      listarProductos(supabase),
      listarPreciosRevendedor(supabase, id),
      listarStockRevendedor(supabase, id),
      listarEntregasDeVendedor(supabase, id),
      listarEntregaItemsDeVendedor(supabase, id),
      listarVentasRevendedor(supabase, id),
      listarRendicionesDeVendedor(supabase, id),
      obtenerResumenRevendedor(supabase, id),
      // "Le debe a Ananja" (`supabase/migrations/0037_plata_en_manos.sql`):
      // la vista del sector Plata, leída directo.
      leerDeudaVendedor(supabase, id),
      listarPagosRevendedor(supabase, id),
      // Opciones de "Coordinador" (0055): admins Y coordinadores activos.
      listarEncargadosPosibles(supabase),
      // Ventas borradas (0045): foto de cada fila borrada, con quién y cuándo.
      listarVentasBorradasDeVendedor(supabase, id),
      // "Vale a costo" (`0059_valor_stock_revendedor_costo_real.sql`): el costo
      // REAL de Ananja, no el precio de un eventual coordinador.
      listarValorStockDeVendedor(supabase, id),
      obtenerVersionVigente(supabase).catch(() => null),
      cargarBotellasAdeudadas(supabase, alcance, lecturaBotellas).catch((error) => {
        console.error("cargarBotellasAdeudadas", error);
        return null;
      }),
      lecturaBotellas.catch((error) => {
        console.error("leerDatosBotellas", error);
        return null;
      }),
      // Entregas eliminadas o corregidas (0096).
      listarEntregasBorradasDeVendedor(supabase, id),
    ]);
    // Fecha de los lotes de esas entregas, para rotular "Pedido 15 oct" en
    // "Lo que pasó" (depende de los ítems, así que va después). También los
    // lotes de las ventas (ventas viejas con `lote_id` propio).
    const lotes = await listarFechasDeLotes(supabase, [
      ...new Set([
        ...entregaItems.data.flatMap((i) => (i.lote_id ? [i.lote_id] : [])),
        ...ventas.data.flatMap((v) => (v.lote_id ? [v.lote_id] : [])),
      ]),
    ]);
    return {
      productos,
      precios,
      stock,
      entregas,
      entregaItems,
      lotes,
      ventas,
      rendiciones,
      resumen,
      deuda,
      pagos,
      encargados,
      borradas,
      valorStock,
      vigente,
      botellas,
      datosBotellas,
      entregasBorradas,
    };
  };

  // Un id que no es un uuid no existe: ni se consulta.
  if (!esUuid(id)) return <FichaSinPersona mensaje="No encontramos esta revendedora." />;

  const [persona, tandaAdelantada] = await Promise.all([
    leerVendedorPorId(supabase, id),
    pistaCoordinador ? cargarTandaCoordinador() : cargarTandaRevendedora(),
  ]);

  if (persona.error) return <FichaSinPersona mensaje="No se pudo cargar la ficha." esError />;
  const revendedor = persona.data;
  if (!revendedor) return <FichaSinPersona mensaje="No encontramos esta revendedora." />;

  if (revendedor.rol === "coordinador") {
    // La pista acertó (mandó `?rol=coordinador`) → ya la tenemos. Si no
    // había pista o era de una revendedora, esta es la segunda tanda.
    const {
      revendedoras,
      avisoRevendedoras,
      avisoProductos,
      errorCargaVenta,
      plataEnMano,
      entregas,
      botellas,
      ventasPropias,
      productos,
      lotesAdmin,
    } = pistaCoordinador
      ? (tandaAdelantada as Awaited<ReturnType<typeof cargarTandaCoordinador>>)
      : await cargarTandaCoordinador();

    return (
      <div className="flex flex-col gap-6 pb-8">
        <VolverLink href="/revendedores" label="revendedoras" corto />

        <CabeceraFicha
          vendedorId={id}
          nombre={revendedor.nombre}
          rol={revendedor.rol}
          revende={revendedor.revende}
          mostrarEncargado={false}
          encargadoActualId={null}
          coordinadores={[]}
        />

        <FichaCoordinador
          coordinadorId={id}
          coordinadorNombre={revendedor.nombre}
          productos={productos}
          lotesAdmin={lotesAdmin}
          ventasPropias={ventasPropias}
          revendedoras={revendedoras}
          avisoRevendedoras={avisoRevendedoras}
          avisoProductos={avisoProductos}
          errorCargaVenta={errorCargaVenta}
          anioActual={hoyISO().slice(0, 4)}
          plataEnManoCentavos={plataEnMano}
          entregas={entregas}
          botellas={botellas}
        />

        <AjustesFicha
          vendedorId={id}
          nombre={revendedor.nombre}
          rol={revendedor.rol}
          revende={revendedor.revende}
          tomaDirecto={false}
        />
      </div>
    );
  }

  // Misma lógica que arriba, en espejo: si la pista era "coordinador" (y
  // esta persona no lo es), la tanda adelantada no sirve — segunda tanda.
  const {
    productos,
    precios,
    stock,
    entregas,
    entregaItems,
    lotes,
    ventas,
    rendiciones,
    resumen,
    deuda,
    pagos,
    encargados,
    borradas,
    valorStock,
    vigente,
    botellas,
    datosBotellas,
    entregasBorradas,
  } = pistaCoordinador
    ? await cargarTandaRevendedora()
    : (tandaAdelantada as Awaited<ReturnType<typeof cargarTandaRevendedora>>);

  const anioActual = hoyISO().slice(0, 4);
  const coordinadores = encargados.data;
  const fechaPorLote = new Map(lotes.data.map((l) => [l.id, l.fecha]));
  const catalogo = productos.data.map((p) => ({
    id: p.id,
    nombre: p.nombre,
    etiqueta: formatPresentacion(p.presentacion_ml),
  }));
  const preciosPorProducto = new Map(precios.data.map((p) => [p.producto_id, p.precio_centavos]));
  const stockPorProducto = stock.error
    ? null
    : new Map(stock.data.map((s) => [s.producto_id ?? "", s.en_poder ?? 0]));
  const valorAnanjaPorProducto = valorStock.error
    ? null
    : new Map(valorStock.data.map((v) => [v.producto_id ?? "", v.valor_en_poder_ananja_centavos ?? 0]));
  const mayoristaPorProducto = new Map(
    (vigente?.items ?? []).map((i) => [i.producto_id, i.precio_mayorista_centavos]),
  );
  // Admin con el espacio apagado: no tiene deuda en la base ni se le puede cargar nada.
  const espacioApagado = revendedor.rol === "admin" && !revendedor.revende;

  const historial = pagos.data.map(pagoComoHistorial);
  const pendienteCentavos = pagos.error
    ? null
    : calcularDeudaConPendientes(
        0,
        historial.map((p) => ({ montoCentavos: p.montoCentavos, estado: p.estado })),
      ).pendienteCentavos;
  const movimientosPagoSinTexto = historialPagos(historial, rendiciones.data.map(rendicionComoHistorial));
  // "Se lo pagó a: …" — nombre real por id (incluso de quien está dado de
  // baja: `coordinadores` solo trae activos, por eso no se usa).
  const idsDestino = [
    ...new Set(
      movimientosPagoSinTexto.flatMap((m) => (m.destino.tipo === "persona" ? [m.destino.personaId] : [])),
    ),
  ];
  const { data: destinatarios } = await listarVendedoresPorIds(supabase, idsDestino);
  const movimientosPago = ponerTextoDestino(movimientosPagoSinTexto, {
    nombrePorId: new Map((destinatarios ?? []).map((d) => [d.id, d.nombre])),
    contexto: "admin",
  });

  // Entregas + devoluciones y ventas (agrupadas por `grupo_id`), fusionadas en
  // un solo hilo. Va COMPLETO: `LoQuePasoFicha` esconde lo que pasa de
  // `LINEAS_VISIBLES`, así "Cargar precios" encuentra una venta vieja.
  const movimientos = fusionarMovimientos(
    entregasComoMovimientos(
      entregas.data,
      entregaItems.data,
      fechaPorLote,
      ventas.error ? null : ventasPorItem(ventas.data),
    ),
    ventasComoMovimientos(ventas.data, new Map(entregaItems.data.map((i) => [i.id, i.lote_id]))),
    Number.POSITIVE_INFINITY,
  );

  // Ventas borradas (0045 § 1). La borró un admin o ella misma; los nombres
  // se piden aparte (la tabla no tiene FKs, a propósito).
  const ventasBorradas = borradas.error ? null : agruparVentasBorradas(borradas.data);
  const idsBorradores = [
    ...new Set([
      ...(ventasBorradas ?? []).flatMap((v) => (v.borradaPor ? [v.borradaPor] : [])),
      ...entregasBorradas.data.flatMap((e) => (e.borrada_por ? [e.borrada_por] : [])),
    ]),
  ];
  const { data: borradores } = await listarVendedoresPorIds(supabase, idsBorradores);
  const nombreBorrador = new Map((borradores ?? []).map((b) => [b.id, b.nombre]));

  // Qué se puede eliminar de cada pago ya registrado (0092), por id de rendición.
  const nombreEncargado = (tenedorId: string | null) =>
    coordinadores.find((c) => c.id === tenedorId)?.nombre ?? "su encargado";
  const eliminarRendicion: Record<string, OpcionEliminarRendicion> = Object.fromEntries(
    rendiciones.data.map((r) => [
      r.id,
      opcionEliminarRendicion({
        ventaGrupoId: r.venta_grupo_id,
        revendedora: revendedor.nombre,
        montoCentavos: r.monto_centavos,
        via: parsearViaRendicion(r.via),
        medioPago: r.medio_pago,
        tenedor: nombreEncargado(r.tenedor_id),
      }),
    ]),
  );
  // Con encargado asignado pero sin su nombre (lectura fallida o dado de baja)
  // no se nombra a nadie: "Ananja" solo si de verdad no tiene encargado.
  const encargadoNombre = coordinadores.find((c) => c.id === revendedor.encargado_id)?.nombre ?? null;
  const encargadoIlegible = Boolean(encargados.error) || (revendedor.encargado_id !== null && !encargadoNombre);

  // "Lo que tiene en la mano".
  const enManos = datosBotellas
    ? datosParaTablaPorLote(datosBotellas).enManos.filter((f) => f.vendedorId === id)
    : null;
  const tablaEnMano = tablaEnManoDePersona({
    productos: catalogo,
    stock: stockPorProducto,
    enManos,
    lotes: datosBotellas?.lotes ?? [],
    valor: valorAnanjaPorProducto,
  });
  if (productos.error) tablaEnMano.totalTiene = tablaEnMano.totalValeCentavos = null;
  const avisosEnMano = [
    stock.error && "No se pudo cargar lo que tiene.",
    productos.error && "No se pudieron cargar los tamaños.",
    !datosBotellas && "No se pudo cargar de qué pedido son.",
    valorStock.error && "No se pudo cargar lo que vale.",
  ].filter((a): a is string => Boolean(a));

  // "Precio para entregas viejas".
  const conPrecio = productos.data.flatMap((p) => {
    const enPoder = stockPorProducto?.get(p.id) ?? 0;
    if (enPoder <= 0) return [];
    return [
      {
        id: p.id,
        nombre: p.nombre,
        enPoder,
        precioActualCentavos: preciosPorProducto.get(p.id) ?? null,
        precioMayoristaCentavos: mayoristaPorProducto.get(p.id) ?? null,
        valorEnPoderCentavos: valorAnanjaPorProducto?.get(p.id) ?? null,
      },
    ];
  });
  const avisoPrecios = precios.error
    ? "No se pudieron cargar los precios."
    : stock.error || productos.error
      ? "No se pudo cargar lo que tiene."
      : null;

  const hayAdeudadas =
    botellas === null || botellas.total > 0 || botellas.coordinadoras.some((c) => c.sinBotellaCentavos !== 0);

  return (
    <div className="flex flex-col gap-4 pb-8">
      <VolverLink href="/revendedores" label="revendedoras" corto />

      <CabeceraFicha
        vendedorId={id}
        nombre={revendedor.nombre}
        rol={revendedor.rol}
        revende={revendedor.revende}
        mostrarEncargado
        encargadoActualId={revendedor.encargado_id}
        coordinadores={coordinadores}
        encargadoIlegible={Boolean(encargados.error)}
      />
      {encargados.error && <Aviso role="alert">No se pudo cargar el encargado.</Aviso>}

      {!espacioApagado && <AccionesFicha vendedorId={id} />}

      <EnPoderFicha tabla={tablaEnMano} anioActual={anioActual} avisos={avisosEnMano} />

      <LoQuePasoFicha
        vendedorId={id}
        nombre={revendedor.nombre}
        gruposConRendicion={rendiciones.data.flatMap((r) => (r.venta_grupo_id ? [r.venta_grupo_id] : []))}
        items={armarLineaDeTiempo(movimientos, movimientosPago)}
        productos={catalogo}
        fechaPorLote={fechaPorLote}
        primerGrupoSinPrecio={primerGrupoSinPrecio(movimientos)}
        eliminarRendicion={eliminarRendicion}
        tiene={productos.error ? null : stockPorProducto}
        anioActual={anioActual}
        fechasIlegibles={Boolean(lotes.error)}
        itemsIlegibles={Boolean(entregaItems.error)}
        incompleto={Boolean(
          entregas.error || entregaItems.error || ventas.error || rendiciones.error || pagos.error,
        )}
      />

      {!espacioApagado && (resumen.error || deuda.error) && (
        <Aviso role="alert">No se pudo cargar la plata.</Aviso>
      )}
      <HeroeRevendedora
        debeCentavos={deuda.data}
        pendienteCentavos={pendienteCentavos}
        rendidoCentavos={resumen.error ? null : (resumen.data?.rendido_centavos ?? 0)}
        encargadoNombre={encargadoNombre}
        encargadoIlegible={encargadoIlegible}
        vendidasEnElMes={ventas.error ? null : botellasVendidasEnMes(ventas.data, hoyISO())}
        espacioApagado={espacioApagado}
      />

      {(avisoPrecios !== null || conPrecio.length > 0) && (
        <Plegado titulo="Precio para entregas viejas" conTarjeta>
          <PreciosViejos vendedorId={id} productos={conPrecio} aviso={avisoPrecios} />
        </Plegado>
      )}

      {hayAdeudadas && (
        <Plegado titulo={`${capitalizar(envase(2))} adeudadas`}>
          <BotellasAdeudadas resumen={botellas} variante="revendedora" />
        </Plegado>
      )}

      <AjustesFicha
        vendedorId={id}
        nombre={revendedor.nombre}
        rol={revendedor.rol}
        revende={revendedor.revende}
        tomaDirecto={revendedor.toma_directo}
        ventasGanancia={
          ventas.error
            ? null
            : ventas.data.map((v) => ({
                fecha: v.fecha,
                cantidad: v.cantidad,
                precioVentaCentavos: v.precio_venta_centavos,
                precioCostoCentavos: v.precio_costo_centavos,
              }))
        }
        ventasBorradas={ventasBorradas}
        entregasBorradas={
          entregasBorradas.error
            ? null
            : armarEntregasBorradas(entregasBorradas.data, {
                nombrePorProducto: new Map(productos.data.map((p) => [p.id, p.nombre])),
                nombrePorVendedor: nombreBorrador,
                hoy: hoyISO(),
              })
        }
        nombrePorProducto={new Map(catalogo.map((p) => [p.id, p.nombre]))}
        nombreBorrador={nombreBorrador}
      />
    </div>
  );
}

/** La ficha cuando no hay a quién mostrar. */
function FichaSinPersona({ mensaje, esError = false }: { mensaje: string; esError?: boolean }) {
  return (
    <div className="flex flex-col gap-6 pb-8">
      <VolverLink href="/revendedores" label="revendedoras" corto />
      {esError ? (
        <Aviso role="alert">{mensaje}</Aviso>
      ) : (
        <p className="text-[16px] text-text-muted">{mensaje}</p>
      )}
    </div>
  );
}
