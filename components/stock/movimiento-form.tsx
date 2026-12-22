"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { useCargar } from "@/components/cargar/cargar-provider";
import { FormHeaderDesktop } from "@/components/app/form-header-desktop";
import { BotonAccion } from "@/components/boton-accion";
import { CantidadStepper } from "@/components/cantidad-stepper";
import { SelectorLote, type FilaLote } from "@/components/lotes/selector-lote";
import { AccionesForm } from "@/components/ui/acciones-form";
import { Aviso } from "@/components/ui/aviso";
import { BOTON_SECUNDARIO } from "@/components/ui/boton";
import { CLASE_ETIQUETA, Campo, Entrada, MensajeError, Selector } from "@/components/ui/campo";
import { SeccionForm } from "@/components/ui/seccion-form";
import { Segmentos } from "@/components/ui/segmentos";
import { useGuardadoConAviso } from "@/components/ui/use-guardado-con-aviso";
import { SetFormHeader } from "@/components/page-header-context";
import { avisoStockEgreso } from "@/lib/dominio/egreso-manual";
import { traducirErrorRpc } from "@/lib/dominio/errores-rpc";
import { MOTIVOS_EGRESO_MANUAL } from "@/lib/dominio/movimientos-stock";
import { lotesDeProducto, type LoteConStockDeProducto } from "@/lib/dominio/lotes-disponibles";
import { fusionarFilasDuplicadas, hayDescuadre } from "@/lib/dominio/lotes-split";
import { createClient } from "@/lib/supabase/client";
import { useVendedorActual } from "@/lib/vendedor-actual";
import type { Tables } from "@/lib/types";

type Producto = Pick<
  Tables<"productos">,
  "id" | "nombre" | "presentacion_ml"
>;

/** Motivos de egreso manual — `movimientos_stock.motivo` (columna `text`
 * con `check`, no un enum de Postgres —
 * `supabase/migrations/0029_costos_reales_lote.sql`). "Ajuste" queda
 * afuera de este selector a propósito: los ajustes de stock tienen su
 * propio flujo (`/stock/insumos/ajuste`), acá el egreso manual es siempre
 * una degustación, una rotura o un regalo (desde 2026-12-21; si se vendió
 * se carga como venta, ver el aviso debajo del selector). */
type MotivoEgreso = (typeof MOTIVOS_EGRESO_MANUAL)[number]["value"];

type FilaEgreso = { lote_id?: string; cantidad: number };

/** Todo lo que manda un guardado: el aviso lo guarda entero. */
type Intento = { productoId: string; motivo: MotivoEgreso; filas: FilaEgreso[]; nota: string | undefined };

type MovimientoFormProps = {
  productos: Producto[];
  /** Lotes con stock del producto elegido — ver `lib/lotes-disponibles.ts`. */
  lotesConStock: LoteConStockDeProducto[];
  /** Motivo con el que arranca el selector. Sin atajo no hay nada elegido
   * (hay que elegir uno a propósito); el atajo `?motivo=degustacion` en
   * `/stock/nuevo` lo preselecciona. */
  motivoInicial?: MotivoEgreso;
};

const TITULO = "Sacar botellas del depósito";

/**
 * Formulario de egreso manual de stock: producto, cantidad y nota
 * opcional. Guarda con la RPC `registrar_egreso_manual` (solo admin; una fila por lote
 * elegido, todas en una transacción). El stock lo controla la base
 * (`p_permitir_negativo: false`): si no alcanza, muestra el aviso con
 * "Guardar igual" en vez de bloquear.
 *
 * El ingreso (producción) ya NO pasa por este componente — ver
 * `components/stock/lote-form.tsx` (varias presentaciones a la vez). Antes de esa
 * migración este componente manejaba ambos tipos (`tipo` prop); ahora es
 * siempre egreso.
 *
 * El vendedor ya no se elige: la RPC `registrar_egreso_manual` usa el vendedor
 * vinculado al usuario logueado.
 */

const ERROR_AL_GUARDAR = "No se pudo guardar el movimiento. Probá de nuevo.";

const ERRORES: Record<string, string> = {
  VENDEDOR_NO_REGISTRADO: "Tu usuario no está vinculado a un vendedor. Pedile al dueño que te dé de alta.",
};

