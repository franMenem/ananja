"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useCargasParecidas } from "@/components/revendedores/aviso-carga-repetida";
import { useGuardadoConAviso } from "@/components/ui/use-guardado-con-aviso";
import { useDevolverFoco } from "@/components/ui/use-devolver-foco";
import { useClaveGuardado } from "@/components/ui/use-clave-guardado";
import type { FilaLote } from "@/components/lotes/selector-lote";
import type { FilaRevision, ItemEntrega } from "@/components/revendedores/entrega/tipos";
import { busquedaDeEntrega } from "@/lib/dominio/cargas-parecidas";
import {
  devolverTodo,
  devolverTodoDeProducto,
  itemsDeDevolucion,
  primerExceso,
  type PedidoEnPoder,
} from "@/lib/dominio/devolucion";
import { avisoStock, type AvisoStock, mensajeFaltaDegustacion } from "@/lib/dominio/aviso-stock";
import { buscarProductoConLotesDescuadrados } from "@/lib/dominio/comprobantes";
import { enLaFeria, enLaFicha, esCorte } from "@/lib/dominio/corte";
import { guardarUnaVez, resultadoDeGuardar, type ArgsUnaVez } from "@/lib/guardar-una-vez";
import { traducirErrorRpc } from "@/lib/dominio/errores-rpc";
import { ERRORES_FERIA_EN_VENTA_PROPIA, mensajeErrorFeria } from "@/lib/dominio/feria";
import { itemsDegustacionFeria, totalDegustacion } from "@/lib/dominio/feria-admin";
import { argsDegustacion, feriaCargarDegustacion } from "@/lib/ferias";
import { formatFechaSinAnio, hoyISO } from "@/lib/fechas";
import type { LoteConStockDeProducto } from "@/lib/dominio/lotes-disponibles";
import { fusionarFilasDuplicadas } from "@/lib/dominio/lotes-split";
import { formatMontoDisplay, parseMontoInput } from "@/lib/money";
import { ERRORES_DEVOLUCION } from "@/lib/dominio/devolucion";
import { envase } from "@/lib/negocio";
import { createClient } from "@/lib/supabase/client";
import type { Tables } from "@/lib/types";
import { type TipoEntrega } from "@/lib/dominio/tipo-entrega";

const ERRORES_RPC: Record<string, string> = {
  REVENDEDOR_INVALIDO: "Este vendedor ya no es revendedor.",
  NO_AUTORIZADO: "No tenés permiso para esto.",
  LOTE_INVALIDO: "Hubo un problema con el pedido elegido. Revisá el reparto por pedido y probá de nuevo.",
  ITEM_DUPLICADO: "Hubo un problema con el pedido elegido. Revisá el reparto por pedido y probá de nuevo.",
  COSTO_INVALIDO: `Revisá cuánto le cobrás por ${envase(1)}: tiene que ser mayor a cero.`,
  PRECIO_SUGERIDO_INVALIDO: "Revisá el precio de venta sugerido: tiene que ser mayor a cero.",
  ...ERRORES_FERIA_EN_VENTA_PROPIA,
  ...ERRORES_DEVOLUCION,
};

const ERROR_AL_GUARDAR = "No se pudo guardar. Probá de nuevo.";
// Con un corte, el mismo guardado manda las dos cosas.
const DEGUSTACION_AL_REINTENTAR = "Al reintentar también se carga la degustación.";
const DEGUSTACION_AL_GUARDAR = "Al guardar también se carga la degustación.";
// La entrega quedó y se cortó la degustación: lo que falta es solo eso.
const ENTREGA_HECHA = "La entrega ya quedó guardada. Falta la degustación.";
const ENTREGA_HECHA_SIN_DEGUSTACION = "La entrega ya quedó guardada.";
// Ya estaba guardada: este formulario no la vuelve a mandar.
const DEGUSTACION_DESDE_LA_FERIA = "La degustación no se cargó: cargala desde la feria.";

/** Todo lo que manda un guardado: el aviso lo guarda entero. */
type Intento = {
  items: ItemEntrega[];
  tipo: TipoEntrega;
  fecha: string;
  nota: string;
  degustacion: ReturnType<typeof itemsDegustacionFeria>;
};

type EnvioEntrega = { intento: Intento; args: ArgsUnaVez<"registrar_entrega_revendedor"> };
type EnvioDegustacion = { intento: Intento; args: ArgsUnaVez<"feria_cargar_degustacion"> };

