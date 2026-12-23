"use client";

import { useRouter } from "next/navigation";

import {
  interpretarErrorComprobante,
  validarComprobanteForm,
  type ItemComprobantePayload,
} from "@/lib/dominio/comprobantes";
import { avisoStock, type AvisoStock } from "@/lib/dominio/aviso-stock";
import { EN_VENTAS, type LugarCorte } from "@/lib/dominio/corte";
import { conLimite } from "@/lib/con-limite";
import { guardarUnaVez, type ArgsUnaVez } from "@/lib/guardar-una-vez";
import { useClaveGuardado, type ClaveGuardado } from "@/components/ui/use-clave-guardado";
import type { LoteConStockDeProducto } from "@/lib/dominio/lotes-disponibles";
import { useDevolverFoco } from "@/components/ui/use-devolver-foco";
import { useGuardadoConAviso } from "@/components/ui/use-guardado-con-aviso";
import { notificarPush } from "@/lib/push-client";
import { createClient } from "@/lib/supabase/client";
import type { Enums, Tables } from "@/lib/types";

type Producto = Tables<"productos">;
type MedioPago = Enums<"medio_pago">;
type EstadoOcr = Enums<"estado_ocr">;

export type UseGuardarComprobanteArgs = {
  mode: "crear" | "editar";
  comprobanteId?: string;
  volverA?: string;
  uploading: boolean;
  montoInput: string;
  cobradoCentavos: number | null;
  /** Cobros aparte ya registrados (solo al editar). */
  cobrosCentavos?: number;
  /** La base avisó que hay otra cantidad en cobros aparte. */
  onCobrosCentavos?: (centavos: number) => void;
  clienteId: string | null;
  medioPago: MedioPago | null;
  productos: Producto[];
  cantidades: Record<string, number>;
  precios: Record<string, string>;
  lotesPorProducto: Record<string, { loteId: string | null; cantidad: number }[]>;
  lotesConStock: LoteConStockDeProducto[];
  itemsPayload: ItemComprobantePayload[];
  imagenPath: string | null;
  fecha: string;
  nota: string;
  ocrEstado: EstadoOcr;
  ocrMontoCentavos: number | null;
};

export type UseGuardarComprobanteResult = {
  submitting: boolean;
  formError: { mensaje: string; lugar?: LugarCorte } | null;
  /** Aviso de stock a la vista (también mientras corre "Guardar igual"). */
  stockAlert: AvisoStock | null;
  /** Cierra la hoja de aviso y vuelve a editar. */
  descartarAviso: () => void;
  handleSubmit: () => Promise<void>;
  /** Manda exactamente lo que se avisó, con permiso: no relee el formulario. */
  guardarIgual: () => Promise<void>;
  handleFormSubmit: (event: React.FormEvent) => void;
  /** Clave contra duplicados (solo al crear; al editar queda sin usar). */
  clave: ClaveGuardado<Intento>;
  /** La persona cambió algo: tras un corte ya no se reenvía lo anterior. */
  editar: () => void;
  limpiarError: () => void;
};

/** Todo lo que manda un guardado: el aviso y el reintento lo guardan entero. */
type Intento = ReturnType<typeof armarIntento>;

function armarIntento(
  args: UseGuardarComprobanteArgs,
  validado: { montoCentavos: number; cobradoCentavos: number; medioPago: MedioPago },
) {
  return {
    comprobanteId: args.mode === "editar" ? args.comprobanteId! : null,
    items: args.itemsPayload,
    productos: args.productos,
    lotes: args.lotesConStock,
    datos: {
      p_monto_centavos: validado.montoCentavos,
      p_medio_pago: validado.medioPago,
      // `comprobantes.imagen_path` es nullable desde la migración 0011
      // (le sacó el NOT NULL) y sin ningún CHECK que la exija desde la
      // 0025 (ventas de una feria o a crédito no llevan foto) — mandar
      // `null` acá es correcto y es justo lo que "sin foto" significa.
      // El generador de tipos de Supabase no modela la nulabilidad de
      // los argumentos escalares de una función (a diferencia de las
      // columnas de tabla): como `crear_comprobante`/`actualizar_comprobante`
      // no tienen `default` para `p_imagen_path`, el generador lo tipa
      // `string` a secas, aunque la función acepte perfectamente que ese
      // `string` sea, en runtime, `null`. Por eso la aserción: el dato
      // real (columna nullable, sin default) no cambia, el tipo generado
      // es el que se queda corto.
      p_imagen_path: (args.imagenPath && args.imagenPath.length > 0 ? args.imagenPath : null) as string,
      p_fecha: args.fecha,
      p_nota: args.nota.trim() || undefined,
      p_items: args.itemsPayload,
      p_estado_ocr: args.ocrEstado,
      p_ocr_monto_centavos: args.ocrMontoCentavos ?? undefined,
      p_cliente_id: args.clienteId ?? undefined,
      // `cobradoCentavos` ya se validó no-null: llega siempre como número,
      // a diferencia de `clienteId`, que sí puede faltar.
      p_cobrado_centavos: validado.cobradoCentavos,
      p_permitir_negativo: false as boolean,
    } satisfies ArgsUnaVez<"crear_comprobante">,
  };
}

