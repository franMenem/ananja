"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { BottomSheet } from "@/components/bottom-sheet";
import { BotonAccion } from "@/components/boton-accion";
import { CantidadStepper } from "@/components/cantidad-stepper";
import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";
import { LinkBoton } from "@/components/ui/link-boton";
import { Pastilla } from "@/components/ui/pastilla";
import {
  BLOQUE_FIJO_VISIBLE,
  CELDA_NUMERO,
  CELDA_PRIMERA,
  FILA_ENCABEZADO,
  TABLA_AJUSTADA,
  TH_NUMERO,
  TH_PRIMERA,
} from "@/components/ui/tabla";
import { CLASE_ETIQUETA, Campo, MensajeError, Selector } from "@/components/ui/campo";
import { Aviso } from "@/components/ui/aviso";
import type { ParticipanteFeriaRow, ProductoParticipanteRow } from "@/lib/data/ferias";
import { mensajeErrorFeria } from "@/lib/dominio/feria";
import { participacionCerrada, sePuedeQuitar, textoDegustacion } from "@/lib/dominio/feria-admin";
import { declaradoCentavos } from "@/lib/dominio/feria-tabla";
import { hoyISO } from "@/lib/fechas";
import {
  feriaCargarDegustacion,
  feriaQuitarDegustacion,
  feriaQuitarParticipante,
  feriaReabrirParticipacion,
} from "@/lib/ferias";
import { formatCentavos } from "@/lib/money";
import { createClient } from "@/lib/supabase/client";

type HojaAbierta =
  | { tipo: "quitar" }
  | { tipo: "reabrir" }
  | { tipo: "degustacion" }
  | { tipo: "quitarDeg"; id: string; nombre: string };

type Props = {
  feriaId: string;
  feriaAbierta: boolean;
  participante: ParticipanteFeriaRow;
  /** `null` = no se pudieron leer. */
  productos: ProductoParticipanteRow[] | null;
  /** Productos activos, para "Cargar degustación"; `null` = no se pudieron leer. */
  productosActivos?: { id: string; nombre: string }[] | null;
};

/** Columnas de la tabla de participantes (la fila de detalle las ocupa todas). */
export const COLUMNAS_PARTICIPANTES = 6;

/** Celdas de la tabla por tamaño: angostas para que entre a 320 px. */
const CHICA = "px-1.5! text-[14px] @max-[20rem]:px-1! @max-[20rem]:text-[13px]";

const cantidad = (n: number | null) => n ?? "—";
const plata = (centavos: number | null) => (centavos === null ? "—" : formatCentavos(centavos));

/** Una persona en la feria: su fila en la tabla de participantes y, al abrirla,
 * el desglose por tamaño y lo que el admin puede hacer con ella (cargar
 * botellas, quitar, cerrar por ella, reabrir). Devuelve dos `<tr>`. */
