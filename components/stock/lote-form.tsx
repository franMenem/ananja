"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { FormHeaderDesktop } from "@/components/app/form-header-desktop";
import { BottomSheet } from "@/components/bottom-sheet";
import { BotonAccion } from "@/components/boton-accion";
import { CantidadStepper } from "@/components/cantidad-stepper";
import { AccionesForm } from "@/components/ui/acciones-form";
import { CamposBloqueables } from "@/components/ui/campos-bloqueables";
import { ErrorDeGuardado } from "@/components/ui/error-de-guardado";
import { useDevolverFoco } from "@/components/ui/use-devolver-foco";
import { useClaveGuardado } from "@/components/ui/use-clave-guardado";
import { Campo, Entrada, MensajeError } from "@/components/ui/campo";
import { SeccionForm } from "@/components/ui/seccion-form";
import { Tarjeta } from "@/components/ui/tarjeta";
import { useProveedor } from "@/components/stock/proveedor-context";
import { SetFormHeader } from "@/components/page-header-context";
import {
  CostosLoteCampos,
  type AceiteHeredado,
  type EtiquetaInsumoLote,
  type TanqueAceiteHint,
  type UltimasComprasEtiquetas,
} from "@/components/stock/costos-lote-campos";
import { RevisionPedido } from "@/components/stock/revision-pedido";
import { calcularConsumoLote } from "@/lib/dominio/calculos";
import type { PorcentajesLote, RecetaEtiquetaConInsumo } from "@/lib/dominio/costos-lote";
import { listarInsumosActivos, listarRecetas, type Insumo, type Receta } from "@/lib/data/insumos";
import { hoyISO } from "@/lib/fechas";
import { formatCantidadConUnidad } from "@/lib/dominio/insumos";
import {
  camposCostosLoteInvalidos,
  construirEntradaPedido,
  construirPCostosLote,
  mensajeCamposInvalidos,
  mensajeErrorLote,
  prefillCostosLote,
  type CostosLoteState,
  type LoteCostoRow,
  type RedondeoCosto,
  type RevisionRecordada,
} from "@/lib/dominio/lotes";
import { EN_PEDIDOS } from "@/lib/dominio/corte";
import type { ArgsUnaVez } from "@/lib/guardar-una-vez";
import { parseMontoInput } from "@/lib/money";
import { argsCrearLote, crearLote } from "@/lib/lotes";
import { createClient } from "@/lib/supabase/client";
import { useVendedorActual } from "@/lib/vendedor-actual";
import { AvisoCarga } from "@/components/ui/aviso-carga";
import { useCarga } from "@/components/ui/use-carga";
import { useGuardadoConAviso } from "@/components/ui/use-guardado-con-aviso";
import type { Tables } from "@/lib/types";

type Producto = Pick<Tables<"productos">, "id" | "nombre" | "presentacion_ml">;