export function MovimientoForm({
  productos,
  lotesConStock,
  motivoInicial,
}: MovimientoFormProps) {
  const router = useRouter();
  const { vendedor, loading: vendedorLoading } = useVendedorActual();
  const { abrir: abrirQuePaso } = useCargar();

  const [productoId, setProductoId] = useState(productos[0]?.id ?? "");
  const [cantidad, setCantidad] = useState(1);
  const [motivo, setMotivo] = useState<MotivoEgreso | "">(motivoInicial ?? "");
  const [nota, setNota] = useState("");
  // El aviso guarda el intento completo: "Guardar igual" manda exactamente ese.
  const guardado = useGuardadoConAviso<{ mensaje: string; intento: Intento }>();

  // Split por lote del producto elegido (ver `SelectorLote`) — un solo
  // producto a la vez en este formulario, a diferencia de
  // ComprobanteForm/EntregaForm.
  const [filasLote, setFilasLote] = useState<FilaLote[]>([]);

  // Tras "Corregir cantidad" se piden los datos de nuevo. `SelectorLote`
  // guarda su reparto, así que se vuelve a montar recién cuando llegan los
  // `quedan` nuevos (`lotesConStock` pasa a ser otro).
  const [lotesViejos, setLotesViejos] = useState<LoteConStockDeProducto[] | null>(null);
  const [version, setVersion] = useState(0);
  if (lotesViejos !== null && lotesViejos !== lotesConStock) {
    setLotesViejos(null);
    setVersion(version + 1);
    setFilasLote([]);
  }

  function elegirProducto(id: string) {
    if (id === productoId) return;
    setProductoId(id);
    setFilasLote([]);
  }

  function corregirCantidad() {
    guardado.descartarAviso();
    // Sin conexión, el refresco recarga la página y se pierde lo cargado.
    if (!navigator.onLine) return;
    setLotesViejos(lotesConStock);
    router.refresh();
  }

  /** Filas para la RPC `registrar_egreso_manual` — una por lote elegido
   * (fusionando duplicados, mismo criterio que ComprobanteForm/EntregaForm),
   * o una sola sin `lote_id` sin split cargado todavía. */
  function filasParaInsertar(): FilaEgreso[] {
    if (filasLote.length === 0) return [{ cantidad }];
    return fusionarFilasDuplicadas(filasLote)
      .filter((fila) => fila.cantidad > 0)
      .map((fila) => ({ cantidad: fila.cantidad, lote_id: fila.loteId ?? undefined }));
  }

  /** Lo que se guardaría con lo que se ve ahora. */
  function intentoActual(motivo: MotivoEgreso): Intento {
    return { productoId, motivo, filas: filasParaInsertar(), nota: nota.trim() || undefined };
  }

  // Un aviso de un intento que ya no es lo que se ve (cambió el motivo, la
  // nota, la cantidad o el reparto) no se muestra: se descarta.
  const vencido =
    guardado.aviso !== null &&
    (motivo === "" || JSON.stringify(guardado.aviso.intento) !== JSON.stringify(intentoActual(motivo)));
  const avisoVisible = vencido ? null : guardado.avisoVisible;
  useEffect(() => {
    if (vencido) guardado.descartarAviso();
  });

  // Mientras se envía, los campos se deshabilitan y el navegador les saca el
  // foco: al volver, se devuelve (si no se fue a otro lado).
  const focoPrevio = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (guardado.ocupado) return;
    const anterior = focoPrevio.current;
    focoPrevio.current = null;
    if (anterior?.isConnected && document.activeElement === document.body) anterior.focus();
  }, [guardado.ocupado]);

  async function guardarMovimiento(intento: Intento, permitirNegativo: boolean) {
    const foco = document.activeElement;
    if (!guardado.empezar(permitirNegativo)) return;
    focoPrevio.current = foco instanceof HTMLElement ? foco : null;
    try {
      const supabase = createClient();
      const { error: insertError } = await supabase.rpc("registrar_egreso_manual", {
        p_producto_id: intento.productoId,
        p_motivo: intento.motivo,
        p_filas: intento.filas,
        p_nota: intento.nota,
        p_permitir_negativo: permitirNegativo,
      });

      if (insertError) {
        const aviso = avisoStockEgreso(insertError, {
          producto: productos.find((p) => p.id === intento.productoId)?.nombre ?? "el producto",
          cantidad: intento.filas.reduce((total, fila) => total + fila.cantidad, 0),
          lotes: lotesConStock,
        });
        if (aviso !== null) guardado.avisar({ mensaje: aviso, intento });
        else guardado.fallar(traducirErrorRpc(insertError.message, ERRORES, ERROR_AL_GUARDAR));
        return;
      }

      guardado.completar();
      router.push("/stock");
      router.refresh();
    } catch {
      guardado.fallar(ERROR_AL_GUARDAR);
    } finally {
      guardado.liberar();
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    guardado.limpiarError();

    if (!productoId) {
      guardado.fallar("Elegí un producto.");
      return;
    }
    if (motivo === "") {
      guardado.fallar("Elegí por qué salieron las botellas.");
      return;
    }
    if (!Number.isFinite(cantidad) || cantidad <= 0) {
      guardado.fallar("La cantidad debe ser mayor a cero.");
      return;
    }
    if (filasLote.length > 0 && hayDescuadre(filasLote, cantidad)) {
      guardado.fallar("Revisá de qué pedido sale: las cantidades por pedido no suman el total.");
      return;
    }

    await guardarMovimiento(intentoActual(motivo), false);
  }

  return (
    <div className="flex flex-col gap-5 pb-8">
      <SetFormHeader
        title={TITULO}
        backHref="/stock"
        backLabel="Volver a botellas"
      />
      <FormHeaderDesktop />
      <p className="-mt-2 text-[15px] text-text-muted">¿Qué botellas salieron del depósito y por qué?</p>

      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
        {/* Mientras se envía no se puede cambiar nada de lo que se mandó. Repite
            la columna del formulario para no cambiar la disposición. */}
        <fieldset disabled={guardado.ocupado} className="flex min-w-0 flex-col gap-5">
          <SeccionForm titulo="¿Qué botellas salieron?">
            <Segmentos
              etiqueta="Tamaño"
              opciones={productos.map((p) => ({ value: p.id, label: p.nombre }))}
              valor={productoId || null}
              onChange={elegirProducto}
              columnas={Math.min(Math.max(productos.length, 1), 2)}
            />

            <div className="flex flex-col gap-1.5">
              <span className={CLASE_ETIQUETA}>Cantidad</span>
              <CantidadStepper value={cantidad} onChange={setCantidad} min={1} disableAtMin={false} />
            </div>
            {productoId && (
              <SelectorLote
                key={`${productoId}:${version}`}
                cantidad={cantidad}
                lotes={lotesDeProducto(lotesConStock, productoId)}
                onChange={setFilasLote}
              />
            )}
          </SeccionForm>

          <SeccionForm titulo="¿Por qué salieron?">
            <Campo id="motivo" etiqueta="Motivo">
              <Selector value={motivo} onChange={(event) => setMotivo(event.target.value as MotivoEgreso | "")}>
                <option value="" disabled>
                  Elegí un motivo
                </option>
                {MOTIVOS_EGRESO_MANUAL.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </Selector>
            </Campo>

            <div className="flex flex-col gap-2">
              <p className="text-[14px] text-text-muted">
                ¿La vendiste? No se carga acá: cargala como venta, así queda quién la vendió y a cuánto.
              </p>
              <button
                type="button"
                onClick={(event) => abrirQuePaso(event.currentTarget)}
                className={`inline-flex px-4 ${BOTON_SECUNDARIO}`}
              >
                Cargarla como venta
              </button>
              <p className="text-[13px] text-text-muted">Abre las opciones de carga.</p>
            </div>

            <Campo id="nota" etiqueta="Nota" opcional>
              <Entrada
                type="text"
                value={nota}
                onChange={(event) => setNota(event.target.value)}
                placeholder="Ej. rotura"
              />
            </Campo>
          </SeccionForm>
        </fieldset>

        {!vendedorLoading && vendedor && (
          <p className="text-[14px] text-text-muted">
            Registrando como <span className="font-semibold text-text">{vendedor.nombre}</span>
          </p>
        )}
        {!vendedorLoading && !vendedor && (
          <MensajeError>
            Tu usuario no está vinculado a un vendedor. Pedile al dueño que te dé de alta desde el
            dashboard de Supabase.
          </MensajeError>
        )}

        {avisoVisible && (
          <Aviso role="alert">
            <p className="text-[15px]">{avisoVisible.mensaje}</p>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={corregirCantidad}
                disabled={guardado.ocupado}
                className="min-h-12 flex-1 rounded-xl border border-primary bg-surface px-3 text-[16px] font-semibold text-primary disabled:opacity-45"
              >
                Corregir cantidad
              </button>
              <BotonAccion
                onClick={() => {
                  void guardarMovimiento(avisoVisible.intento, true);
                }}
                cargando={guardado.ocupado}
                textoCargando="Guardando…"
                className="min-h-12 flex-1 rounded-xl bg-accent px-3 text-[16px] font-semibold text-primary-foreground disabled:opacity-45"
              >
                Guardar igual
              </BotonAccion>
            </div>
          </Aviso>
        )}

        {guardado.mensajeError && <MensajeError>{guardado.mensajeError}</MensajeError>}

        <AccionesForm
          etiqueta="Guardar egreso"
          cargando={guardado.ocupado}
          disabled={avisoVisible !== null}
          cancelarHref="/stock"
          fija
        />
      </form>
    </div>
  );
}
