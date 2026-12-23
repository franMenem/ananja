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
import { CamposBloqueables } from "@/components/ui/campos-bloqueables";
import { ErrorDeGuardado } from "@/components/ui/error-de-guardado";
import { useDevolverFoco } from "@/components/ui/use-devolver-foco";
import { useClaveGuardado } from "@/components/ui/use-clave-guardado";
import { BOTON_SECUNDARIO } from "@/components/ui/boton";
import { CLASE_ETIQUETA, Campo, Entrada, MensajeError, Selector } from "@/components/ui/campo";
import { SeccionForm } from "@/components/ui/seccion-form";
import { Segmentos } from "@/components/ui/segmentos";
import { useGuardadoConAviso } from "@/components/ui/use-guardado-con-aviso";
import { SetFormHeader } from "@/components/page-header-context";
import { leerLotesConStock } from "@/lib/data/lotes";
import { EN_MOVIMIENTOS } from "@/lib/dominio/corte";
import { guardarUnaVez, type ArgsUnaVez } from "@/lib/guardar-una-vez";
import { avisoStockEgreso } from "@/lib/dominio/egreso-manual";
import { traducirErrorRpc } from "@/lib/dominio/errores-rpc";
import { MOTIVOS_EGRESO_MANUAL } from "@/lib/dominio/movimientos-stock";
import { lotesDeProducto, type LoteConStockDeProducto } from "@/lib/dominio/lotes-disponibles";
import {
  fusionarFilasDuplicadas,
  hayDescuadre,
  loteUnicoConStock,
  lotesConStock as pedidosConBotellas,
  repartirCantidadEntreLotes,
} from "@/lib/dominio/lotes-split";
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

/** Las cantidades por pedido, sin importar el orden ni las filas en 0. */
const firmaReparto = (filas: FilaLote[]) =>
  JSON.stringify(
    filas
      .filter((f) => f.cantidad > 0)
      .map((f) => `${f.loteId}:${f.cantidad}`)
      .sort(),
  );

/** Todo lo que manda un guardado: el aviso y el reintento lo guardan entero. */
type Intento = ArgsUnaVez<"registrar_egreso_manual">;

