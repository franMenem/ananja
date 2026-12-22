"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { BotonAccion } from "@/components/boton-accion";
import { BottomSheet } from "@/components/bottom-sheet";
import { CantidadStepper } from "@/components/cantidad-stepper";
import { AccionesForm } from "@/components/ui/acciones-form";
import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";
import { Campo, Entrada, MensajeError, Selector } from "@/components/ui/campo";
import { Tarjeta } from "@/components/ui/tarjeta";
import { useConfirmacion } from "@/components/ui/use-confirmacion";
import {
  armarPedidoCorreccion,
  cambiaPedido,
  FECHA_MINIMA_ENTREGA,
  renglonesIniciales,
  resumenDeposito,
  revisarCorreccion,
  textoErrorEntrega,
  type ItemACorregir,
  type LoteCorreccion,
  type RenglonCorreccion,
} from "@/lib/dominio/corregir-entrega";
import { fechaDeTabla } from "@/lib/fechas";
import { formatCentavos } from "@/lib/money";
import { createClient } from "@/lib/supabase/client";

/** Un precio nunca se parte entre "$" y el número. */
const precio = (centavos: number) => <span className="whitespace-nowrap">{formatCentavos(centavos)}</span>;

function seleccionarSiSeVacio(event: React.FormEvent) {
  const campo = event.target as HTMLInputElement;
  if (campo.value === "") queueMicrotask(() => campo.select());
}

export type CorregirEntregaFormProps = {
  entregaId: string;
  fechaOriginal: string;
  items: ItemACorregir[];
  productos: { id: string; nombre: string }[];
  lotes: LoteCorreccion[];
  primeraVenta: string | null;
  /** "yyyy-mm-dd" en Argentina. */
  hoy: string;
  fichaHref: string;
};

