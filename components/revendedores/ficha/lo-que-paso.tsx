"use client";

import Link from "next/link";
import { Fragment, useEffect, useState, type ReactNode } from "react";

import { EliminarMovimientoAccion } from "@/components/caja/eliminar-movimiento-accion";
import { LineaDestinoPago } from "@/components/pagos/linea-destino-pago";
import { EliminarVentaButton } from "@/components/mi/eliminar-venta-button";
import { CargarPrecioVenta } from "@/components/revendedores/cargar-precio-venta";
import { LoteLink } from "@/components/revendedores/ficha/lote-link";
import type { VariantePastilla } from "@/components/ui/pastilla";
import { ListaRenglones, RenglonMovimiento, type EstadoAngosto, type TonoIcono } from "@/components/ui/renglon-movimiento";
import { Tarjeta } from "@/components/ui/tarjeta";
import { LinkBoton } from "@/components/ui/link-boton";
import { MEDIO_PAGO_LABELS } from "@/lib/dominio/caja";
import type { OpcionEliminarRendicion } from "@/lib/dominio/eliminar-movimientos";
import {
  sufijoLotesDeVenta,
  type MovimientoEntrega,
  type MovimientoVenta,
} from "@/lib/dominio/movimientos-revendedor";
import { botellasDeMovimiento, textoBotellas, type ItemLineaDeTiempo } from "@/lib/dominio/personas";
import { ESTADO_PAGO_LABELS, ESTADO_PAGO_VARIANTE, type MovimientoPago } from "@/lib/dominio/pagos-revendedor";
import { decidirEdicionVentaRevendedor } from "@/lib/dominio/ventas-revendedor";
import { etiquetaEntregaAutomatica } from "@/lib/dominio/venta-directa";
import { EVENTO_MOSTRAR_TODOS_MOVIMIENTOS } from "@/lib/eventos-cliente";
import { formatFechaSinAnio } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";
import { formatPresentacion, NEGOCIO } from "@/lib/negocio";

/** Cuántas líneas se ven de entrada antes de "Ver todo". */
export const LINEAS_VISIBLES = 10;

/** Ícono y color de cada tipo (los colores son los del tema). */
const ICONO: Record<"entrega" | "devolucion" | "venta" | "pago", { glifo: string; tono: TonoIcono }> = {
  entrega: { glifo: "↓", tono: "info" },
  devolucion: { glifo: "↩", tono: "warning" },
  venta: { glifo: "↗", tono: "success" },
  pago: { glifo: "$", tono: "neutro" },
};

type TipoRenglon = keyof typeof ICONO;

interface DatosRenglon {
  tipo: TipoRenglon;
  fecha: string;
  /** Frase del renglón ancho. */
  fraseAncha: string;
  /** Sufijo con el lote (solo ancho), p. ej. "Pedido del 3/11". */
  sufijoLote?: string;
  /** Frase del renglón angosto (lleva la cantidad adentro). */
  fraseAngosta: string;
  /** "+6" / "−3" (solo ancho). */
  botellas: string | null;
  plata: string | null;
  /** Lo mismo que `plata` sin ",00" cuando son pesos exactos (solo angosto). */
  plataAngosta: string | null;
  estadoAncho: { variante: VariantePastilla; texto: string } | null;
  estadoAngosto: EstadoAngosto;
}

/** Renglón de la ficha: traduce `DatosRenglon` al componente compartido. */
function Renglon({
  datos,
  id,
  children,
}: {
  datos: DatosRenglon;
  id?: string;
  children: ReactNode;
}) {
  return (
    <RenglonMovimiento
      id={id}
      icono={ICONO[datos.tipo]}
      fecha={datos.fecha}
      frase={datos.fraseAncha}
      fraseAngosta={datos.fraseAngosta}
      sufijo={datos.sufijoLote}
      cantidad={datos.botellas}
      monto={datos.plata}
      montoAngosto={datos.plataAngosta}
      estado={datos.estadoAncho}
      estadoAngosto={datos.estadoAngosto}
    >
      {children}
    </RenglonMovimiento>
  );
}