/** Aviso de una devolución: la revendedora no tiene esas botellas. */
function avisoDevolucion(details: string | undefined): AvisoStock {
  let detalle: { producto?: string; disponible?: number } = {};
  try {
    detalle = JSON.parse(details ?? "{}");
  } catch {
    // sin detalle parseable, se muestra el mensaje sin números
  }
  const nombre = detalle.producto ?? "un producto";
  const disponible = typeof detalle.disponible === "number" ? Math.max(detalle.disponible, 0) : null;
  return {
    mensaje:
      disponible !== null
        ? `${nombre}: ${disponible === 1 ? "queda 1 disponible" : `quedan ${disponible} disponibles`}.`
        : `No alcanzan las ${envase(2)} de ${nombre}.`,
    disponible: null,
  };
}

/**
 * Estado + handlers de `EntregaForm` (`components/revendedores/
 * entrega-form.tsx`): un único flujo lineal — cantidades por producto (con
 * split por lote, `SelectorLote`) → "Revisá la entrega" (solo para una
 * entrega, no una devolución) → `registrar_entrega_revendedor`. Se movió tal
 * cual estaba, sin cambiar mensajes, condiciones ni el payload del RPC.
 */
/** Lo que dice el aviso de guardados sin confirmar si la entrega sí quedó. */
const FALTA_DEGUSTACION = "La degustación no se cargó: cargala desde la feria.";