type LoteFormProps = {
  productos: Producto[];
  /** Costos del último lote con costos cargados, para prefijar "Costos del
   * pedido" (README ítem 1 del build de Producción) — `[]` si ningún lote
   * tiene costos todavía. */
  ultimoLoteCostos?: LoteCostoRow[];
  /** % de ganancia/mayorista/minorista del lote de producción MÁS
   * RECIENTE (tenga costos o no) — mismo criterio que `crear_lote` cuando
   * no se le manda ningún % — para prefijar "Precios" en "Costos del
   * pedido". `null` sin ningún lote todavía (el primero de la app), quedan
   * en el default 30/15/40 (`costosLoteStateVacio`). */
  ultimoLotePcts?: PorcentajesLote | null;
  /** % de transporte / IVA vigentes del lote más reciente — mismo criterio
   * que `ultimoLotePcts`. */
  ultimoLoteTransportePct?: number | null;
  ultimoLoteIvaPct?: number | null;
  ultimoLotePrecioIncluyeIva?: boolean | null;
  /** "el proveedor cobró el envasado sin IVA" del lote más reciente (0038). */
  ultimoLoteEnvaseCobradoSinIva?: boolean | null;
  /** Dólar (ARS por USD) y precio del litro de aceite en USD del lote de
   * producción MÁS RECIENTE que los tenga cargados (0030) — mismo criterio
   * de herencia que `crear_lote` cuando `p_costos` no los manda, para
   * prefijar "Aceite" en "Costos del pedido". `null` sin ningún lote
   * todavía con dólar cargado. */
  ultimoLoteDolarCentavos?: number | null;
  ultimoLotePrecioLitroAceiteUsdCentavos?: number | null;
  /** Fecha (YYYY-MM-DD) del lote del que salen `ultimoLoteDolarCentavos`/
   * `ultimoLotePrecioLitroAceiteUsdCentavos` — para el aviso "¿lo
   * actualizás?" mientras el dueño no toque esos campos (ver
   * `AceiteHeredado`, riesgo real: `crear_lote` los hereda EN SILENCIO si
   * no se los manda, un pedido de un mes después puede terminar costeando
   * con un dólar vencido sin que nadie lo note). */
  ultimoLoteFecha?: string | null;
  /** Promedio ponderado vigente de `v_tanque_aceite`, para prefijar
   * "Precio por litro" y su hint — `null` sin ninguna compra cargada. */
  tanqueAceite?: TanqueAceiteHint;
  /** Última compra de cada insumo de etiqueta (`obtenerUltimasComprasInsumos`,
   * lib/insumos.ts) — fallback de precio cuando `ultimoLoteCostos` no trae
   * ese insumo (build "insumos en cero"), y fuente del hint
   * "Precio de la última compra — 05/09" en `CostosLoteCampos`. */
  ultimasComprasEtiquetas?: UltimasComprasEtiquetas;
};

/** Todo lo que manda un guardado: el aviso y el reintento lo guardan entero. */
type Intento = ArgsUnaVez<"crear_lote">;

/** Para saber si cambió algo de los costos: el mismo monto escrito de otra
 * forma (el campo lo reformatea al salir) no cuenta. */
const firmaCostos = (costos: CostosLoteState) =>
  JSON.stringify(costos, (_, v) => (typeof v === "string" ? (parseMontoInput(v) ?? v) : v));

type InsumoAlert = {
  insumo: string;
  insumoId: string;
  disponible: number | null;
  intento: Intento;
};

/**
 * "Nuevo pedido al proveedor":
 * alta de un lote de producción con varias presentaciones a la vez (un
 * stepper por producto — en Ananja, 500 ml y 250 ml), fecha, nota y,
 * opcionalmente, los costos reales del pedido ("Costos del pedido":
 * precio por litro de aceite, por etiqueta, por envase de cada
 * presentación, transporte y otros — ver `CostosLoteCampos`). Todo lo de
 * costos es opcional: el lote se puede guardar sin ellos y completarlos
 * después desde `/stock/lotes/[id]/costos`. Al confirmar llama a
 * `crear_lote` con `p_items` = solo los productos con cantidad > 0 y
 * `p_costos` = lo cargado en "Costos del pedido" (`construirPCostosLote`,
 * `null` si no se cargó nada) — ver
 * `supabase/migrations/0028_costos_por_lote.sql`.
 *
 * Desde la tanda de insumos: antes de guardar muestra un resumen de cuánto va a descontar de
 * cada insumo según receta (`calcularConsumoLote`, mismo espejo que usa
 * `crear_lote` — supabase/migrations/0017_insumos.sql), recalculado en
 * cada cambio de cantidad. Si el RPC falla con `INSUMO_INSUFICIENTE`
 * (algún insumo quedaría negativo), se ofrece "Guardar igual" en un
 * `BottomSheet` — mismo flujo que `STOCK_INSUFICIENTE` en
 * `components/comprobante-form.tsx`.
 */
export function LoteForm(props: LoteFormProps) {
  // "Cargar otro" tras un corte: el formulario arranca de cero.
  const [vez, setVez] = useState(0);
  return <Formulario key={vez} {...props} onVaciar={() => setVez((v) => v + 1)} />;
}