function datosPago(pago: MovimientoPago): DatosRenglon {
  const registrado = pago.origen === "rendicion";
  const estadoTexto = registrado ? "Registrado por un admin" : ESTADO_PAGO_LABELS[pago.estado];
  let angosto: EstadoAngosto;
  if (registrado) angosto = { tipo: "punto", texto: estadoTexto, clase: "bg-text-muted" };
  else if (pago.estado === "confirmado") angosto = { tipo: "punto", texto: estadoTexto, clase: "bg-secondary" };
  else if (pago.estado === "pendiente") angosto = { tipo: "palabra", texto: estadoTexto, clase: "text-info" };
  else angosto = { tipo: "palabra", texto: estadoTexto, clase: "text-accent" };
  const frase = `Pagó · ${MEDIO_PAGO_LABELS[pago.medioPago]}`;
  return {
    tipo: "pago",
    fecha: pago.fecha,
    fraseAncha: frase,
    fraseAngosta: frase,
    botellas: null,
    plata: formatCentavos(pago.montoCentavos),
    plataAngosta: formatCentavos(pago.montoCentavos, { sinCentavosCeros: true }),
    estadoAncho: { variante: registrado ? "neutra" : ESTADO_PAGO_VARIANTE[pago.estado], texto: estadoTexto },
    estadoAngosto: angosto,
  };
}

export function LineaPago({
  pago,
  eliminar,
}: {
  pago: MovimientoPago;
  /** Qué se puede hacer con la plata ya registrada de este pago (solo si está confirmado). */
  eliminar: OpcionEliminarRendicion | undefined;
}) {
  const datos = datosPago(pago);
  return (
    <Renglon datos={datos}>
      <p>
        <span className="font-semibold text-text">Estado:</span> {datos.estadoAncho?.texto}
      </p>
      <LineaDestinoPago texto={pago.destinoTexto} rotulo="Se lo pagó a:" />
      {pago.estado === "rechazado" && pago.motivoRechazo && <p>Motivo: {pago.motivoRechazo}</p>}
      {pago.origen === "pago" && (
        <Link
          prefetch={false}
          href={`/tareas/pagos/${pago.id}`}
          className="inline-flex min-h-11 items-center self-start text-[15px] font-semibold text-primary hover:underline"
        >
          Ver pago
        </Link>
      )}
      {pago.rendicionId &&
        eliminar &&
        (eliminar.puede ? (
          <EliminarMovimientoAccion id={pago.rendicionId} accion={eliminar.accion} className="flex" />
        ) : (
          <p>{eliminar.motivo}</p>
        ))}
    </Renglon>
  );
}

function datosEntrega(m: MovimientoEntrega): DatosRenglon {
  const n = botellasDeMovimiento(m);
  const esEntrega = m.tipo === "entrega";
  return {
    tipo: esEntrega ? "entrega" : "devolucion",
    fecha: m.fecha,
    fraseAncha: esEntrega ? `Entrega de ${textoBotellas(n)}` : `Devolvió ${textoBotellas(n)}`,
    fraseAngosta: esEntrega ? `Entrega ${textoBotellas(n)}` : `Devolvió ${textoBotellas(n)}`,
    botellas: `${esEntrega ? "+" : "−"}${n}`,
    plata: null,
    plataAngosta: null,
    estadoAncho: null,
    estadoAngosto: null,
  };
}

function LineaEntrega({ m, nombrePorProducto }: { m: MovimientoEntrega; nombrePorProducto: Map<string, string> }) {
  return (
    <Renglon datos={datosEntrega(m)}>
      {m.automatica && <p>{etiquetaEntregaAutomatica(m.tipo, true)}</p>}
      {m.items.map((item, i) => {
        const producto = nombrePorProducto.get(item.productoId) ?? "?";
        return (
          <p key={i}>
            <span className="text-text">
              {item.cantidad} × {producto}
            </span>
            {item.loteId !== null && (
              <>
                {" · "}
                <LoteLink loteId={item.loteId} fecha={item.loteFecha} rotuloSinFecha="Pedido sin fecha" />
              </>
            )}
            {item.costoCentavos !== null && (
              <>
                {" · "}le cobrás {formatCentavos(item.costoCentavos)} c/u
                {item.costoLoteCentavos !== null &&
                  ` · costo ${NEGOCIO.nombre} ${formatCentavos(item.costoLoteCentavos)}`}
              </>
            )}
          </p>
        );
      })}
    </Renglon>
  );
}

