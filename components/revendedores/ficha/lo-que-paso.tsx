"use client";

import Link from "next/link";
import { Fragment, useEffect, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";

import { EliminarMovimientoAccion } from "@/components/caja/eliminar-movimiento-accion";
import { LineaDestinoPago } from "@/components/pagos/linea-destino-pago";
import { EliminarVentaButton } from "@/components/mi/eliminar-venta-button";
import { CargarPrecioVenta } from "@/components/revendedores/cargar-precio-venta";
import { EliminarEntregaAccion } from "@/components/revendedores/eliminar-entrega-accion";
import { LoteLink } from "@/components/revendedores/ficha/lote-link";
import { Aviso } from "@/components/ui/aviso";
import { LinkBoton } from "@/components/ui/link-boton";
import { Pastilla } from "@/components/ui/pastilla";
import {
  BLOQUE_FIJO_VISIBLE,
  CELDA_NUMERO,
  CELDA_PRIMERA,
  CELDA_TEXTO,
  CELDA_TOTAL,
  ContenedorTabla,
  FILA_ENCABEZADO,
  FILA_TOTAL,
  TABLA_AJUSTADA,
  TH_NUMERO,
  TH_PRIMERA,
  TH_TEXTO,
  TH_TOTAL,
} from "@/components/ui/tabla";
import { MEDIO_PAGO_LABELS } from "@/lib/dominio/caja";
import { accionesDeEntrega, textoBotellas } from "@/lib/dominio/corregir-entrega";
import type { OpcionEliminarRendicion } from "@/lib/dominio/eliminar-movimientos";
import type { MovimientoEntrega, MovimientoVenta } from "@/lib/dominio/movimientos-revendedor";
import { ESTADO_PAGO_LABELS, type MovimientoPago } from "@/lib/dominio/pagos-revendedor";
import { type ItemLineaDeTiempo } from "@/lib/dominio/personas";
import { decidirEdicionVentaRevendedor } from "@/lib/dominio/ventas-revendedor";
import { etiquetaEntregaAutomatica } from "@/lib/dominio/venta-directa";
import { EVENTO_MOSTRAR_TODOS_MOVIMIENTOS } from "@/lib/eventos-cliente";
import { fechaDeTabla } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";
import { NEGOCIO } from "@/lib/negocio";

/** Cuántas líneas se ven de entrada antes de "Ver todo". */
export const LINEAS_VISIBLES = 10;

const LINK = "inline-flex min-h-11 items-center text-[15px] font-semibold whitespace-nowrap text-primary hover:underline";

const Raya = () => <span className="text-text-muted">—</span>;

/**
 * Angosto (la tarjeta mide menos de 48rem): la tabla entra sin deslizar, con
 * Fecha, Qué pasó y una columna con botellas y plata; tamaños y acciones van
 * en la fila abierta. Desde `@3xl`, todas las columnas.
 */
const SOLO_ANCHO = "hidden @3xl:table-cell";
const SOLO_ANGOSTO = "@3xl:hidden";
/** Menos margen lateral en angosto, para que entre a 320. */
const FINA = "@max-3xl:px-2 @max-3xl:last:pr-2";

function claveDe(it: ItemLineaDeTiempo): string {
  if (it.clase === "pago") return `pago-${it.pago.id}`;
  const m = it.movimiento;
  return m.tipo === "venta" ? `venta-${m.grupoId}-${m.productoId}` : `entrega-${m.id}`;
}

function estadoDePago(pago: MovimientoPago): string {
  return pago.origen === "rendicion" ? "Registrado por un admin" : ESTADO_PAGO_LABELS[pago.estado];
}

/** "Pedido 15 oct", "Pedidos 15 oct y 4 nov", "sin pedido"… */
function textoPedidos(
  lotes: (string | null)[],
  fechaPorLote: ReadonlyMap<string, string>,
  fechasIlegibles: boolean,
  anioActual: string,
): string | null {
  const ids = [...new Set(lotes.filter((l): l is string => l !== null))];
  const haySinPedido = lotes.includes(null);
  if (ids.length === 0) return haySinPedido ? "sin pedido" : null;
  let texto: string;
  if (fechasIlegibles) {
    texto = ids.length === 1 ? "Pedido" : "Pedidos";
  } else {
    const fechas = ids.map((id) => {
      const fecha = fechaPorLote.get(id);
      return fecha ? fechaDeTabla(fecha, anioActual) : "sin fecha";
    });
    texto =
      fechas.length === 1
        ? `Pedido ${fechas[0]}`
        : `Pedidos ${fechas.slice(0, -1).join(", ")} y ${fechas[fechas.length - 1]}`;
  }
  return haySinPedido ? `${texto} + sin pedido` : texto;
}

/** Detalle de un pago: estado, a quién fue, motivo de rechazo y por qué no se puede eliminar. */
export function DetallePago({
  pago,
  eliminar,
}: {
  pago: MovimientoPago;
  eliminar: OpcionEliminarRendicion | undefined;
}) {
  return (
    <>
      <p>
        <span className="font-semibold text-text">Estado:</span> {estadoDePago(pago)}
      </p>
      <LineaDestinoPago texto={pago.destinoTexto} rotulo="Se lo pagó a:" />
      {pago.estado === "rechazado" && pago.motivoRechazo && <p>Motivo: {pago.motivoRechazo}</p>}
      {pago.rendicionId && eliminar && !eliminar.puede && <p>{eliminar.motivo}</p>}
    </>
  );
}

type Producto = { id: string; nombre: string; etiqueta: string };

/** Cómo se ve un movimiento en la fila y en su detalle. */
type Renglon = {
  clave: string;
  fecha: string;
  que: string;
  sublinea: string | null;
  /** Botellas por producto, con signo; `null` = no se sabe. */
  porProducto: Map<string, number> | null | "sin-botellas";
  total: number | null | "sin-botellas";
  /** `null`: el movimiento no tiene plata (entrega o devolución). */
  plata: ReactNode | null;
  acciones: ReactNode;
  detalle: ReactNode;
  ancla?: "sin-precio";
};

/** Un precio nunca se parte entre "$" y el número. */
const precio = (centavos: number) => <span className="whitespace-nowrap">{formatCentavos(centavos)}</span>;

const conSigno = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0");

export type LoQuePasoProps = {
  /** Id de la revendedora de la ficha (para el link a editar una venta). */
  vendedorId: string;
  /** Su nombre, para la confirmación de eliminar una devolución. */
  nombre?: string;
  /** `grupo_id` de ventas que tienen una rendición ligada: la RPC no las deja editar. */
  gruposConRendicion: string[];
  items: ItemLineaDeTiempo[];
  /** Columnas por tamaño (vacío si no se pudieron leer los productos). */
  productos: Producto[];
  /** Fecha de cada lote (id → "yyyy-mm-dd"), para rotular "Pedido 15 oct". */
  fechaPorLote: Map<string, string>;
  primerGrupoSinPrecio: string | null;
  /** Por id de rendición: si se puede eliminar ese pago registrado (0092) o dónde se corrige. */
  eliminarRendicion: Record<string, OpcionEliminarRendicion>;
  /** Pie "Hoy · Tiene": lo que tiene por producto; `null` si no se pudo leer. */
  tiene: Map<string, number> | null;
  anioActual: string;
  /** No se pudieron leer las fechas de los pedidos. */
  fechasIlegibles?: boolean;
  /** No se pudieron leer los productos de las entregas: sus cantidades van en "—". */
  itemsIlegibles?: boolean;
  /** Faltó alguna lectura: aviso, y nunca "Todavía no hay movimientos". */
  incompleto?: boolean;
};

/**
 * Tabla "Lo que pasó" de la ficha (`/revendedores/[id]`): entregas,
 * devoluciones, ventas y pagos en una sola línea de tiempo (mezclados por
 * `armarLineaDeTiempo`), un movimiento por renglón. "Detalle" abre una fila
 * debajo: ahí viven los pedidos, el formulario de precio y el porqué de lo que
 * no se puede hacer.
 *
 * Todos los renglones están en el DOM: los que pasan de `LINEAS_VISIBLES` van
 * con `hidden` hasta "Ver todo". La fila de detalle de la primera venta sin
 * precio lleva `id="sin-precio"`: es el destino de "Cargar precios"
 * (`IrAPrecioPendiente`), que dispara `EVENTO_MOSTRAR_TODOS_MOVIMIENTOS`.
 */
export function LoQuePasoFicha({
  vendedorId,
  nombre = "ella",
  gruposConRendicion,
  items,
  productos,
  fechaPorLote,
  primerGrupoSinPrecio,
  eliminarRendicion,
  tiene,
  anioActual,
  fechasIlegibles = false,
  itemsIlegibles = false,
  incompleto = false,
}: LoQuePasoProps) {
  const [expandido, setExpandido] = useState(false);
  const [abiertos, setAbiertos] = useState<ReadonlySet<string>>(new Set());

  const itemSinPrecio = items.find(
    (it) =>
      it.clase === "movimiento" &&
      it.movimiento.tipo === "venta" &&
      it.movimiento.primeroDelGrupo &&
      it.movimiento.grupoId === primerGrupoSinPrecio,
  );
  const claveSinPrecio = itemSinPrecio ? claveDe(itemSinPrecio) : null;

  useEffect(() => {
    function mostrarSinPrecio() {
      // Síncrono: quien dispara el evento enfoca el input en el mismo click.
      flushSync(() => {
        setExpandido(true);
        if (claveSinPrecio) setAbiertos((previos) => new Set(previos).add(claveSinPrecio));
      });
    }
    window.addEventListener(EVENTO_MOSTRAR_TODOS_MOVIMIENTOS, mostrarSinPrecio);
    return () => window.removeEventListener(EVENTO_MOSTRAR_TODOS_MOVIMIENTOS, mostrarSinPrecio);
  }, [claveSinPrecio]);

  const alternar = (clave: string) =>
    setAbiertos((previos) => {
      const nuevos = new Set(previos);
      if (!nuevos.delete(clave)) nuevos.add(clave);
      return nuevos;
    });

  const nombreDe = (productoId: string) => productos.find((p) => p.id === productoId)?.nombre ?? "?";
  const pedidos = (lotes: (string | null)[]) => textoPedidos(lotes, fechaPorLote, fechasIlegibles, anioActual);
  const rotuloSinFecha = fechasIlegibles ? "Pedido" : "Pedido sin fecha";

  function renglonDePago(pago: MovimientoPago): Renglon {
    const eliminar = pago.rendicionId ? eliminarRendicion[pago.rendicionId] : undefined;
    const verPago = pago.origen === "pago";
    const puedeEliminar = pago.rendicionId && eliminar?.puede ? eliminar : null;
    return {
      clave: `pago-${pago.id}`,
      fecha: pago.fecha,
      que: "Pagó",
      sublinea: `${MEDIO_PAGO_LABELS[pago.medioPago]} · ${estadoDePago(pago).toLocaleLowerCase("es-AR")}`,
      porProducto: "sin-botellas",
      total: "sin-botellas",
      plata: formatCentavos(pago.montoCentavos),
      acciones:
        verPago || puedeEliminar ? (
          <>
            {verPago && (
              <Link prefetch={false} href={`/tareas/pagos/${pago.id}`} className={LINK}>
                Ver pago
              </Link>
            )}
            {puedeEliminar && (
              <EliminarMovimientoAccion id={pago.rendicionId!} accion={puedeEliminar.accion} className="flex" />
            )}
          </>
        ) : null,
      detalle: <DetallePago pago={pago} eliminar={eliminar} />,
    };
  }

  function renglonDeEntrega(m: MovimientoEntrega): Renglon {
    const esEntrega = m.tipo === "entrega";
    const signo = esEntrega ? 1 : -1;
    const porProducto = new Map<string, number>();
    for (const item of m.items) {
      porProducto.set(item.productoId, (porProducto.get(item.productoId) ?? 0) + signo * item.cantidad);
    }
    // Sin los productos o sin las ventas no se ofrece cambiar nada.
    const puede = accionesDeEntrega({
      tipo: m.tipo,
      automatica: m.automatica,
      items:
        itemsIlegibles || m.items.some((i) => i.vendidas === undefined)
          ? null
          : m.items.map((i) => ({ vendidas: i.vendidas!, enFeria: i.vendidasEnFeria ?? 0 })),
    });
    return {
      clave: `entrega-${m.id}`,
      fecha: m.fecha,
      que: esEntrega ? "Entrega" : "Devolvió",
      sublinea: itemsIlegibles ? null : pedidos(m.items.map((i) => i.loteId)),
      porProducto: itemsIlegibles ? null : porProducto,
      total: itemsIlegibles ? null : signo * m.items.reduce((acc, i) => acc + i.cantidad, 0),
      plata: null,
      acciones:
        puede.corregir || puede.eliminar ? (
          <>
            {puede.corregir && (
              <LinkBoton
                href={`/revendedores/${vendedorId}/entregas/${m.id}/corregir`}
                prefetch={false}
                className={`${LINK} min-w-11 justify-center`}
              >
                Corregir
              </LinkBoton>
            )}
            {puede.eliminar && (
              <EliminarEntregaAccion
                entregaId={m.id}
                tipo={m.tipo}
                botellas={textoBotellas(
                  m.items.map((i) => ({
                    cantidad: i.cantidad,
                    nombre: productos.find((p) => p.id === i.productoId)?.nombre ?? null,
                  })),
                )}
                fecha={m.fecha}
                nombre={nombre}
              />
            )}
          </>
        ) : null,
      detalle: (
        <>
          {m.automatica && <p>{etiquetaEntregaAutomatica(m.tipo, true)}</p>}
          {puede.nota && <p className="max-w-[40rem]">{puede.nota}</p>}
          {itemsIlegibles && <p>No se pudieron cargar los productos.</p>}
          {!itemsIlegibles &&
            m.items.map((item, i) => (
              <p key={i}>
                <span className="text-text">
                  {item.cantidad} × {nombreDe(item.productoId)}
                </span>
                {item.loteId !== null && (
                  <>
                    {" · "}
                    <LoteLink loteId={item.loteId} fecha={item.loteFecha} rotuloSinFecha={rotuloSinFecha} />
                  </>
                )}
                {item.costoCentavos !== null && (
                  <>
                    {" · "}le cobrás {precio(item.costoCentavos)} c/u
                    {item.costoLoteCentavos !== null && (
                      <>
                        {" · "}costo {NEGOCIO.nombre} {precio(item.costoLoteCentavos)}
                      </>
                    )}
                  </>
                )}
              </p>
            ))}
        </>
      ),
    };
  }

  function renglonDeVenta(m: MovimientoVenta): Renglon {
    // Ficha de admin: la RPC deja editar cualquier venta salvo la que ya generó una rendición.
    const edicion = decidirEdicionVentaRevendedor({
      esAdmin: true,
      miVendedorId: "",
      vendedorId,
      registradaPor: null,
      conRendicion: gruposConRendicion.includes(m.grupoId),
    });
    const sinPrecio = m.precioVentaCentavos === null;
    const medio = [m.medioPago ? MEDIO_PAGO_LABELS[m.medioPago] : null, m.cargadaPorAdmin ? "Cargada por un admin" : null]
      .filter(Boolean)
      .join(" · ");
    return {
      clave: `venta-${m.grupoId}-${m.productoId}`,
      fecha: m.fecha,
      que: "Vendió",
      sublinea: pedidos(m.lotes.map((l) => l.loteId)),
      porProducto: new Map([[m.productoId, -m.cantidad]]),
      total: -m.cantidad,
      plata: sinPrecio ? (
        <Pastilla variante="aviso">Sin precio</Pastilla>
      ) : (
        formatCentavos(m.precioVentaCentavos! * m.cantidad)
      ),
      acciones: m.primeroDelGrupo ? (
        <>
          {edicion.puede && (
            <LinkBoton href={`/revendedores/${vendedorId}/ventas/${m.id}/editar`} prefetch={false} className={`${LINK} min-w-11 justify-center`}>
              Editar
            </LinkBoton>
          )}
          <span className="whitespace-nowrap">
            <EliminarVentaButton ventaId={m.id} redirectHref={null} />
          </span>
        </>
      ) : null,
      detalle: (
        <>
          <p className="text-text">
            Vendió {m.cantidad} × {nombreDe(m.productoId)}
          </p>
          {medio && <p>{medio}</p>}
          {!sinPrecio && <p>{precio(m.precioVentaCentavos!)} c/u</p>}
          <p>
            {m.lotes.map((l, i) => (
              <Fragment key={l.loteId ?? "sin-pedido"}>
                {i > 0 && ", "}
                {l.cantidad} {l.loteId === null ? "" : "del "}
                {l.loteId === null ? (
                  <span>sin pedido</span>
                ) : (
                  <LoteLink loteId={l.loteId} fecha={fechaPorLote.get(l.loteId) ?? null} rotuloSinFecha={rotuloSinFecha} />
                )}
              </Fragment>
            ))}
          </p>
          {m.primeroDelGrupo && sinPrecio && (
            <CargarPrecioVenta grupoId={m.grupoId} persona="ella" pideMedio={m.medioPago === null} />
          )}
          {m.primeroDelGrupo && !edicion.puede && <p>{edicion.motivo}</p>}
        </>
      ),
      ancla: m.primeroDelGrupo && m.grupoId === primerGrupoSinPrecio ? "sin-precio" : undefined,
    };
  }

  const renglones = items.map((it) => {
    if (it.clase === "pago") return renglonDePago(it.pago);
    return it.movimiento.tipo === "venta" ? renglonDeVenta(it.movimiento) : renglonDeEntrega(it.movimiento);
  });
  const ocultos = expandido ? 0 : Math.max(renglones.length - LINEAS_VISIBLES, 0);
  const columnas = 5 + productos.length;
  const totalTiene = tiene === null ? "—" : [...tiene.values()].reduce((acc, n) => acc + n, 0);

  return (
    <section aria-labelledby="ficha-paso" className="flex min-w-0 flex-col gap-2">
      <h2 id="ficha-paso" className="text-[20px] leading-tight font-semibold text-text">
        Lo que pasó
      </h2>
      {incompleto && <Aviso role="alert">No se pudieron cargar todos los movimientos.</Aviso>}
      {fechasIlegibles && <Aviso role="alert">No se pudieron cargar las fechas de los pedidos.</Aviso>}
      {renglones.length === 0 ? (
        !incompleto && <p className="py-2 text-[16px] text-text-muted">Todavía no hay movimientos.</p>
      ) : (
        <ContenedorTabla aria-labelledby="ficha-paso">
          <table className={`${TABLA_AJUSTADA} @3xl:min-w-max`}>
            <thead>
              <tr className={FILA_ENCABEZADO}>
                <th scope="col" className={`${TH_PRIMERA} ${FINA} @max-3xl:w-px`}>
                  Fecha
                </th>
                <th scope="col" className={`${TH_TEXTO} ${FINA}`}>
                  Qué pasó
                </th>
                {productos.map((p) => (
                  <th key={p.id} scope="col" className={`${TH_NUMERO} ${SOLO_ANCHO}`}>
                    {p.etiqueta}
                  </th>
                ))}
                <th scope="col" className={`${TH_NUMERO} ${SOLO_ANCHO}`}>
                  Botellas
                </th>
                <th scope="col" className={`${TH_NUMERO} ${SOLO_ANCHO}`}>
                  Plata
                </th>
                <th scope="col" className={`${TH_TEXTO} ${SOLO_ANCHO}`}>
                  Acciones
                </th>
                <th scope="col" className={`${TH_NUMERO} ${FINA} ${SOLO_ANGOSTO}`}>
                  <span className="block">Botellas</span>
                  <span className="block">Plata</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {renglones.map((r, i) => {
                const oculto = !expandido && i >= LINEAS_VISIBLES;
                const abierto = abiertos.has(r.clave);
                const idDetalle = r.ancla ?? `detalle-${r.clave}`;
                return (
                  <Fragment key={r.clave}>
                    <tr hidden={oculto}>
                      <th scope="row" className={`${CELDA_PRIMERA} ${FINA}`}>
                        <span className="block whitespace-nowrap">{fechaDeTabla(r.fecha, anioActual)}</span>
                        <button
                          type="button"
                          aria-expanded={abierto}
                          aria-controls={idDetalle}
                          onClick={() => alternar(r.clave)}
                          className={`${LINK} min-w-11 font-normal`}
                        >
                          Detalle
                        </button>
                      </th>
                      <td className={`${CELDA_TEXTO} ${FINA}`}>
                        <span className="block whitespace-nowrap text-text">{r.que}</span>
                        {r.sublinea && (
                          <span className="block text-[13px] text-text-muted @3xl:w-max @3xl:max-w-[13rem]">
                            {r.sublinea}
                          </span>
                        )}
                      </td>
                      {productos.map((p) => {
                        const n = r.porProducto instanceof Map ? (r.porProducto.get(p.id) ?? 0) : 0;
                        return (
                          <td key={p.id} className={`${CELDA_NUMERO} ${SOLO_ANCHO}`}>
                            {n === 0 ? <Raya /> : conSigno(n)}
                          </td>
                        );
                      })}
                      <td className={`${CELDA_NUMERO} ${SOLO_ANCHO} font-bold`}>
                        {typeof r.total === "number" ? conSigno(r.total) : <Raya />}
                      </td>
                      <td className={`${CELDA_NUMERO} ${SOLO_ANCHO} whitespace-nowrap`}>{r.plata ?? <Raya />}</td>
                      <td className={`${CELDA_TEXTO} ${SOLO_ANCHO}`}>
                        {r.acciones ? <div className="flex items-center gap-4">{r.acciones}</div> : <Raya />}
                      </td>
                      <td className={`${CELDA_NUMERO} ${FINA} ${SOLO_ANGOSTO} whitespace-nowrap @max-[20rem]:pl-1`}>
                        {r.total !== "sin-botellas" && (
                          <span className="block font-bold">{r.total === null ? <Raya /> : conSigno(r.total)}</span>
                        )}
                        {r.plata !== null && <span className="block @max-[20rem]:text-[14px]">{r.plata}</span>}
                      </td>
                    </tr>
                    <tr id={idDetalle} hidden={oculto || !abierto} className="scroll-mt-24">
                      <td colSpan={columnas} className="border-b border-line p-0">
                        <div className={BLOQUE_FIJO_VISIBLE}>
                          <div className="flex flex-col gap-2 px-4 py-3 text-[14px] break-words text-text-muted lg:px-5">
                            {r.porProducto !== "sin-botellas" && productos.length > 0 && (
                              <p className={`text-text ${SOLO_ANGOSTO}`}>
                                {r.porProducto === null
                                  ? "—"
                                  : productos
                                      .flatMap((p) => {
                                        const n = (r.porProducto as Map<string, number>).get(p.id) ?? 0;
                                        return n === 0 ? [] : [`${p.etiqueta} ${conSigno(n)}`];
                                      })
                                      .join(" · ")}
                              </p>
                            )}
                            {r.detalle}
                            {r.acciones && (
                              <div className={`flex flex-wrap items-center gap-4 ${SOLO_ANGOSTO}`}>{r.acciones}</div>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  </Fragment>
                );
              })}
            </tbody>
            <tfoot>
              <tr className={FILA_TOTAL}>
                <th scope="row" className={`${TH_TOTAL} ${FINA}`}>
                  Hoy
                </th>
                <td className={`px-3 py-2 text-left text-text ${FINA}`}>
                  Tiene
                  {productos.length > 0 && (
                    <span className={`block text-[13px] text-text-muted tabular-nums ${SOLO_ANGOSTO}`}>
                      {tiene === null
                        ? "—"
                        : productos.map((p, i) => (
                            <Fragment key={p.id}>
                              {i > 0 && " · "}
                              <span className="whitespace-nowrap">
                                {p.etiqueta}: {tiene.get(p.id) ?? 0}
                              </span>
                            </Fragment>
                          ))}
                    </span>
                  )}
                </td>
                {productos.map((p) => (
                  <td key={p.id} className={`${CELDA_TOTAL} ${SOLO_ANCHO}`}>
                    {tiene === null ? "—" : (tiene.get(p.id) ?? 0)}
                  </td>
                ))}
                <td className={`${CELDA_TOTAL} ${SOLO_ANCHO}`}>{totalTiene}</td>
                <td className={`${CELDA_TOTAL} ${SOLO_ANCHO}`} />
                <td className={`${CELDA_TOTAL} ${SOLO_ANCHO}`} />
                <td className={`${CELDA_TOTAL} ${FINA} ${SOLO_ANGOSTO}`}>{totalTiene}</td>
              </tr>
            </tfoot>
          </table>
        </ContenedorTabla>
      )}
      {ocultos > 0 && (
        <button type="button" onClick={() => setExpandido(true)} className={`${LINK} self-start`}>
          Ver todo ({ocultos} más)
        </button>
      )}
    </section>
  );
}
