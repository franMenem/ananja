"use client";

import { useState } from "react";

import { useCobradoAhora } from "@/components/comprobante-cobro-campos";
import { AccionesGuardar } from "@/components/comprobante-form/acciones-guardar";
import { AlertaStock } from "@/components/comprobante-form/alerta-stock";
import { SeccionCliente } from "@/components/comprobante-form/seccion-cliente";
import { SeccionEnvases } from "@/components/comprobante-form/seccion-envases";
import { SeccionFoto } from "@/components/comprobante-form/seccion-foto";
import { SeccionMedio } from "@/components/comprobante-form/seccion-medio";
import { SeccionMonto } from "@/components/comprobante-form/seccion-monto";
import { SeccionQuien } from "@/components/comprobante-form/seccion-quien";
import type { ComprobanteFormInitial } from "@/components/comprobante-form/tipos";
import { useCatalogosComprobante } from "@/components/comprobante-form/use-catalogos-comprobante";
import { useComprobanteFoto } from "@/components/comprobante-form/use-comprobante-foto";
import { useGuardarComprobante } from "@/components/comprobante-form/use-guardar-comprobante";
import { useItemsComprobante } from "@/components/comprobante-form/use-items-comprobante";
import { useOcrMonto } from "@/components/comprobante-form/use-ocr-monto";
import { hoyISO } from "@/lib/fechas";
import { parseMontoInput } from "@/lib/money";
import type { Enums } from "@/lib/types";
import { useVendedorActual } from "@/lib/vendedor-actual";
import { CamposBloqueables } from "@/components/ui/campos-bloqueables";

export type { ComprobanteFormInitial } from "@/components/comprobante-form/tipos";

type MedioPago = Enums<"medio_pago">;

type ComprobanteFormProps = {
  mode: "crear" | "editar";
  comprobanteId?: string;
  initial?: ComprobanteFormInitial;
  /** A dónde volver tras guardar. Default `/comprobantes`. */
  volverA?: string;
};

/**
 * Formulario de una sola pantalla para cargar/editar un comprobante de
 * pago (US1 — el corazón de la app). Ver contracts/screens.md § /comprobantes
 * y contracts/database.md § crear_comprobante/actualizar_comprobante.
 *
 * Orquesta los hooks de `components/comprobante-form/*` (catálogos, foto +
 * OCR del monto, ítems/lotes/precios, guardado) y compone las secciones de
 * la pantalla (`SeccionFoto`, `SeccionMonto`, ...) — cada una recibe solo
 * las props que necesita, no el estado completo.
 */
export function ComprobanteForm(props: ComprobanteFormProps) {
  // "Cargar otro" tras un corte: el formulario arranca de cero (y vuelve a
  // leer el stock).
  const [vez, setVez] = useState(0);
  return <Formulario key={vez} {...props} onVaciar={() => setVez((v) => v + 1)} />;
}