export function ParticipanteFeria({ feriaId, feriaAbierta, participante: p, productos, productosActivos = [] }: Props) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  // Qué hoja está abierta (una sola a la vez). `quitarDeg` lleva el producto cuya degustación se quita.
  const [hoja, setHoja] = useState<HojaAbierta | null>(null);
  // Degustación a cargar: producto elegido + cantidad.
  const [productoDeg, setProductoDeg] = useState("");
  const [cantidadDeg, setCantidadDeg] = useState(1);
  // Qué acción está en vuelo (null = ninguna): el loader gira solo en el botón tocado.
  const [trabajando, setTrabajando] = useState<HojaAbierta["tipo"] | null>(null);
  // El error vive dentro de la hoja abierta: se limpia al abrir otra y al cerrar.
  const [error, setError] = useState<string | null>(null);

  function abrir(nueva: HojaAbierta) {
    setError(null);
    setHoja(nueva);
  }
  function cerrar() {
    if (trabajando !== null) return;
    setError(null);
    setHoja(null);
  }

  const vendedorId = p.vendedor_id ?? "";
  const cerrada = participacionCerrada(p.estado);
  const declarado = declaradoCentavos(p);
  const idDetalle = `participante-${vendedorId}`;

  const conCarga = (productos ?? []).filter((x) => (x.degustadas_carga ?? 0) > 0 && x.producto_id);
  const textoDeg = textoDegustacion(p.degustadas_carga, p.degustadas_cierre);

  /** Corre la acción de la hoja abierta: con error la hoja queda abierta con el mensaje; sin error se cierra. */
  async function ejecutar(
    tipo: HojaAbierta["tipo"],
    accion: () => PromiseLike<{ error: { message: string; details?: string | null } | null }>,
  ): Promise<boolean> {
    if (trabajando !== null) return false;
    setTrabajando(tipo);
    setError(null);
    const { error: rpcError } = await accion();
    setTrabajando(null);
    if (rpcError) {
      setError(mensajeErrorFeria(rpcError.message, rpcError.details));
      return false;
    }
    setHoja(null);
    router.refresh();
    return true;
  }

  async function cargarDegustacion() {
    if (!productoDeg || cantidadDeg <= 0) {
      setError("Elegí el producto y la cantidad.");
      return;
    }
    const ok = await ejecutar("degustacion", () =>
      feriaCargarDegustacion(createClient(), {
        feriaId,
        vendedorId,
        items: [{ productoId: productoDeg, cantidad: cantidadDeg }],
        fecha: hoyISO(),
        nota: null,
      }),
    );
    if (ok) {
      setProductoDeg("");
      setCantidadDeg(1);
    }
  }

  async function quitarDegustacion() {
    if (hoja?.tipo !== "quitarDeg") return;
    const { id } = hoja;
    await ejecutar("quitarDeg", () => feriaQuitarDegustacion(createClient(), feriaId, vendedorId, id));
  }

  async function confirmar() {
    if (hoja?.tipo !== "quitar" && hoja?.tipo !== "reabrir") return;
    const tipo = hoja.tipo;
    await ejecutar(tipo, () =>
      tipo === "quitar"
        ? feriaQuitarParticipante(createClient(), feriaId, vendedorId)
        : feriaReabrirParticipacion(createClient(), feriaId, vendedorId),
    );
  }

  return (
    <>
      <tr>
        <th scope="row" className={`${CELDA_PRIMERA} @max-[20rem]:max-w-[8rem]`}>
          <span className="block">{p.vendedor_nombre}</span>
          <Pastilla variante={cerrada ? "ok" : "aviso"}>{cerrada ? "Cerró" : "Pendiente"}</Pastilla>
          <button
            type="button"
            aria-expanded={abierto}
            aria-controls={idDetalle}
            aria-label={`Detalle de ${p.vendedor_nombre}`}
            onClick={() => setAbierto((v) => !v)}
            className="flex min-h-11 min-w-11 items-center text-[14px] font-semibold text-accent"
          >
            Detalle
          </button>
        </th>
        <td className={`${CELDA_NUMERO} whitespace-nowrap`}>{plata(p.total_vendido_centavos)}</td>
        <td className={CELDA_NUMERO}>{cantidad(p.entregadas)}</td>
        <td className={CELDA_NUMERO}>{cantidad(p.vendidas)}</td>
        <td className={CELDA_NUMERO}>{cantidad(p.devueltas)}</td>
        <td className={`${CELDA_NUMERO} ${(p.faltan ?? 0) > 0 ? "font-semibold text-accent" : ""}`}>{cantidad(p.faltan)}</td>
      </tr>
      <tr id={idDetalle} hidden={!abierto}>
        <td colSpan={COLUMNAS_PARTICIPANTES} className="border-b border-line p-0">
          <div className={BLOQUE_FIJO_VISIBLE}>
            <div className="flex flex-col gap-3 px-4 py-3 text-[14px] break-words text-text-muted lg:px-5">
              {productos === null && <Aviso role="alert">No se pudieron cargar los productos de {p.vendedor_nombre}.</Aviso>}
              {productos !== null && productos.length > 0 && (
                <div className="@container -mx-3 lg:mx-0">
                  <table className={TABLA_AJUSTADA} aria-label={`Por tamaño: ${p.vendedor_nombre}`}>
                    <thead>
                      <tr className={FILA_ENCABEZADO}>
                        <th scope="col" className={`${TH_PRIMERA} ${CHICA}`}>Tamaño</th>
                        <th scope="col" className={`${TH_NUMERO} ${CHICA}`}>Llevó</th>
                        <th scope="col" className={`${TH_NUMERO} ${CHICA}`}>Vendió</th>
                        <th scope="col" className={`${TH_NUMERO} ${CHICA}`}>{"Devol\u00ADvió"}</th>
                        <th scope="col" className={`${TH_NUMERO} ${CHICA}`}>{"Degus\u00ADtación"}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {productos.map((x) => (
                        <tr key={x.producto_id}>
                          <th scope="row" className={`${CELDA_PRIMERA} ${CHICA}`}>{x.producto_nombre}</th>
                          <td className={`${CELDA_NUMERO} ${CHICA}`}>{cantidad(x.entregadas)}</td>
                          <td className={`${CELDA_NUMERO} ${CHICA}`}>{cantidad(x.vendidas)}</td>
                          <td className={`${CELDA_NUMERO} ${CHICA}`}>{cantidad(x.devueltas)}</td>
                          <td className={`${CELDA_NUMERO} ${CHICA}`}>
                            {textoDegustacion(x.degustadas_carga, x.degustadas_cierre) ?? 0}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {textoDeg && <p>Degustación: {textoDeg}.</p>}
              {cerrada && (
                <p>
                  Declaró {plata(declarado)} (efectivo {plata(p.efectivo_centavos)}, Mercado Pago{" "}
                  {plata(p.mercado_pago_centavos)}, banco {plata(p.banco_centavos)})
                </p>
              )}

              {!cerrada && feriaAbierta && conCarga.length > 0 && (
                <ul className="flex flex-col gap-1 rounded-xl border border-border px-3 py-1" aria-label="Degustación cargada">
                  {conCarga.map((x) => (
                    <li key={x.producto_id} className="flex items-center justify-between gap-3 text-[14px] text-text-muted">
                      <span className="min-w-0">
                        {x.producto_nombre}: {x.degustadas_carga} para degustación (a cargo de Ananja)
                      </span>
                      <button
                        type="button"
                        onClick={() => abrir({ tipo: "quitarDeg", id: x.producto_id ?? "", nombre: x.producto_nombre ?? "producto" })}
                        className="min-h-11 shrink-0 px-2 text-[14px] font-semibold text-accent"
                      >
                        Quitar
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {feriaAbierta && (
                <div className="flex flex-wrap gap-2">
                  {!cerrada && (
                    <>
                      <LinkBoton href={`/ferias/${feriaId}/entregar/${vendedorId}`} className={`${BOTON_SECUNDARIO} flex px-4`}>
                        Cargar botellas
                      </LinkBoton>
                      <button type="button" onClick={() => abrir({ tipo: "degustacion" })} className={`${BOTON_SECUNDARIO} flex px-4`}>
                        Cargar degustación
                      </button>
                      <LinkBoton href={`/ferias/${feriaId}/cerrar/${vendedorId}`} className={`${BOTON_SECUNDARIO} flex px-4`}>
                        Cerrar por ella
                      </LinkBoton>
                      {sePuedeQuitar(p) && (
                        <button type="button" onClick={() => abrir({ tipo: "quitar" })} className={`${BOTON_SECUNDARIO} flex px-4`}>
                          Quitar
                        </button>
                      )}
                    </>
                  )}
                  {cerrada && (
                    <button type="button" onClick={() => abrir({ tipo: "reabrir" })} className={`${BOTON_SECUNDARIO} flex px-4`}>
                      Reabrir
                    </button>
                  )}
                </div>
              )}

              <BottomSheet open={hoja?.tipo === "quitar" || hoja?.tipo === "reabrir"} onClose={cerrar} bloqueada={trabajando !== null} ariaLabel={hoja?.tipo === "quitar" ? "Quitar de la feria" : "Reabrir participación"} variant="accent">
                <div className="flex flex-col gap-4">
                  <h2 className="text-[18px] font-semibold text-text">
                    {hoja?.tipo === "quitar" ? `¿Quitar a ${p.vendedor_nombre} de la feria?` : `¿Reabrir la participación de ${p.vendedor_nombre}?`}
                  </h2>
                  <p className="text-[15px] text-text-muted">
                    {hoja?.tipo === "quitar"
                      ? "Todavía no tiene botellas cargadas, así que no se pierde nada."
                      : "Se deshacen las ventas, la devolución y las degustaciones de su cierre; después tiene que volver a cerrar."}
                  </p>
                  {error && <MensajeError>{error}</MensajeError>}
                  <div className="flex flex-col gap-2">
                    <BotonAccion
                      cargando={trabajando === "quitar" || trabajando === "reabrir"}
                      textoCargando="Un momento…"
                      disabled={trabajando !== null}
                      onClick={confirmar}
                      className={`${BOTON_PRIMARIO} flex w-full px-4`}
                    >
                      {hoja?.tipo === "quitar" ? "Sí, quitar" : "Sí, reabrir"}
                    </BotonAccion>
                    <button
                      type="button"
                      disabled={trabajando !== null}
                      onClick={cerrar}
                      className={`${BOTON_SECUNDARIO} flex w-full px-4`}
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              </BottomSheet>

              <BottomSheet open={hoja?.tipo === "degustacion"} onClose={cerrar} bloqueada={trabajando !== null} ariaLabel="Cargar degustación" anchoMaximo="sm:max-w-lg">
                <div className="flex flex-col gap-4">
                  <h2 className="text-[18px] font-semibold text-text">Degustación para {p.vendedor_nombre}</h2>
                  <p className="text-[15px] text-text-muted">
                    Salen del stock como degustación a cargo de Ananja: no son una entrega ni suman deuda.
                  </p>
                  {productosActivos === null ? (
                    <Aviso role="alert">No se pudieron cargar los productos. Recargá la página para cargar la degustación.</Aviso>
                  ) : (
                    <Campo id={`deg-producto-${vendedorId}`} etiqueta="Producto">
                      <Selector
                        value={productoDeg}
                        onChange={(event) => setProductoDeg(event.target.value)}
                      >
                        <option value="">Elegí un producto</option>
                        {productosActivos.map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.nombre}
                          </option>
                        ))}
                      </Selector>
                    </Campo>
                  )}
                  <div className="flex items-center justify-between gap-3">
                    <span className={CLASE_ETIQUETA}>Cantidad</span>
                    <CantidadStepper
                      size="sm"
                      value={cantidadDeg}
                      onChange={setCantidadDeg}
                      min={1}
                      ariaLabelSufijo=" de degustación"
                    />
                  </div>
                  {error && <MensajeError>{error}</MensajeError>}
                  <div className="flex flex-col gap-2">
                    <BotonAccion
                      cargando={trabajando === "degustacion"}
                      textoCargando="Cargando…"
                      disabled={trabajando !== null || productosActivos === null}
                      onClick={cargarDegustacion}
                      className={`${BOTON_PRIMARIO} flex w-full px-4`}
                    >
                      Cargar degustación
                    </BotonAccion>
                    <button
                      type="button"
                      disabled={trabajando !== null}
                      onClick={cerrar}
                      className={`${BOTON_SECUNDARIO} flex w-full px-4`}
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              </BottomSheet>

              <BottomSheet open={hoja?.tipo === "quitarDeg"} onClose={cerrar} bloqueada={trabajando !== null} ariaLabel="Quitar degustación" variant="accent">
                <div className="flex flex-col gap-4">
                  <h2 className="text-[18px] font-semibold text-text">
                    ¿Quitar la degustación de {hoja?.tipo === "quitarDeg" ? hoja.nombre : ""} de {p.vendedor_nombre}?
                  </h2>
                  <p className="text-[15px] text-text-muted">Las botellas vuelven al stock del pedido del que salieron.</p>
                  {error && <MensajeError>{error}</MensajeError>}
                  <div className="flex flex-col gap-2">
                    <BotonAccion
                      cargando={trabajando === "quitarDeg"}
                      textoCargando="Un momento…"
                      disabled={trabajando !== null}
                      onClick={quitarDegustacion}
                      className={`${BOTON_PRIMARIO} flex w-full px-4`}
                    >
                      Sí, quitar
                    </BotonAccion>
                    <button
                      type="button"
                      disabled={trabajando !== null}
                      onClick={cerrar}
                      className={`${BOTON_SECUNDARIO} flex w-full px-4`}
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              </BottomSheet>
            </div>
          </div>
        </td>
      </tr>
    </>
  );
}