function LineaVenta({
  m,
  vendedorId,
  gruposConRendicion,
  nombrePorProducto,
  presentacionPorProducto,
  fechaPorLote,
  primerGrupoSinPrecio,
}: {
  m: MovimientoVenta;
  vendedorId: string;
  gruposConRendicion: string[];
  nombrePorProducto: Map<string, string>;
  presentacionPorProducto: Map<string, number | null>;
  fechaPorLote: Map<string, string>;
  primerGrupoSinPrecio: string | null;
}) {
  // Ficha de admin: la RPC deja editar cualquier venta salvo la que ya generó una rendición.
  const edicion = decidirEdicionVentaRevendedor({
    esAdmin: true,
    miVendedorId: "",
    vendedorId,
    registradaPor: null,
    conRendicion: gruposConRendicion.includes(m.grupoId),
  });
  const nombre = nombrePorProducto.get(m.productoId) ?? "?";
  const ml = presentacionPorProducto.get(m.productoId) ?? null;
  const rotular = (loteId: string) => {
    const fecha = fechaPorLote.get(loteId);
    return fecha ? `Pedido del ${formatFechaSinAnio(fecha)}` : "Pedido sin fecha";
  };
  const sinPrecio = m.precioVentaCentavos === null;
  const datos: DatosRenglon = {
    tipo: "venta",
    fecha: m.fecha,
    fraseAncha: `Vendió ${m.cantidad} × ${nombre}`,
    sufijoLote: sufijoLotesDeVenta(m.lotes, rotular) || undefined,
    fraseAngosta: `Vendió ${m.cantidad} · ${ml === null ? nombre : formatPresentacion(ml)}`,
    botellas: `−${m.cantidad}`,
    plata: sinPrecio ? null : formatCentavos(m.precioVentaCentavos! * m.cantidad),
    plataAngosta: sinPrecio ? null : formatCentavos(m.precioVentaCentavos! * m.cantidad, { sinCentavosCeros: true }),
    estadoAncho: sinPrecio ? { variante: "aviso", texto: "Sin precio" } : null,
    estadoAngosto: sinPrecio ? { tipo: "palabra", texto: "Sin precio", clase: "text-warning" } : null,
  };
  const detalleMedio = [m.medioPago ? MEDIO_PAGO_LABELS[m.medioPago] : null, m.cargadaPorAdmin ? "Cargada por un admin" : null]
    .filter(Boolean)
    .join(" · ");
  return (
    <Renglon
      datos={datos}
      id={m.primeroDelGrupo && m.grupoId === primerGrupoSinPrecio ? "sin-precio" : undefined}
    >
      {detalleMedio && <p>{detalleMedio}</p>}
      {!sinPrecio && <p>{formatCentavos(m.precioVentaCentavos!)} c/u</p>}
      <p>
        {m.lotes.map((l, i) => (
          <Fragment key={l.loteId ?? "sin-pedido"}>
            {i > 0 && ", "}
            {l.cantidad} {l.loteId === null ? "" : "del "}
            {l.loteId === null ? (
              <span>sin pedido</span>
            ) : (
              <LoteLink loteId={l.loteId} fecha={fechaPorLote.get(l.loteId) ?? null} rotuloSinFecha="Pedido sin fecha" />
            )}
          </Fragment>
        ))}
      </p>
      {m.primeroDelGrupo && (
        <>
          {sinPrecio && <CargarPrecioVenta grupoId={m.grupoId} persona="ella" pideMedio={m.medioPago === null} />}
          <div className="flex flex-wrap items-center gap-x-4">
            {edicion.puede && (
              <LinkBoton
                href={`/revendedores/${vendedorId}/ventas/${m.id}/editar`}
                prefetch={false}
                className="inline-flex min-h-11 items-center text-[15px] font-semibold text-primary hover:underline"
              >
                Editar
              </LinkBoton>
            )}
            <EliminarVentaButton ventaId={m.id} redirectHref={null} />
          </div>
          {!edicion.puede && <p>{edicion.motivo}</p>}
        </>
      )}
    </Renglon>
  );
}