function Formulario({
  mode,
  comprobanteId,
  initial,
  volverA,
  onVaciar,
}: ComprobanteFormProps & { onVaciar: () => void }) {
  const { vendedor, loading: vendedorLoading } = useVendedorActual();

  // --- Foto / OCR del monto ------------------------------------------
  const ocr = useOcrMonto(initial?.montoCentavos);
  const foto = useComprobanteFoto(initial?.imagenPath ?? null, ocr);

  // --- Cobrado ahora (Ventas a crédito) -------------------------------
  const {
    cobradoInput,
    handleCobradoInputChange,
    cobradoCentavos: cobradoCentavosDelInput,
    quedaACobrarCentavos,
    esVentaACredito,
  } = useCobradoAhora(mode, ocr.montoInput, initial?.cobradoCentavos);

  // Cobros aparte ya registrados; se actualiza si la base avisa otro número.
  const [cobrosCentavos, setCobrosCentavos] = useState(initial?.cobrosCentavos ?? 0);

  // --- Medio de pago ---------------------------------------------------
  const [medioPago, setMedioPago] = useState<MedioPago | null>(
    initial?.medioPago ?? null,
  );

  // --- Catálogos (productos, lotes con stock) -------------------------
  const catalogos = useCatalogosComprobante(mode, initial?.items ?? []);

  // --- Productos / cantidades / lotes / precio por botella ------------
  const items = useItemsComprobante(initial, catalogos.productos, catalogos.lotesConStock);

  // --- Fecha / nota -------------------------------------------
  const [fecha, setFecha] = useState(initial?.fecha ?? hoyISO());
  const [nota, setNota] = useState(initial?.nota ?? "");

  // --- Cliente (opcional, US7) -------------------------------------------
  const [clienteId, setClienteId] = useState<string | null>(
    initial?.clienteId ?? null,
  );

  // --- Guardado ---------------------------------------------------------
  const guardar = useGuardarComprobante({
    mode,
    comprobanteId,
    volverA,
    uploading: foto.uploading,
    montoInput: ocr.montoInput,
    cobradoCentavos: cobradoCentavosDelInput,
    cobrosCentavos,
    onCobrosCentavos: setCobrosCentavos,
    clienteId,
    medioPago,
    productos: catalogos.productos,
    cantidades: items.cantidades,
    precios: items.precios,
    lotesPorProducto: items.lotesPorProducto,
    lotesConStock: catalogos.lotesConStock,
    itemsPayload: items.itemsPayload,
    imagenPath: foto.imagenPath,
    fecha,
    nota,
    ocrEstado: ocr.ocrEstado,
    ocrMontoCentavos: ocr.ocrMontoCentavos,
  });

  /** Lo que toca la persona: tras un corte ya no se reenvía lo de antes. */
  const tocado =
    <A extends unknown[]>(fn: (...a: A) => void) =>
    (...a: A) => {
      fn(...a);
      guardar.editar();
    };
  const mismoMonto = (a: string, b: string) => parseMontoInput(a) === parseMontoInput(b) && a.trim() !== "" && b.trim() !== "";

  return (
    <form onSubmit={guardar.handleFormSubmit} className="flex flex-col gap-5 pb-8">
      <CamposBloqueables bloqueado={guardar.submitting}>
        <SeccionFoto
          cameraInputRef={foto.cameraInputRef}
          fileInputRef={foto.fileInputRef}
          previewUrl={foto.previewUrl}
          previewIsPdf={foto.previewIsPdf}
          fileName={foto.fileName}
          uploading={foto.uploading}
          uploadError={foto.uploadError}
          onFileChange={tocado(foto.handleFileChange)}
          // Si ahora sube, cambia lo que se manda: cuenta como edición.
          onRetryUpload={tocado(foto.handleRetryUpload)}
        />

        <SeccionMonto
          montoInput={ocr.montoInput}
          onMontoInputChange={(valor) => {
            ocr.handleMontoInputChange(valor);
            if (!mismoMonto(valor, ocr.montoInput)) guardar.editar();
          }}
          ocrEstado={ocr.ocrEstado}
          montoAutocompletado={ocr.montoAutocompletado}
          cobradoInput={cobradoInput}
          onCobradoInputChange={(valor) => {
            handleCobradoInputChange(valor);
            if (!mismoMonto(valor, cobradoInput)) guardar.editar();
          }}
          esVentaACredito={esVentaACredito}
          quedaACobrarCentavos={quedaACobrarCentavos}
          cobrosCentavos={cobrosCentavos}
        />

        <SeccionMedio medioPago={medioPago} onMedioPagoChange={tocado(setMedioPago)} />

        <SeccionCliente
          clienteId={clienteId}
          onClienteChange={(id) => {
            setClienteId(id);
            if (id !== clienteId) guardar.editar();
          }}
          esVentaACredito={esVentaACredito}
        />

        <SeccionEnvases
          productos={catalogos.productos}
          productosLoading={catalogos.productosLoading}
          cantidades={items.cantidades}
          onCantidadChange={tocado(items.setCantidad)}
          lotesConStock={catalogos.lotesConStock}
          lotesIniciales={items.lotesIniciales}
          incluirSinLote={mode === "editar"}
          onLotesChange={items.handleLotesChange}
          onLoteManual={guardar.editar}
          precios={items.precios}
          onPrecioChange={(productoId, valor) => {
            items.handlePrecioInputChange(productoId, valor);
            if (!mismoMonto(valor, items.precios[productoId] ?? "")) guardar.editar();
          }}
          totalPreciosCentavos={items.totalPreciosCentavos}
          montoInput={ocr.montoInput}
        />

        <SeccionQuien
          vendedorLoading={vendedorLoading}
          vendedorExiste={vendedor != null}
          vendedorNombre={vendedor?.nombre}
          fecha={fecha}
          onFechaChange={tocado(setFecha)}
          nota={nota}
          onNotaChange={tocado(setNota)}
        />
      </CamposBloqueables>

      <AccionesGuardar
        submitting={guardar.submitting}
        uploading={foto.uploading}
        formError={guardar.formError}
        resumenDescuento={items.resumenDescuento}
        etiqueta={mode === "crear" ? "Guardar venta" : "Guardar cambios"}
        cancelarHref={volverA ?? "/comprobantes"}
        guardado={guardar.clave}
        onCargarOtro={() => {
          guardar.clave.cargarOtro(onVaciar);
          guardar.limpiarError();
        }}
      />

      <AlertaStock
        stockAlert={guardar.stockAlert}
        onRevisar={guardar.descartarAviso}
        onGuardarIgual={() => void guardar.guardarIgual()}
        guardando={guardar.submitting}
      />
    </form>
  );
}