type MovimientoFormProps = {
  productos: Producto[];
  /** Lotes con stock del producto elegido — ver `lib/lotes-disponibles.ts`. */
  lotesConStock: LoteConStockDeProducto[];
  /** La página no pudo leer de qué pedido sale: se avisa, sin bloquear. */
  errorLotes?: boolean;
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

const ERROR_AL_ACTUALIZAR = "No se pudo actualizar cuántas quedan. Probá de nuevo o corregí la cantidad.";
/** Una lectura que no contesta no puede dejar el formulario trabado. */
const ESPERA_LECTURA_MS = 15_000;

const ERROR_AL_GUARDAR = "No se pudo guardar el movimiento. Probá de nuevo.";
const REPARTIDO_DE_NUEVO = "Volvimos a repartir entre los pedidos.";

const ERRORES: Record<string, string> = {
  VENDEDOR_NO_REGISTRADO: "Tu usuario no está vinculado a un vendedor. Pedile al dueño que te dé de alta.",
};

export function MovimientoForm(props: MovimientoFormProps) {
  const {
    productos,
    lotesConStock,
    errorLotes = false,
    motivoInicial,
  } = props;
  const router = useRouter();
  const { vendedor, loading: vendedorLoading } = useVendedorActual();
  const { abrir: abrirQuePaso } = useCargar();

  const [productoId, setProductoId] = useState(productos[0]?.id ?? "");
  const [cantidad, setCantidad] = useState(1);
  const [motivo, setMotivo] = useState<MotivoEgreso | "">(motivoInicial ?? "");
  const [nota, setNota] = useState("");
  // El aviso guarda el intento completo: "Guardar igual" manda exactamente ese.
  const guardado = useGuardadoConAviso<{ mensaje: string; intento: Intento }>();
  // Clave contra duplicados: un corte se reintenta mandando lo mismo.
  const clave = useClaveGuardado<Intento>();

  // Split por lote del producto elegido (ver `SelectorLote`) — un solo
  // producto a la vez en este formulario, a diferencia de
  // ComprobanteForm/EntregaForm.
  const [filasLote, setFilasLote] = useState<FilaLote[]>([]);

  // Arrancan con lo que leyó la página y "Corregir cantidad" los vuelve a
  // leer desde acá (un `router.refresh()` puede recargar y perder lo cargado).
  // `version` vuelve a montar `SelectorLote`, que guarda su reparto.
  const [lotes, setLotes] = useState(lotesConStock);
  const [version, setVersion] = useState(0);
  const [sinPedidos, setSinPedidos] = useState(errorLotes);
  const [actualizando, setActualizando] = useState(false);
  // El reparto hecho a mano que se conserva al volver a montar el selector.
  const [repartoAMano, setRepartoAMano] = useState<FilaLote[] | undefined>(undefined);
  const [repartidoDeNuevo, setRepartidoDeNuevo] = useState(false);
  const montado = useRef(true);
  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);

  function elegirProducto(id: string) {
    if (id === productoId) return;
    setProductoId(id);
    clave.editar();
    setFilasLote([]);
    olvidarReparto();
  }

  function cambiarCantidad(valor: number) {
    if (valor === cantidad) return;
    setCantidad(valor);
    clave.editar();
    olvidarReparto();
  }

  function olvidarReparto() {
    setRepartoAMano(undefined);
    setRepartidoDeNuevo(false);
  }

  /** "Cargar otro" tras un corte: el formulario vuelve a arrancar. */
  async function vaciar() {
    setProductoId(productos[0]?.id ?? "");
    setCantidad(1);
    setMotivo(motivoInicial ?? "");
    setNota("");
    setFilasLote([]);
    olvidarReparto();
    setVersion((v) => v + 1);
    // Lo que quizá ya salió tiene que verse en los "quedan".
    await releerLotes(() => {});
  }

  /** Qué hacer con el reparto ante la lista recién leída: conservarlo si se
   * hizo a mano y sus pedidos siguen estando; si no, repartir de nuevo. */
  function conservarReparto(nuevos: LoteConStockDeProducto[]) {
    const antes = lotesDeProducto(lotes, productoId);
    const despues = lotesDeProducto(nuevos, productoId);
    const aMano =
      loteUnicoConStock(antes) === null &&
      antes.length > 0 &&
      firmaReparto(filasLote) !== firmaReparto(repartirCantidadEntreLotes(cantidad, antes));
    const sirve =
      pedidosConBotellas(despues).length !== 1 &&
      filasLote.every((f) => f.loteId === null || despues.some((l) => l.loteId === f.loteId));
    setRepartoAMano(aMano && sirve ? filasLote : undefined);
    setRepartidoDeNuevo(aMano && !sirve);
  }

  async function releerLotes(alLlegar: (nuevos: LoteConStockDeProducto[]) => void) {
    setActualizando(true);
    let reloj: ReturnType<typeof setTimeout> | undefined;
    try {
      const { data, errorStock } = await Promise.race([
        leerLotesConStock(createClient()),
        new Promise<never>((_, rechazar) => {
          reloj = setTimeout(() => rechazar(new Error("sin respuesta")), ESPERA_LECTURA_MS);
        }),
      ]);
      // Sin los costos las cantidades sirven igual.
      if (errorStock) {
        guardado.fallar(ERROR_AL_ACTUALIZAR);
        return;
      }
      alLlegar(data);
      setLotes(data);
      setSinPedidos(false);
      setFilasLote([]);
      setVersion((v) => v + 1);
    } catch {
      guardado.fallar(ERROR_AL_ACTUALIZAR);
    } finally {
      clearTimeout(reloj);
      setActualizando(false);
    }
  }

  async function corregirCantidad() {
    guardado.descartarAviso();
    await releerLotes(conservarReparto);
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
    return {
      p_producto_id: productoId,
      p_motivo: motivo,
      p_filas: filasParaInsertar(),
      p_nota: nota.trim() || undefined,
      p_permitir_negativo: false,
    };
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

  const recordarFoco = useDevolverFoco(guardado.ocupado);

  // El aviso aparece al final del formulario: se trae a la vista, con sus dos
  // botones por encima de la barra de abajo.
  const cajaAviso = useRef<HTMLDivElement>(null);
  const avisoNuevo = vencido ? null : guardado.aviso;
  useEffect(() => {
    if (!avisoNuevo) return;
    const sinAnimacion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    cajaAviso.current?.scrollIntoView?.({ block: "nearest", behavior: sinAnimacion ? "auto" : "smooth" });
  }, [avisoNuevo]);

  /** Se guardó y ya no se está en el formulario: no se navega; solo se
   * actualiza lo que se esté mirando. */
  function actualizarSiSeVe() {
    if (["/stock", "/stock/movimientos"].includes(window.location.pathname)) router.refresh();
  }

  async function guardarMovimiento(intento: Intento) {
    recordarFoco();
    if (!guardado.empezar()) return;
    try {
      const { error: insertError } = await guardarUnaVez(
        createClient(),
        clave.clave(),
        "registrar_egreso_manual",
        intento,
      );
      const que = clave.recibir(insertError, intento, EN_MOVIMIENTOS);

      if (!montado.current) {
        if (!insertError) actualizarSiSeVe();
        return;
      }

      if (insertError) {
        // El mensaje, "Reintentar" y "Cargar otro" los pone la clave.
        if (que === "corte" || que === "ya_guardada") return;
        const filas = intento.p_filas as FilaEgreso[];
        const aviso = avisoStockEgreso(insertError, {
          producto: productos.find((p) => p.id === intento.p_producto_id)?.nombre ?? "el producto",
          cantidad: filas.reduce((total, fila) => total + fila.cantidad, 0),
          lotes,
        });
        if (aviso !== null) {
          guardado.avisar({ mensaje: aviso, intento });
          return;
        }
        guardado.fallar(traducirErrorRpc(insertError.message, ERRORES, "") || ERROR_AL_GUARDAR);
        return;
      }

      guardado.completar();
      router.push("/stock");
      router.refresh();
    } finally {
      guardado.liberar();
    }
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (actualizando) return;
    guardado.limpiarError();
    setRepartidoDeNuevo(false);

    // Reintentar manda exactamente lo mismo: ni valida ni relee stock.
    const pendiente = clave.envioAReintentar();
    if (pendiente) {
      await guardarMovimiento(pendiente);
      return;
    }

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
    // Con botellas en algún pedido, un reparto vacío no sale "sin pedido".
    const hayDeQuePedido = filasLote.length > 0 || pedidosConBotellas(lotesDeProducto(lotes, productoId)).length > 0;
    if (hayDeQuePedido && hayDescuadre(filasLote, cantidad)) {
      guardado.fallar("Revisá de qué pedido sale: las cantidades por pedido no suman el total.");
      return;
    }

    await guardarMovimiento(intentoActual(motivo));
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
        {/* Mientras se envía no se puede cambiar nada de lo que se mandó. */}
        <CamposBloqueables bloqueado={guardado.ocupado || actualizando}>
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
              <CantidadStepper value={cantidad} onChange={cambiarCantidad} min={1} disableAtMin={false} />
            </div>
            {productoId && (
              <SelectorLote
                key={`${productoId}:${version}`}
                cantidad={cantidad}
                lotes={lotesDeProducto(lotes, productoId)}
                initial={repartoAMano}
                onChange={setFilasLote}
                onManual={clave.editar}
              />
            )}
            {repartidoDeNuevo && <Aviso role="status">{REPARTIDO_DE_NUEVO}</Aviso>}
            {sinPedidos && (
              <Aviso role="alert">No se pudo cargar de qué pedido sale. Recargá la página.</Aviso>
            )}
          </SeccionForm>

          <SeccionForm titulo="¿Por qué salieron?">
            <Campo id="motivo" etiqueta="Motivo">
              <Selector
                value={motivo}
                onChange={(event) => {
                  setMotivo(event.target.value as MotivoEgreso | "");
                  clave.editar();
                }}
              >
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
                onChange={(event) => {
                  setNota(event.target.value);
                  clave.editar();
                }}
                placeholder="Ej. rotura"
              />
            </Campo>
          </SeccionForm>
        </CamposBloqueables>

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
          <div ref={cajaAviso} className="scroll-mb-28 lg:scroll-mb-6">
            <Aviso role="alert">
              <p className="text-[15px]">{avisoVisible.mensaje}</p>
              <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  onClick={() => void corregirCantidad()}
                  disabled={guardado.ocupado}
                  className="min-h-12 flex-1 rounded-xl border border-primary bg-surface px-3 text-[16px] font-semibold text-primary disabled:opacity-45"
                >
                  Corregir cantidad
                </button>
                <BotonAccion
                  onClick={() => {
                    void guardarMovimiento({ ...avisoVisible.intento, p_permitir_negativo: true });
                  }}
                  cargando={guardado.ocupado}
                  textoCargando="Guardando…"
                  className="min-h-12 flex-1 rounded-xl bg-accent px-3 text-[16px] font-semibold text-primary-foreground disabled:opacity-45"
                >
                  Guardar igual
                </BotonAccion>
              </div>
            </Aviso>
          </div>
        )}

        <ErrorDeGuardado
          error={guardado.error}
          guardado={clave}
          ocupado={guardado.ocupado}
          onCargarOtro={() => {
            guardado.limpiarError();
            clave.cargarOtro(() => void vaciar());
          }}
        />

        <AccionesForm
          etiqueta={clave.reintentar ? "Reintentar" : "Guardar egreso"}
          cargando={guardado.ocupado || actualizando}
          bloquearCancelar={guardado.ocupado}
          textoCargando={actualizando ? "Actualizando…" : undefined}
          disabled={avisoVisible !== null}
          cancelarHref="/stock"
          fija
        />
      </form>
    </div>
  );
}