/**
 * Tarjeta "Lo que pasó" de la ficha (`/revendedores/[id]`): una sola línea
 * de tiempo con entregas, devoluciones, ventas y pagos (mezclados por
 * `armarLineaDeTiempo`), un movimiento por renglón. Tocar el renglón abre su
 * detalle (`<details>`): ahí viven el lote, el formulario de precio
 * (`CargarPrecioVenta`) y las acciones. La primera venta sin precio lleva
 * `id="sin-precio"` en su `<details>`: es el ancla de "Cargar precios" del
 * resumen de ganancia (`IrAPrecioPendiente`, que lo abre y enfoca el input).
 *
 * `items` llega COMPLETO — acá se ven los últimos `LINEAS_VISIBLES` y "Ver
 * todo" despliega el resto. Si el ancla cae afuera, `IrAPrecioPendiente`
 * dispara `EVENTO_MOSTRAR_TODOS_MOVIMIENTOS`, que este componente escucha
 * para expandirse antes de que se reintente el scroll.
 */
export function LoQuePasoFicha({
  vendedorId,
  gruposConRendicion,
  items,
  nombrePorProducto,
  presentacionPorProducto,
  fechaPorLote,
  primerGrupoSinPrecio,
  eliminarRendicion,
}: {
  /** Id de la revendedora de la ficha (para el link a editar una venta). */
  vendedorId: string;
  /** `grupo_id` de ventas que tienen una rendición ligada: la RPC no las deja editar. */
  gruposConRendicion: string[];
  items: ItemLineaDeTiempo[];
  nombrePorProducto: Map<string, string>;
  /** Presentación (ml) por producto, para la frase corta ("Vendió 3 · 500 ml"). */
  presentacionPorProducto: Map<string, number | null>;
  /** Fecha de cada lote (id → "yyyy-mm-dd"), para rotular "Pedido del D/M". */
  fechaPorLote: Map<string, string>;
  primerGrupoSinPrecio: string | null;
  /** Por id de rendición: si se puede eliminar ese pago registrado (0092) o dónde se corrige. */
  eliminarRendicion: Record<string, OpcionEliminarRendicion>;
}) {
  const [expandido, setExpandido] = useState(false);

  useEffect(() => {
    function mostrarTodos() {
      setExpandido(true);
    }
    window.addEventListener(EVENTO_MOSTRAR_TODOS_MOVIMIENTOS, mostrarTodos);
    return () => window.removeEventListener(EVENTO_MOSTRAR_TODOS_MOVIMIENTOS, mostrarTodos);
  }, []);

  const visibles = expandido ? items : items.slice(0, LINEAS_VISIBLES);
  const ocultos = items.length - visibles.length;

  return (
    <Tarjeta como="section" aria-labelledby="ficha-paso" className="flex flex-col gap-1">
      <h2 id="ficha-paso" className="text-[20px] leading-tight font-semibold text-text">
        Lo que pasó
      </h2>
      {items.length === 0 ? (
        <p className="py-2 text-[16px] text-text-muted">Todavía no hay movimientos.</p>
      ) : (
        <ListaRenglones>
          {visibles.map((it) => {
            if (it.clase === "pago")
              return (
                <LineaPago
                  key={`pago-${it.pago.id}`}
                  pago={it.pago}
                  eliminar={it.pago.rendicionId ? eliminarRendicion[it.pago.rendicionId] : undefined}
                />
              );
            const m = it.movimiento;
            if (m.tipo === "venta") {
              return (
                <LineaVenta
                  key={`venta-${m.grupoId}-${m.productoId}`}
                  m={m}
                  vendedorId={vendedorId}
                  gruposConRendicion={gruposConRendicion}
                  nombrePorProducto={nombrePorProducto}
                  presentacionPorProducto={presentacionPorProducto}
                  fechaPorLote={fechaPorLote}
                  primerGrupoSinPrecio={primerGrupoSinPrecio}
                />
              );
            }
            return <LineaEntrega key={`entrega-${m.id}`} m={m} nombrePorProducto={nombrePorProducto} />;
          })}
        </ListaRenglones>
      )}
      {ocultos > 0 && (
        <button
          type="button"
          onClick={() => setExpandido(true)}
          className="inline-flex min-h-11 items-center self-start text-[15px] font-semibold text-primary hover:underline"
        >
          Ver todo ({ocultos} más)
        </button>
      )}
    </Tarjeta>
  );
}