export function CorregirEntregaForm({
  entregaId,
  fechaOriginal,
  items,
  productos,
  lotes,
  primeraVenta,
  hoy,
  fichaHref,
}: CorregirEntregaFormProps) {
  const router = useRouter();
  const confirmacion = useConfirmacion();
  const [fecha, setFecha] = useState(fechaOriginal);
  const [renglones, setRenglones] = useState(() => renglonesIniciales(items));
  const [desactualizada, setDesactualizada] = useState(false);

  const revision = revisarCorreccion({ items, renglones, lotes, fecha, fechaOriginal, primeraVenta, hoy });
  const resumen = resumenDeposito(revision);
  const activos = renglones.filter((r) => !r.quitado).length;
  const nombreDeProducto = new Map(productos.map((p) => [p.id, p.nombre]));

  const cambiar = (itemId: string, cambios: Partial<RenglonCorreccion>) =>
    setRenglones((previos) => previos.map((r) => (r.itemId === itemId ? { ...r, ...cambios } : r)));

  /** Al cambiar de tamaño: el pedido original si es el suyo; si no, el más
   * viejo que tenga botellas y costos. */
  function cambiarProducto(itemId: string, productoId: string) {
    const original = items.find((i) => i.id === itemId);
    const loteId =
      original?.productoId === productoId
        ? original.loteId
        : (lotes
            .filter((l) => l.productoId === productoId && l.quedan > 0 && l.costoAnanjaCentavos !== null)
            .sort((a, b) => a.fecha.localeCompare(b.fecha))[0]?.loteId ?? null);
    cambiar(itemId, { productoId, loteId });
  }

  function guardar() {
    setDesactualizada(false);
    return confirmacion.confirmar(
      async () => {
        const { error } = await createClient().rpc(
          "corregir_entrega_revendedor",
          armarPedidoCorreccion({ entregaId, fecha, fechaOriginal, items, renglones }),
        );
        if (!error) return null;
        if (error.message === "ENTREGA_CAMBIO" || error.message === "ITEM_DESCONOCIDO") setDesactualizada(true);
        return textoErrorEntrega(error, { accion: "corregir", tipo: "entrega", hoy });
      },
      {
        seguirOcupada: true,
        alExito: () => {
          router.push(fichaHref);
          router.refresh();
        },
      },
    );
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (revision.puedeGuardar) confirmacion.abrir();
      }}
      className="flex flex-col gap-5"
    >
      <Campo id="fecha" etiqueta="Fecha" error={revision.errorFecha}>
        <Entrada
          type="date"
          value={fecha}
          // Sin `min` si la entrega ya es anterior: el navegador no dejaría guardar.
          min={fechaOriginal >= FECHA_MINIMA_ENTREGA ? FECHA_MINIMA_ENTREGA : undefined}
          max={hoy}
          onChange={(e) => setFecha(e.target.value)}
        />
      </Campo>

      {renglones.map((r, indice) => {
        const original = items.find((i) => i.id === r.itemId)!;
        const conVentas = original.vendidas > 0;
        const lotesDelProducto = lotes
          .filter(
            (l) =>
              l.productoId === r.productoId &&
              (l.quedan > 0 || l.loteId === r.loteId || (original.productoId === r.productoId && l.loteId === original.loteId)),
          )
          .sort((a, b) => a.fecha.localeCompare(b.fecha));
        const loteNuevo = lotes.find((l) => l.productoId === r.productoId && l.loteId === r.loteId);
        const precioNuevo = cambiaPedido(r, original) ? (loteNuevo?.costoAnanjaCentavos ?? null) : null;
        const error = revision.errores.get(r.itemId);
        const titulo = renglones.length > 1 ? `Renglón ${indice + 1}` : "Renglón";

        if (r.quitado) {
          return (
            <Tarjeta key={r.itemId} como="section" aria-label={titulo} className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[16px] text-text-muted">
                Se quita: {original.cantidad} × {nombreDeProducto.get(original.productoId) ?? "botellas"}
              </p>
              <button
                type="button"
                onClick={() => cambiar(r.itemId, { quitado: false })}
                className="inline-flex min-h-11 items-center text-[15px] font-semibold text-primary"
              >
                Deshacer
              </button>
            </Tarjeta>
          );
        }

        return (
          <Tarjeta key={r.itemId} como="section" aria-label={titulo} className="flex flex-col gap-4">
            <Campo id={`tamano-${r.itemId}`} etiqueta="Tamaño">
              <Selector value={r.productoId} disabled={conVentas} onChange={(e) => cambiarProducto(r.itemId, e.target.value)}>
                {productos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombre}
                  </option>
                ))}
              </Selector>
            </Campo>
            <Campo id={`pedido-${r.itemId}`} etiqueta="Pedido">
              <Selector
                value={r.loteId ?? ""}
                disabled={conVentas}
                onChange={(e) => cambiar(r.itemId, { loteId: e.target.value || null })}
              >
                {(r.loteId === null || (original.loteId === null && original.productoId === r.productoId)) && (
                  <option value="">
                    {original.loteId === null && original.productoId === r.productoId ? "Sin pedido" : "Elegí un pedido"}
                  </option>
                )}
                {lotesDelProducto.map((l) => (
                  <option key={l.loteId} value={l.loteId}>
                    Pedido del {fechaDeTabla(l.fecha, hoy)} · quedan {l.quedan}
                  </option>
                ))}
                {r.loteId !== null && !loteNuevo && <option value={r.loteId}>El pedido de la entrega</option>}
              </Selector>
            </Campo>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-[15px] font-semibold text-text">Cantidad</span>
              {/* Al vaciar el campo, el stepper le pone el mínimo: queda seleccionado
                  para que lo que se escriba lo reemplace en vez de pegarse. Lo
                  vendido no va de mínimo: lo frena la revisión. */}
              <div onInput={seleccionarSiSeVacio}>
                <CantidadStepper
                  value={r.cantidad}
                  min={1}
                  onChange={(cantidad) => cambiar(r.itemId, { cantidad })}
                  ariaLabelSufijo={` del renglón ${indice + 1}`}
                />
              </div>
            </div>
            {conVentas && <p className="text-[14px] text-text-muted">Ya vendió {original.vendidas} de este renglón.</p>}
            {precioNuevo !== null && (
              <p className="text-[15px] text-text">
                Le vas a cobrar {precio(precioNuevo)} cada una
                {precioNuevo === original.costoCentavos ? (
                  ", igual que antes"
                ) : original.costoCentavos !== null ? (
                  <>
                    {" "}
                    (antes {precio(original.costoCentavos)})
                  </>
                ) : null}
                .
              </p>
            )}
            {error && <MensajeError>{error}</MensajeError>}
            {!conVentas && activos > 1 && (
              <button
                type="button"
                onClick={() => cambiar(r.itemId, { quitado: true })}
                className="inline-flex min-h-11 items-center self-start text-[15px] font-semibold text-accent"
              >
                Quitar renglón
              </button>
            )}
          </Tarjeta>
        );
      })}

      <p className="text-[14px] text-text-muted">No se agregan renglones: para eso, cargá otra entrega.</p>

      <div aria-live="polite" className="flex flex-col text-[16px] text-text">
        {revision.hayCambios && resumen.map((f) => <p key={f}>{f}</p>)}
      </div>
      {revision.errorGeneral && <MensajeError>{revision.errorGeneral}</MensajeError>}

      <AccionesForm
        etiqueta="Guardar cambios"
        disabled={!revision.puedeGuardar}
        cancelarHref={fichaHref}
        nota={revision.hayCambios ? undefined : "No cambiaste nada."}
      />

      <BottomSheet open={confirmacion.abierta} onClose={confirmacion.cancelar} ariaLabel="¿Guardar la corrección?">
        <h2 className="font-display text-[24px] text-text">¿Guardar la corrección?</h2>
        <div className="mt-2 text-[16px] text-text-muted">
          {resumen.map((f) => (
            <p key={f}>{f}.</p>
          ))}
        </div>
        {confirmacion.error && (
          <p role="alert" className="mt-3 text-[16px] text-accent">
            {confirmacion.error}
          </p>
        )}
        {desactualizada && confirmacion.error && (
          // Recarga la página entera: el formulario arranca con lo que hay ahora.
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-1 inline-flex min-h-11 items-center text-[15px] font-semibold text-primary"
          >
            Volver a abrirla
          </button>
        )}
        <div className="mt-5 flex gap-2">
          <BotonAccion
            cargando={confirmacion.ocupada}
            textoCargando="Guardando…"
            onClick={() => void guardar()}
            className={`${BOTON_PRIMARIO} flex-[1.6] px-4`}
          >
            Sí, guardar
          </BotonAccion>
          <button
            type="button"
            onClick={confirmacion.cancelar}
            disabled={confirmacion.ocupada}
            className={`${BOTON_SECUNDARIO} flex-1 px-4`}
          >
            Cancelar
          </button>
        </div>
      </BottomSheet>
    </form>
  );
}