/**
 * Validación, guardado (`crear_comprobante`/`actualizar_comprobante`) y
 * traducción de errores de `ComprobanteForm` — extraído de
 * `components/comprobante-form.tsx`. Las validaciones puras y la
 * traducción de errores viven en `lib/dominio/comprobantes.ts` (testeadas
 * ahí); este hook solo hace el I/O (Supabase, push, navegación) y guarda el
 * estado de envío.
 */
export function useGuardarComprobante(args: UseGuardarComprobanteArgs): UseGuardarComprobanteResult {
  const router = useRouter();
  // Máquina quieto → enviando → (aviso | error) → enviado.
  const guardado = useGuardadoConAviso<AvisoStock & { intento: Intento }>();
  const recordarFoco = useDevolverFoco(guardado.ocupado);

  const clave = useClaveGuardado<Intento>();

  async function enviar(intento: Intento) {
    try {
      const supabase = createClient();
      const editando = intento.comprobanteId !== null;

      const { data, error } = editando
        ? await conLimite(
            supabase.rpc("actualizar_comprobante", { ...intento.datos, p_comprobante_id: intento.comprobanteId! }),
          )
        : await guardarUnaVez(supabase, clave.clave(), "crear_comprobante", intento.datos);
      const resultadoClave = editando ? null : clave.recibir(error, intento, EN_VENTAS);

      if (error) {
        // El mensaje, "Reintentar" y "Cargar otro" los pone la clave.
        if (resultadoClave === "corte" || resultadoClave === "ya_guardada") return;
        const aviso = avisoStock(error, {
          forma: "venta",
          items: intento.items,
          productos: intento.productos,
          lotes: intento.lotes,
        });
        if (aviso) {
          guardado.avisar({ ...aviso, intento });
          return;
        }
        const resultado = interpretarErrorComprobante(error);
        // Acá solo llega sin clave (edición): al crear, el corte ya salió arriba.
        if (resultado.tipo === "corte") {
          guardado.cortar(EN_VENTAS);
          return;
        }
        if (resultado.cobrosCentavos !== undefined) args.onCobrosCentavos?.(resultado.cobrosCentavos);
        guardado.fallar(resultado.mensaje);
        return;
      }

      // Web Push (US5) solo si el RPC trajo alertas de stock bajo —
      // best-effort, nunca bloquea el flujo de guardado. El servidor arma
      // el título/detalle reales a partir del `producto_id` (hardening del
      // hallazgo #3 de la auditoría de seguridad): acá solo se resuelve el
      // id del producto que originó cada alerta ("stock_bajo:Nombre") contra
      // la lista de productos ya cargada en este formulario.
      const alertas = (data as { alertas?: string[] } | null)?.alertas ?? [];
      for (const alerta of alertas) {
        const nombreAlerta = alerta.replace(/^stock_bajo:/, "");
        const producto = intento.productos.find((p) => p.nombre === nombreAlerta);
        if (producto) {
          void notificarPush("stock_bajo", producto.id);
        }
      }

      guardado.completar();
      router.push(args.volverA ?? "/comprobantes");
      router.refresh();
    } catch {
      guardado.cortar(EN_VENTAS);
    } finally {
      // No-op si la máquina ya salió de `enviando` (aviso, error o `completar()`).
      guardado.liberar();
    }
  }

  async function handleSubmit() {
    recordarFoco();
    if (!guardado.empezar()) return;

    // Reintentar manda exactamente lo mismo: ni valida ni relee el formulario.
    const pendiente = clave.envioAReintentar();
    if (pendiente) {
      await enviar(pendiente);
      return;
    }

    const validacion = validarComprobanteForm({
      uploading: args.uploading,
      montoInput: args.montoInput,
      cobradoCentavos: args.cobradoCentavos,
      cobrosCentavos: args.cobrosCentavos,
      clienteId: args.clienteId,
      medioPago: args.medioPago,
      itemsCount: args.itemsPayload.length,
      productos: args.productos,
      cantidades: args.cantidades,
      precios: args.precios,
      lotesPorProducto: args.lotesPorProducto,
      lotesConStock: args.lotesConStock,
    });

    if (!validacion.ok) {
      guardado.fallar(validacion.error);
      return;
    }

    await enviar(armarIntento(args, validacion));
  }

  async function guardarIgual() {
    const intento = guardado.aviso?.intento;
    if (!intento) return;
    recordarFoco();
    if (!guardado.empezar()) return;
    await enviar({ ...intento, datos: { ...intento.datos, p_permitir_negativo: true } });
  }

  function handleFormSubmit(event: React.FormEvent) {
    event.preventDefault();
    void handleSubmit();
  }

  return {
    submitting: guardado.ocupado,
    formError: guardado.error,
    stockAlert: guardado.avisoVisible,
    descartarAviso: guardado.descartarAviso,
    handleSubmit,
    guardarIgual,
    handleFormSubmit,
    clave,
    editar: clave.editar,
    limpiarError: guardado.limpiarError,
  };
}