function Formulario({
  onVaciar,
  productos,
  ultimoLoteCostos = [],
  ultimoLotePcts = null,
  ultimoLoteTransportePct = null,
  ultimoLoteIvaPct = null,
  ultimoLotePrecioIncluyeIva = null,
  ultimoLoteEnvaseCobradoSinIva = null,
  ultimoLoteDolarCentavos = null,
  ultimoLotePrecioLitroAceiteUsdCentavos = null,
  ultimoLoteFecha = null,
  tanqueAceite = null,
  ultimasComprasEtiquetas = null,
}: LoteFormProps & { onVaciar: () => void }) {
  const router = useRouter();
  const proveedor = useProveedor();
  const { vendedor, loading: vendedorLoading } = useVendedorActual();

  const [cantidades, setCantidades] = useState<Record<string, number>>(() =>
    Object.fromEntries(productos.map((p) => [p.id, 0])),
  );
  const [fecha, setFecha] = useState(hoyISO());
  const [nota, setNota] = useState("");
  // Aviso "insumo insuficiente" → "Guardar igual" (ver `use-guardado-con-aviso.ts`).
  const guardado = useGuardadoConAviso<InsumoAlert>();
  // Clave contra duplicados: un corte se reintenta mandando lo mismo.
  const clave = useClaveGuardado<Intento>();
  const saving = guardado.ocupado;
  const error = guardado.error;
  const recordarFoco = useDevolverFoco(saving);
  // Catálogos para la vista previa de consumo y de costo de etiquetas. Si
  // fallan NO se bloquea el guardado: el descuento real lo calcula
  // `crear_lote` en la base (y avisa INSUMO_INSUFICIENTE); solo falta la
  // vista previa. Por eso se avisa y se ofrece reintentar.
  const { estado: catalogos, reintentar: reintentarCatalogos } = useCarga(async () => {
    const supabase = createClient();
    const [recetasResult, insumosResult] = await Promise.all([listarRecetas(supabase), listarInsumosActivos(supabase)]);
    return {
      data: { recetas: recetasResult.data, insumos: insumosResult.data },
      error: recetasResult.error || insumosResult.error ? "No se pudo cargar el consumo de insumos." : null,
    };
  });
  const recetas: Receta[] = useMemo(() => (catalogos.tipo === "listo" ? catalogos.datos.recetas : []), [catalogos]);
  const insumos: Insumo[] = useMemo(() => (catalogos.tipo === "listo" ? catalogos.datos.insumos : []), [catalogos]);
  // La hoja sigue abierta mientras corre "Guardar igual": el loader se ve en
  // el botón que se tocó.
  const insumoAlert = guardado.avisoVisible;
  const [costos, setCostos] = useState<CostosLoteState>(() =>
    prefillCostosLote(
      ultimoLoteCostos,
      productos.map((p) => p.id),
      {
        pcts: ultimoLotePcts,
        transportePct: ultimoLoteTransportePct,
        ivaPct: ultimoLoteIvaPct,
        precioIncluyeIva: ultimoLotePrecioIncluyeIva,
        envaseCobradoSinIva: ultimoLoteEnvaseCobradoSinIva,
        tanquePrecioLitroAceiteCentavos: tanqueAceite?.costoPromedioCentavosPorLitro ?? null,
        dolarCentavos: ultimoLoteDolarCentavos,
        precioLitroAceiteUsdCentavos: ultimoLotePrecioLitroAceiteUsdCentavos,
        ultimasComprasEtiquetas,
      },
    ),
  );
  const [revisando, setRevisando] = useState(false);
  // Los montos reales puestos en la revisión sobreviven a volver a editar.
  const [recordada, setRecordada] = useState<RevisionRecordada | null>(null);

  const hayAlMenosUno = Object.values(cantidades).some((c) => c > 0);

  // Presentaciones con cantidad > 0 — las únicas que piden envase propio en
  // "Costos del pedido" y las que entran en la vista previa de costo/precio.
  const productosConCantidad = useMemo(
    () =>
      productos
        .filter((p) => (cantidades[p.id] ?? 0) > 0)
        .map((p) => ({
          productoId: p.id,
          nombre: p.nombre,
          presentacionMl: p.presentacion_ml,
          cantidad: cantidades[p.id],
        })),
    [productos, cantidades],
  );

  // Dólar/USD del pedido anterior — para el aviso "¿lo actualizás?" de
  // CostosLoteCampos mientras el dueño no toque esos campos (ver
  // AceiteHeredado). `null` sin ningún pedido anterior con dólar cargado.
  const aceiteHeredado: AceiteHeredado = useMemo(() => {
    if (!ultimoLoteFecha) return null;
    if (ultimoLoteDolarCentavos == null && ultimoLotePrecioLitroAceiteUsdCentavos == null) {
      return null;
    }
    return {
      fecha: ultimoLoteFecha,
      dolarCentavos: ultimoLoteDolarCentavos,
      usdCentavos: ultimoLotePrecioLitroAceiteUsdCentavos,
    };
  }, [ultimoLoteFecha, ultimoLoteDolarCentavos, ultimoLotePrecioLitroAceiteUsdCentavos]);

  // Recetas de insumo tipo 'etiqueta' (producto, insumo, cantidad por
  // botella) — lo que necesita `CostosLoteCampos` para calcular el costo de
  // etiqueta de cada presentación (frente y retro son insumos DISTINTOS,
  // ver supabase/migrations/0017_insumos.sql § seed).
  const recetasEtiqueta: RecetaEtiquetaConInsumo[] = useMemo(
    () =>
      recetas
        .filter((r) => insumos.find((i) => i.id === r.insumo_id)?.tipo === "etiqueta")
        .map((r) => ({ productoId: r.producto_id, insumoId: r.insumo_id, cantidad: r.cantidad })),
    [recetas, insumos],
  );

  // Insumos de etiqueta distintos usados por las presentaciones con
  // cantidad > 0 — una fila de precio + envío por cada uno en pantalla.
  const etiquetaInsumos: EtiquetaInsumoLote[] = useMemo(() => {
    const idsUsados = new Set(productosConCantidad.map((p) => p.productoId));
    const vistos = new Set<string>();
    const resultado: EtiquetaInsumoLote[] = [];
    for (const r of recetasEtiqueta) {
      if (!idsUsados.has(r.productoId) || vistos.has(r.insumoId)) continue;
      const insumo = insumos.find((i) => i.id === r.insumoId);
      if (!insumo) continue;
      vistos.add(r.insumoId);
      resultado.push({ insumoId: insumo.id, nombre: insumo.nombre });
    }
    return resultado;
  }, [recetasEtiqueta, insumos, productosConCantidad]);

  // Resumen de consumo en vivo — recalculado en cada cambio de cantidad,
  // sin ningún request adicional (calcularConsumoLote es puro TS).
  const consumo = useMemo(() => {
    if (recetas.length === 0) return [];
    const items = productos
      .filter((p) => (cantidades[p.id] ?? 0) > 0)
      .map((p) => ({ producto_id: p.id, cantidad: cantidades[p.id] }));
    return calcularConsumoLote(
      items,
      recetas.map((r) => ({
        producto_id: r.producto_id,
        insumo_id: r.insumo_id,
        cantidad: r.cantidad,
      })),
    );
  }, [cantidades, productos, recetas]);

  // Misma entrada que la vista previa en vivo — la usa "Revisá el pedido".
  const entradaPedido = useMemo(
    () =>
      construirEntradaPedido({
        state: costos,
        items: productosConCantidad,
        recetasEtiqueta,
        etiquetaInsumoIds: etiquetaInsumos.map((e) => e.insumoId),
        precioLitroTanqueCentavos: tanqueAceite?.costoPromedioCentavosPorLitro ?? null,
      }),
    [costos, productosConCantidad, recetasEtiqueta, etiquetaInsumos, tanqueAceite],
  );

  function cargarOtro() {
    guardado.limpiarError();
    clave.cargarOtro(onVaciar);
  }

  /** `redondeos`: los montos reales confirmados en "Revisá el pedido". */
  function armarIntento(redondeos: RedondeoCosto[]): Intento {
    const items = productos
      .filter((p) => (cantidades[p.id] ?? 0) > 0)
      .map((p) => ({ producto_id: p.id, cantidad: cantidades[p.id] }));
    return argsCrearLote({
      fecha,
      nota: nota.trim() || null,
      items,
      permitirNegativo: false,
      costos: construirPCostosLote(
        costos,
        items.map((i) => i.producto_id),
        etiquetaInsumos.map((e) => e.insumoId),
        redondeos,
      ),
    });
  }

  async function enviar(intento: Intento) {
    if (!guardado.empezar()) return;
    recordarFoco();
    try {
      const supabase = createClient();
      const { data: rpcData, error: rpcError } = await crearLote(supabase, clave.clave(), intento);
      const que = clave.recibir(rpcError, intento, EN_PEDIDOS);

      if (rpcError) {
        // El mensaje, "Reintentar" y "Cargar otro" los pone la clave.
        if (que === "corte" || que === "ya_guardada") return;
        if (rpcError.message === "INSUMO_INSUFICIENTE") {
          let detail: { insumo?: string; insumo_id?: string; disponible?: number } = {};
          try {
            detail = JSON.parse(rpcError.details ?? "{}");
          } catch {
            // sin detalle parseable, se muestra sin números
          }
          guardado.avisar({
            insumo: detail.insumo ?? "un insumo",
            insumoId: detail.insumo_id ?? "",
            disponible: typeof detail.disponible === "number" ? detail.disponible : null,
            intento,
          });
          return;
        }
        guardado.fallar(mensajeErrorLote(rpcError.message, rpcError.details));
        return;
      }

      // Al detalle del lote recién creado (no a /stock) para que el dueño
      // vea de una el costo de la botella si cargó "Costos del pedido", o
      // el aviso "Completar costos de este pedido" si no.
      const loteId = (rpcData as { lote_id?: string } | null)?.lote_id;
      guardado.completar();
      router.push(loteId ? `/stock/lotes/${loteId}` : "/stock");
      router.refresh();
    } finally {
      // No-op si la máquina ya salió de `enviando` (aviso, error o `completar()`).
      guardado.liberar();
    }
  }

  /** "Guardar igual": manda lo que se avisó, sin releer el formulario. */
  async function guardarIgual() {
    const intento = guardado.avisoVisible?.intento;
    if (intento) await enviar({ ...intento, p_permitir_negativo: true });
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    guardado.limpiarError();

    // Reintentar manda exactamente lo mismo: ni valida ni revisa de nuevo.
    const pendiente = clave.envioAReintentar();
    if (pendiente) {
      await enviar(pendiente);
      return;
    }

    if (!hayAlMenosUno) {
      guardado.fallar("Cargá al menos una cantidad.");
      return;
    }
    if (!fecha) {
      guardado.fallar("Ingresá la fecha del pedido.");
      return;
    }

    // Algo escrito que no se entiende ("1520*") no se guarda como "no
    // cargado": crear_lote heredaría el dólar/los % del pedido anterior.
    const invalidos = camposCostosLoteInvalidos(
      costos,
      productosConCantidad.map((p) => p.productoId),
      etiquetaInsumos.map((e) => e.insumoId),
    );
    if (invalidos.length > 0) {
      guardado.fallar(mensajeCamposInvalidos(invalidos));
      return;
    }

    // Con costos cargados, antes de guardar se pasa por "Revisá el pedido"
    // (0038); sin costos no hay nada que revisar.
    const hayCostos =
      construirPCostosLote(
        costos,
        productosConCantidad.map((p) => p.productoId),
        etiquetaInsumos.map((e) => e.insumoId),
      ) !== null;
    if (hayCostos) {
      setRevisando(true);
      window.scrollTo({ top: 0 });
      return;
    }

    await enviar(armarIntento([]));
  }

  return (
    <div className="flex flex-col gap-5 pb-8">
      <SetFormHeader
        title={`Nuevo pedido ${proveedor.a}`}
        backHref="/stock/lotes"
        backLabel="Volver a pedidos"
      />
      <FormHeaderDesktop />
      <p className="-mt-2 text-[15px] text-text-muted">¿Qué botellas se produjeron y cuánto costó?</p>

      {revisando && (
        <RevisionPedido
          entrada={entradaPedido}
          etiquetaNombres={Object.fromEntries(etiquetaInsumos.map((e) => [e.insumoId, e.nombre]))}
          otrosDescripcion={costos.otrosDescripcion}
          saving={saving}
          error={error?.mensaje ?? null}
          lugar={error?.lugar}
          recordada={recordada}
          onVolver={(memoria) => {
            setRecordada(memoria);
            guardado.limpiarError();
            setRevisando(false);
          }}
          onConfirmar={(redondeos, memoria) => {
            // El aviso de insumo también vuelve a editar, sin pasar por `onVolver`.
            setRecordada(memoria);
            void enviar(clave.envioAReintentar() ?? armarIntento(redondeos));
          }}
          guardado={clave}
          reintentar={clave.reintentar}
          onCargarOtro={cargarOtro}
          onEditar={clave.editar}
        />
      )}

      <form onSubmit={handleSubmit} hidden={revisando} className="flex flex-col gap-5">
        <CamposBloqueables bloqueado={saving}>
          <SeccionForm titulo="Cantidades por tamaño" descripcion="¿Cuántas botellas de cada tamaño?">
            <div className="flex flex-col">
              {productos.map((producto) => (
                <div
                  key={producto.id}
                  className="flex min-w-0 items-center justify-between gap-3 border-b border-border py-3 first:pt-0 last:border-b-0"
                >
                  <span className="min-w-0 truncate text-[16px] text-text" title={producto.nombre}>
                    {producto.nombre}
                  </span>
                  <div className="shrink-0">
                    <CantidadStepper
                      value={cantidades[producto.id] ?? 0}
                      onChange={(value) => {
                        if (value !== (cantidades[producto.id] ?? 0)) clave.editar();
                        setCantidades((prev) => ({ ...prev, [producto.id]: value }));
                      }}
                      ariaLabelSufijo={` de ${producto.nombre}`}
                      disableAtMin={false}
                    />
                  </div>
                </div>
              ))}
            </div>
            {catalogos.tipo === "error" && (
              <div className="flex flex-col gap-1">
                <AvisoCarga mensaje={catalogos.mensaje} onReintentar={reintentarCatalogos} />
                <p className="text-[14px] leading-snug text-text-muted">
                  Podés guardar igual, pero no vas a ver cuánto va a descontar ni el costo de las etiquetas hasta que cargue.
                </p>
              </div>
            )}
            {consumo.length > 0 && (
              <p className="text-[14px] leading-snug text-text">
                Va a descontar:{" "}
                {consumo
                  .map((c) => {
                    const insumo = insumos.find((i) => i.id === c.insumo_id);
                    return insumo
                      ? `${formatCantidadConUnidad(c.cantidad, insumo.unidad)} de ${insumo.nombre.toLowerCase()}`
                      : formatCantidadConUnidad(c.cantidad, "unidad");
                  })
                  .join(", ")}
                .
              </p>
            )}
            <Campo id="fecha" etiqueta="Fecha del pedido">
              <Entrada
                type="date"
                required
                value={fecha}
                onChange={(event) => {
                  setFecha(event.target.value);
                  clave.editar();
                }}
                className="tabular-nums"
              />
            </Campo>
          </SeccionForm>

          {productosConCantidad.length > 0 ? (
            <CostosLoteCampos
              items={productosConCantidad}
              recetasEtiqueta={recetasEtiqueta}
              etiquetas={etiquetaInsumos}
              value={costos}
              onChange={(nuevos) => {
                // Los montos se reformatean al salir del campo: eso no es editar.
                if (firmaCostos(nuevos) !== firmaCostos(costos)) clave.editar();
                setCostos(nuevos);
              }}
              tanqueAceite={tanqueAceite}
              aceiteHeredado={aceiteHeredado}
              ultimasComprasEtiquetas={ultimasComprasEtiquetas}
            />
          ) : (
            <p className="text-[14px] leading-snug text-text-muted">
              Cargá las cantidades y te pedimos los costos. Se puede cargar el costo del pedido
              ahora, o completarlo después desde el detalle del pedido.
            </p>
          )}

          <Tarjeta className="flex flex-col gap-4">
            <Campo id="nota" etiqueta="Nota" opcional>
              <Entrada
                type="text"
                value={nota}
                onChange={(event) => {
                  setNota(event.target.value);
                  clave.editar();
                }}
                placeholder="Ej. producción semana 35"
              />
            </Campo>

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
          </Tarjeta>
        </CamposBloqueables>

        <ErrorDeGuardado error={error} guardado={clave} ocupado={saving} onCargarOtro={cargarOtro} />

        <AccionesForm
          etiqueta={clave.reintentar ? "Reintentar" : "Guardar pedido"}
          cargando={saving}
          cancelarHref="/stock/lotes"
          fija
        />
      </form>

      <BottomSheet
        open={insumoAlert !== null}
        ariaLabel="Insumo insuficiente"
        variant="accent"
        onClose={() => {
          guardado.descartarAviso();
          setRevisando(false);
        }}
        bloqueada={saving}
      >
        {insumoAlert && (() => {
          const consumoInsumo = consumo.find((c) => c.insumo_id === insumoAlert.insumoId)?.cantidad;
          const unidad = insumos.find((i) => i.id === insumoAlert.insumoId)?.unidad;
          // Con varios tamaños usando el insumo, lo que informa la base ya
          // descontó los anteriores: la cuenta "queda en" no cerraría.
          const compartido =
            new Set(
              recetas
                .filter((r) => r.insumo_id === insumoAlert.insumoId && productosConCantidad.some((p) => p.productoId === r.producto_id))
                .map((r) => r.producto_id),
            ).size > 1;
          return (
            <>
              <span className="text-[14px] font-medium text-accent">
                Insumo insuficiente
              </span>
              <p className="mt-3 font-display text-[20px] leading-[1.3] text-text">
                {insumoAlert.disponible === null || !consumoInsumo || !unidad ? (
                  // Sin los números no se inventan: solo qué insumo falta.
                  <>No alcanza {insumoAlert.insumo} para este pedido. Si guardás igual, queda en negativo.</>
                ) : compartido ? (
                  <>
                    {insumoAlert.disponible < 0
                      ? `Hay ${formatCantidadConUnidad(insumoAlert.disponible, unidad)} de ${insumoAlert.insumo}.`
                      : `No alcanza ${insumoAlert.insumo}.`}{" "}
                    Este pedido necesita {formatCantidadConUnidad(consumoInsumo, unidad)}. Si guardás igual,
                    queda en negativo.
                  </>
                ) : (
                  <>
                    Hay {formatCantidadConUnidad(insumoAlert.disponible, unidad)} de {insumoAlert.insumo}. Este
                    pedido necesita {formatCantidadConUnidad(consumoInsumo, unidad)}. Si guardás igual, queda en{" "}
                    <span className={insumoAlert.disponible < consumoInsumo ? "text-accent" : undefined}>
                      {formatCantidadConUnidad(insumoAlert.disponible - consumoInsumo, unidad)}
                    </span>
                    .
                  </>
                )}
              </p>
              <div className="mt-5 flex gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    guardado.descartarAviso();
                    setRevisando(false);
                  }}
                  className="min-h-11 flex-1 border border-primary px-4 text-[16px] font-medium text-primary disabled:opacity-45 rounded-xl"
                >
                  Revisar cantidades
                </button>
                <BotonAccion
                  onClick={() => void guardarIgual()}
                  cargando={saving}
                  className="min-h-11 flex-1 bg-accent px-4 text-[16px] font-medium text-primary-foreground"
                >
                  Guardar igual
                </BotonAccion>
              </div>
            </>
          );
        })()}
      </BottomSheet>
    </div>
  );
}