export function useEntregaForm({
  vendedorId,
  productos,
  tipoInicial,
  soloDevolucion = false,
  lotesConStock,
  pedidosEnPoder,
  feriaId,
  volverHref,
  onVaciar,
}: {
  vendedorId: string;
  productos: Tables<"productos">[];
  tipoInicial: TipoEntrega;
  soloDevolucion?: boolean;
  lotesConStock: LoteConStockDeProducto[];
  /** Devolución: pedidos con botellas en poder de la revendedora, por
   * producto. Si viene, la devolución se arma por pedido (siempre con
   * `lote_id`) y no con el reparto libre de `SelectorLote`. */
  pedidosEnPoder?: Record<string, PedidoEnPoder[]>;
  /** Feria de revendedoras (0078): la entrega queda marcada "de la feria" y
   * suma a la persona como participante. Sin esto, todo igual que siempre. */
  feriaId?: string;
  /** A dónde se vuelve al guardar; por defecto, la ficha de la revendedora. */
  volverHref?: string;
  /** "Cargar otro" tras un corte: el formulario arranca de cero. */
  onVaciar?: () => void;
}) {
  const router = useRouter();
  const [tipo, setTipo] = useState<TipoEntrega>(soloDevolucion ? "devolucion" : tipoInicial);
  const [cantidades, setCantidades] = useState<Record<string, number>>(() =>
    Object.fromEntries(productos.map((p) => [p.id, 0])),
  );
  // Feria: botellas "para degustación" por producto (a cargo de Ananja, no
  // son entrega ni deuda de la revendedora). Solo se usa con `feriaId`.
  const [degustacion, setDegustacion] = useState<Record<string, number>>({});
  // Devolución por pedido: `${productoId}:${loteId}` -> cantidad a devolver.
  const [devolucion, setDevolucion] = useState<Record<string, number>>({});
  const [fecha, setFecha] = useState(hoyISO());
  const [nota, setNota] = useState("");
  // Aviso de stock → "Guardar igual" (ver `use-guardado-con-aviso.ts`). La
  // hoja se cierra al tocar "Guardar igual" (`aviso`, no `avisoVisible`).
  const guardado = useGuardadoConAviso<AvisoStock & { intento: Intento }>();
  const saving = guardado.ocupado;
  const error = guardado.error;
  const alerta = guardado.aviso;
  const [revision, setRevision] = useState<FilaRevision[] | null>(null);
  // Dos claves: la entrega y la degustación son dos guardados.
  const claveEntrega = useClaveGuardado<EnvioEntrega>();
  const claveDegustacion = useClaveGuardado<EnvioDegustacion>();
  // "corte" / "ya_guardada": la entrega se cortó (o ya estaba) y la degustación
  // ni se llegó a mandar. "entrega_hecha": quedó la entrega, se cortó la otra.
  const [degustacionSinMandar, setDegustacionSinMandar] = useState<
    "corte" | "ya_guardada" | "entrega_hecha" | null
  >(null);
  function editar() {
    claveEntrega.editar();
    claveDegustacion.editar();
  }
  // Lo que se intentó guardar mientras está a la vista "ya hay una entrega
  // igual": "Guardar igual" lo manda tal cual.
  const [pendiente, setPendiente] = useState<Intento | null>(null);
  // "Ya hay una entrega igual" (0045) — solo en entregas, no en devoluciones.
  const aviso = useCargasParecidas(vendedorId);
  // Nada cambia mientras se envía, se buscan cargas parecidas o se espera la
  // respuesta a ese aviso.
  const bloqueado = saving || aviso.buscando || aviso.parecidas !== null;
  const recordarFoco = useDevolverFoco(bloqueado);

  // Split por lote de cada producto (ver `SelectorLote`) — vacío hasta que
  // cada selector avisa el suyo, igual que en `ComprobanteForm`.
  const [lotesPorProducto, setLotesPorProducto] = useState<Record<string, FilaLote[]>>({});

  const nombrePorProducto = new Map(productos.map((p) => [p.id, p.nombre]));

  function loteDe(productoId: string, loteId: string | null) {
    if (loteId === null) return undefined;
    return lotesConStock.find((l) => l.productoId === productoId && l.loteId === loteId);
  }

  function setCantidad(productoId: string, value: number) {
    if (value !== (cantidades[productoId] ?? 0)) editar();
    setCantidades((prev) => ({ ...prev, [productoId]: value }));
  }

  function setCantidadDegustacion(productoId: string, value: number) {
    if (value !== (degustacion[productoId] ?? 0)) editar();
    setDegustacion((prev) => ({ ...prev, [productoId]: value }));
  }

  function setCantidadDevolucion(clave: string, value: number) {
    if (value !== (devolucion[clave] ?? 0)) editar();
    setDevolucion((prev) => ({ ...prev, [clave]: value }));
  }

  function handleDevolverTodo() {
    if (!pedidosEnPoder) return;
    editar();
    setDevolucion(devolverTodo(pedidosEnPoder));
  }

  function handleDevolverTodoDeProducto(productoId: string) {
    if (!pedidosEnPoder) return;
    editar();
    setDevolucion((prev) => devolverTodoDeProducto(prev, productoId, pedidosEnPoder[productoId] ?? []));
  }

  function handleLotesChange(productoId: string, filas: FilaLote[]) {
    setLotesPorProducto((prev) => ({ ...prev, [productoId]: filas }));
  }

  /** Cantidades + split por lote → filas para el RPC (sin precios). `null`
   * si hay algo para corregir (deja el error en pantalla). */
  function armarItemsBase(): ItemEntrega[] | null {
    if (tipo === "devolucion" && pedidosEnPoder) {
      const exceso = primerExceso(devolucion, pedidosEnPoder);
      if (exceso) {
        const nombre = nombrePorProducto.get(exceso.productoId) ?? "un producto";
        guardado.fallar(
          `De ${nombre} del pedido del ${formatFechaSinAnio(exceso.pedido.fecha)} solo tiene ${exceso.pedido.enPoder} en poder: no se pueden devolver ${exceso.cantidad}.`,
        );
        return null;
      }
      const itemsDevolucion = itemsDeDevolucion(devolucion, pedidosEnPoder);
      if (itemsDevolucion.length === 0) {
        guardado.fallar("Cargá al menos una cantidad.");
        return null;
      }
      return itemsDevolucion;
    }

    const productosConCantidad = productos.filter((p) => (cantidades[p.id] ?? 0) > 0);

    if (productosConCantidad.length === 0) {
      guardado.fallar("Cargá al menos una cantidad.");
      return null;
    }

    // En una devolución no hay "quedan" que respetar: sin reparto, como siempre.
    const productoDescuadrado = buscarProductoConLotesDescuadrados(
      productos,
      cantidades,
      lotesPorProducto,
      tipo === "entrega" ? lotesConStock : [],
    );
    if (productoDescuadrado) {
      guardado.fallar(
        `Revisá de qué pedido sale ${productoDescuadrado.nombre}: las cantidades por pedido no suman ${cantidades[productoDescuadrado.id] ?? 0}.`,
      );
      return null;
    }

    // Igual que en ComprobanteForm: con split por lote cargado manda una
    // fila por lote (fusionando duplicados — la RPC rechaza dos filas con
    // el mismo (producto_id, lote_id), ITEM_DUPLICADO); sin split, una sola
    // fila sin lote_id.
    const items: ItemEntrega[] = [];
    for (const p of productosConCantidad) {
      const cantidad = cantidades[p.id] ?? 0;
      const filas = lotesPorProducto[p.id];
      if (filas && filas.length > 0) {
        for (const fila of fusionarFilasDuplicadas(filas)) {
          if (fila.cantidad <= 0) continue;
          items.push({
            producto_id: p.id,
            cantidad: fila.cantidad,
            lote_id: fila.loteId ?? undefined,
          });
        }
      } else {
        items.push({ producto_id: p.id, cantidad });
      }
    }
    return items;
  }

  /** Lo que hay que reenviar tal cual tras un corte (la entrega primero; si
   * solo se cortó una carga de degustación, esa). */
  function pendienteDeReintentar(): Intento | null {
    return (claveEntrega.envioAReintentar() ?? claveDegustacion.envioAReintentar())?.intento ?? null;
  }

  function handleContinuar() {
    guardado.limpiarError();

    // Reintentar manda exactamente lo mismo: ni valida ni vuelve a revisar.
    const pendiente = pendienteDeReintentar();
    if (pendiente) {
      recordarFoco();
      void enviar(pendiente, false);
      return;
    }

    // Feria con SOLO degustación (ningún producto para vender): no hay
    // entrega que revisar ni registrar, se carga directo la degustación.
    if (
      feriaId &&
      tipo === "entrega" &&
      totalDegustacion(degustacion) > 0 &&
      productos.every((p) => (cantidades[p.id] ?? 0) === 0)
    ) {
      recordarFoco();
      void enviar(armarIntento([]), false);
      return;
    }

    const items = armarItemsBase();
    if (!items) return;

    if (tipo === "devolucion") {
      recordarFoco();
      void enviar(armarIntento(items), false);
      return;
    }

    setRevision(
      items.map((item) => {
        const lote = loteDe(item.producto_id, item.lote_id ?? null);
        const costo = lote?.costoAnanjaCentavos ?? null;
        const sugerido =
          lote?.precioMinoristaSugeridoCentavos && lote.precioMinoristaSugeridoCentavos > 0
            ? lote.precioMinoristaSugeridoCentavos
            : null;
        return {
          clave: `${item.producto_id}:${item.lote_id ?? ""}`,
          productoId: item.producto_id,
          loteId: item.lote_id ?? null,
          cantidad: item.cantidad,
          costo: costo !== null ? formatMontoDisplay(costo) : "",
          sugerido: sugerido !== null ? formatMontoDisplay(sugerido) : "",
          costoLote: costo,
          sinCostosDelLote: costo === null,
        };
      }),
    );
  }

  function actualizarFila(clave: string, campo: "costo" | "sugerido", valor: string) {
    const actual = revision?.find((f) => f.clave === clave)?.[campo] ?? "";
    // El campo reformatea al salir: con el mismo monto no es un cambio.
    if (actual.trim() === "" || valor.trim() === "" || parseMontoInput(actual) !== parseMontoInput(valor)) editar();
    setRevision((prev) =>
      prev ? prev.map((f) => (f.clave === clave ? { ...f, [campo]: valor } : f)) : prev,
    );
  }

  function handleConfirmarRevision() {
    if (!revision) return;
    guardado.limpiarError();

    // Reintentar tras un corte: va directo, sin buscar "una entrega igual"
    // (encontraría la propia).
    const pendiente = pendienteDeReintentar();
    if (pendiente) {
      recordarFoco();
      void enviar(pendiente, false);
      return;
    }

    const items: ItemEntrega[] = [];
    for (const fila of revision) {
      const nombre = nombrePorProducto.get(fila.productoId) ?? "un producto";
      const costo = parseMontoInput(fila.costo);
      if (costo === null || costo <= 0) {
        guardado.fallar(`Completá cuánto le cobrás por ${envase(1)} en ${nombre}.`);
        return;
      }
      const sugerido = fila.sugerido.trim() === "" ? null : parseMontoInput(fila.sugerido);
      if (sugerido !== null && sugerido <= 0) {
        guardado.fallar(`Revisá el precio de venta sugerido de ${nombre}.`);
        return;
      }
      if (fila.sugerido.trim() !== "" && sugerido === null) {
        guardado.fallar(`Revisá el precio de venta sugerido de ${nombre}.`);
        return;
      }
      items.push({
        producto_id: fila.productoId,
        cantidad: fila.cantidad,
        lote_id: fila.loteId ?? undefined,
        costo_ananja_unitario_centavos: costo,
        precio_sugerido_centavos: sugerido ?? undefined,
      });
    }

    void confirmarEntrega(armarIntento(items));
  }

  function armarIntento(items: ItemEntrega[]): Intento {
    return {
      items,
      tipo,
      fecha,
      nota: nota.trim(),
      degustacion: feriaId && tipo === "entrega" ? itemsDegustacionFeria(degustacion, items) : [],
    };
  }

  /** Antes de guardar la entrega, avisa si ya hay una muy parecida para esta
   * revendedora (misma fecha, producto, lote y cantidad — 0045). */
  async function confirmarEntrega(intento: Intento) {
    guardado.limpiarError();
    recordarFoco();
    setPendiente(intento);
    const busqueda = busquedaDeEntrega(
      intento.fecha,
      intento.items.map((i) => ({ productoId: i.producto_id, loteId: i.lote_id ?? null, cantidad: i.cantidad })),
    );
    if (!(await aviso.puedeGuardar(busqueda))) return;
    await enviar(intento, false);
  }

  /** "Guardar igual" de "ya hay una entrega igual". */
  function guardarAunqueParezca() {
    aviso.guardarIgual();
    if (pendiente) void confirmarEntrega(pendiente);
  }

  /** Carga la degustación de feria (si hay) con el pedido de la entrega.
   * Devuelve el error entero, o `null` si salió bien o no había nada. */
  async function cargarDegustacionDeFeria(
    intento: Intento,
  ): Promise<{ message: string; code?: string; details?: string } | null> {
    if (!feriaId || intento.degustacion.length === 0) return null;
    const envio = claveDegustacion.envioAReintentar() ?? {
      intento,
      args: argsDegustacion({
        feriaId,
        vendedorId,
        items: intento.degustacion,
        fecha: intento.fecha,
        nota: intento.nota || null,
      }),
    };
    const { error: degError } = await feriaCargarDegustacion(createClient(), claveDegustacion.clave(), envio.args);
    claveDegustacion.recibir(degError, envio, enLaFeria(feriaId));
    return degError;
  }

  function argsEntrega(intento: Intento, permitirNegativo: boolean): ArgsUnaVez<"registrar_entrega_revendedor"> {
    return {
      p_vendedor_id: vendedorId,
      p_tipo: intento.tipo,
      p_fecha: intento.fecha,
      p_nota: intento.nota || undefined,
      p_items: intento.items,
      p_permitir_negativo: permitirNegativo,
      ...(feriaId ? { p_feria_id: feriaId } : {}),
    };
  }

  async function enviar(intento: Intento, permitirNegativo: boolean) {
    if (!guardado.empezar()) return;
    setDegustacionSinMandar((antes) => (antes === "entrega_hecha" ? antes : null));
    const destino = volverHref ?? `/revendedores/${vendedorId}`;
    try {
      // Sin botellas para vender (solo degustación de feria): se salta la entrega.
      if (intento.items.length === 0) {
        const degError = await cargarDegustacionDeFeria(intento);
        if (degError) {
          // El corte y "ya estaba guardada" los muestra la clave.
          const que = resultadoDeGuardar(degError);
          if (que === "ya_guardada") setDegustacionSinMandar(null);
          if (que === "error") {
            guardado.fallar(
              mensajeFaltaDegustacion(degError, { productos, lotes: lotesConStock }) ??
                `No se pudo cargar la degustación: ${mensajeErrorFeria(degError.message)}`,
            );
          }
          return;
        }
        guardado.completar();
        router.push(destino);
        router.refresh();
        return;
      }

      const envio = claveEntrega.envioAReintentar() ?? { intento, args: argsEntrega(intento, permitirNegativo) };
      const lugar = feriaId ? enLaFeria(feriaId) : enLaFicha(vendedorId);
      const { error: rpcError } = await guardarUnaVez(
        createClient(),
        claveEntrega.clave(),
        "registrar_entrega_revendedor",
        envio.args,
        envio.intento.degustacion.length > 0 ? FALTA_DEGUSTACION : undefined,
      );
      const que = claveEntrega.recibir(rpcError, envio, lugar);

      if (rpcError) {
        aviso.olvidar();
        if (que === "corte" || que === "ya_guardada") {
          setDegustacionSinMandar(intento.degustacion.length > 0 ? que : null);
          return;
        }
        const deStock =
          rpcError.message === "STOCK_REVENDEDOR_INSUFICIENTE"
            ? avisoDevolucion(rpcError.details)
            : avisoStock(rpcError, { forma: "entrega", items: intento.items, productos, lotes: lotesConStock });
        if (deStock) {
          guardado.avisar({ ...deStock, intento });
          return;
        }
        guardado.fallar(traducirErrorRpc(rpcError.message, ERRORES_RPC, "") || ERROR_AL_GUARDAR);
        return;
      }

      // La entrega ya está guardada: lo que quede por reintentar es solo la
      // degustación, así que va sin las botellas.
      const degError = await cargarDegustacionDeFeria({ ...envio.intento, items: [] });
      if (degError && esCorte(degError)) {
        // No se navega: sin red Next cargaría la página entera.
        setCantidades(Object.fromEntries(productos.map((p) => [p.id, 0])));
        setRevision(null);
        setDegustacionSinMandar("entrega_hecha");
        return;
      }
      // Si la base la rechazó, se vuelve igual a la feria y el aviso del error
      // se muestra ahí (`?errorDegustacion=`).
      const codigoDeg = degError?.message ?? null;
      guardado.completar();
      router.push(codigoDeg ? `${destino}?errorDegustacion=${encodeURIComponent(codigoDeg)}` : destino);
      router.refresh();
    } finally {
      // No-op si la máquina ya salió de `enviando` (aviso, error o `completar()`).
      guardado.liberar();
    }
  }

  /** "Cargar otro" de las dos claves. */
  function cargarOtro() {
    const yaEstaba = claveEntrega.estado.yaGuardada !== null || claveDegustacion.estado.yaGuardada !== null;
    claveEntrega.renovar();
    claveDegustacion.renovar();
    // Se pidió cargarla desde la feria: si quedara acá, saldría dos veces.
    if (degustacionSinMandar === "ya_guardada") setDegustacion({});
    setDegustacionSinMandar(null);
    guardado.limpiarError();
    // Tras "ya estaba" queda lo escrito, que es distinto de lo guardado.
    if (yaEstaba) return;
    onVaciar?.();
  }

  /** "Guardar igual" del aviso de stock: manda lo que se avisó, sin releer. */
  async function guardarIgual() {
    const intento = guardado.aviso?.intento;
    if (!intento) return;
    recordarFoco();
    await enviar(intento, true);
  }

  const clave = claveEntrega.error ? claveEntrega : claveDegustacion;

  const totalRevision =
    revision?.reduce((acc, f) => acc + (parseMontoInput(f.costo) ?? 0) * f.cantidad, 0) ?? 0;

  return {
    tipo,
    setTipo: (nuevo: TipoEntrega) => {
      if (nuevo !== tipo) editar();
      setTipo(nuevo);
    },
    cantidades,
    setCantidad,
    degustacion,
    setCantidadDegustacion,
    devolucion,
    setCantidadDevolucion,
    handleDevolverTodo,
    handleDevolverTodoDeProducto,
    fecha,
    setFecha: (nueva: string) => {
      editar();
      setFecha(nueva);
    },
    nota,
    setNota: (nueva: string) => {
      editar();
      setNota(nueva);
    },
    editar,
    clave,
    reintentar: claveEntrega.reintentar || claveDegustacion.reintentar,
    cargarOtro,
    notaDegustacion:
      degustacionSinMandar === "entrega_hecha"
        ? totalDegustacion(degustacion) > 0
          ? ENTREGA_HECHA
          : ENTREGA_HECHA_SIN_DEGUSTACION
        : degustacionSinMandar === "ya_guardada"
          ? DEGUSTACION_DESDE_LA_FERIA
          : degustacionSinMandar === "corte"
            ? claveEntrega.reintentar
              ? DEGUSTACION_AL_REINTENTAR
              : Object.values(degustacion).some((n) => n > 0)
                ? DEGUSTACION_AL_GUARDAR
                : null
            : null,
    saving,
    bloqueado,
    error,
    limpiarError: guardado.limpiarError,
    alerta,
    descartarAviso: guardado.descartarAviso,
    revision,
    setRevision,
    aviso,
    lotesPorProducto,
    nombrePorProducto,
    loteDe,
    handleLotesChange,
    handleContinuar,
    actualizarFila,
    handleConfirmarRevision,
    guardarAunqueParezca,
    guardarIgual,
    totalRevision,
  };
}

export type EntregaFormState = ReturnType<typeof useEntregaForm>;
