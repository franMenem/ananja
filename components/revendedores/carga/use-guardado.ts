"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { MENSAJE_SIN_CONEXION } from "@/components/ui/use-confirmacion";
import { useGuardadoConAviso } from "@/components/ui/use-guardado-con-aviso";
import {
  armarPedidoCarga,
  traducirErrorCarga,
  type CargaInput,
  type ErrorCarga,
  type ProblemaCarga,
  type TextosCarga,
} from "@/lib/dominio/carga-revendedor";
import type { ContextoAvisoStock } from "@/lib/dominio/aviso-stock";
import { conLimite } from "@/lib/con-limite";
import { conLibreta } from "@/lib/guardados-pendientes";
import { registrarCargaRevendedor, type RegistrarCargaArgs } from "@/lib/revendedores";
import { createClient } from "@/lib/supabase/client";

/** El envío de "Cargar movimiento" (idempotente por su clave desde 0043), con
 * su límite de tiempo y anotado en la libreta. Lo usa también "Reintentar" del
 * aviso de guardados sin confirmar. */
export function enviarCarga(supabase: ReturnType<typeof createClient>, args: RegistrarCargaArgs) {
  const { vendedorId, clave, pedido } = args;
  return conLibreta(
    { clave, operacion: "registrar_carga_revendedor", args: { p_vendedor_id: vendedorId, ...pedido } },
    () => conLimite(registrarCargaRevendedor(supabase, args)),
  );
}

/**
 * Flujo de guardado de `CargaForm`, después de "Revisar todo": arma el
 * pedido con `armarPedidoCarga` (mismo payload que ve "Revisá todo") y llama
 * a `registrar_carga_revendedor`. El aviso de stock guarda lo que se intentó
 * y "Guardar igual" manda eso, con el permiso solo en esa llamada.
 */
export function useGuardadoCarga({
  vendedorId,
  clave,
  input,
  problemas,
  textos,
  lotes,
  alFallar,
}: {
  vendedorId: string;
  clave: string;
  input: CargaInput;
  problemas: ProblemaCarga[];
  textos: Pick<TextosCarga, "nombres" | "formatFecha">;
  /** Para nombrar de qué pedido falta. */
  lotes?: { loteId: string; productoId: string; fecha: string }[];
  /** Cualquier intento que no quedó guardado con certeza. */
  alFallar: () => void;
}) {
  const router = useRouter();
  const [mostrarProblemas, setMostrarProblemas] = useState(false);
  const [revisando, setRevisando] = useState(false);
  // Aviso de stock → "Guardar igual" (ver `use-guardado-con-aviso.ts`). La
  // hoja se cierra al tocar "Guardar igual" (`aviso`, no `avisoVisible`).
  const guardado = useGuardadoConAviso<{ error: ErrorCarga; intento: CargaInput }>();
  const saving = guardado.ocupado;
  const error = guardado.mensajeError;
  const alertaStock = guardado.aviso?.error ?? null;
  const [yaGuardada, setYaGuardada] = useState(false);

  function irArriba() {
    document.querySelector("main")?.scrollTo({ top: 0 });
  }

  function handleRevisar() {
    guardado.limpiarError();
    setMostrarProblemas(true);
    if (problemas.length > 0) {
      guardado.fallar("Hay cosas para corregir: están marcadas en cada parte.");
      return;
    }
    setRevisando(true);
    irArriba();
  }

  async function enviar(intento: CargaInput, conPermiso: boolean) {
    if (!guardado.empezar()) return;

    const aGuardar: CargaInput =
      conPermiso && intento.entrega
        ? { ...intento, entrega: { ...intento.entrega, permitirNegativo: true } }
        : intento;

    try {
      const supabase = createClient();
      const pedido = armarPedidoCarga(aGuardar);
      const { error: rpcError } = await enviarCarga(supabase, { vendedorId, clave, pedido });

      if (rpcError) {
        alFallar();
        // La base canceló por tiempo: se avisa como un corte.
        const code = rpcError.code === "57014" ? undefined : rpcError.code;
        const traducido = traducirErrorCarga(rpcError.message, rpcError.details, textos, code, {
          items: (pedido.p_entrega as { items?: ContextoAvisoStock["items"] } | null)?.items ?? [],
          productos: Object.entries(textos.nombres).map(([id, nombre]) => ({ id, nombre })),
          lotes: lotes ?? [],
        });
        if (traducido.permiteGuardarIgual && !conPermiso) {
          guardado.avisar({ error: traducido, intento });
        } else {
          guardado.fallar(traducido.mensaje);
          setYaGuardada(traducido.codigo === "CARGA_YA_GUARDADA");
        }
        return;
      }

      // Éxito: se sale de la pantalla, así que el botón queda ocupado hasta
      // que la navegación desmonte el formulario (no hay un 2º toque posible).
      guardado.completar();
      router.push(`/revendedores/${vendedorId}`);
      router.refresh();
    } catch {
      // Una excepción inesperada (red caída) no puede dejar el botón ocupado.
      // Con la clave contra duplicados, repetir es seguro.
      alFallar();
      guardado.fallar(MENSAJE_SIN_CONEXION);
    } finally {
      // No-op si la máquina ya salió de `enviando` (aviso, error o `completar()`).
      guardado.liberar();
    }
  }

  async function guardar() {
    await enviar(input, false);
  }

  async function guardarIgual() {
    const intento = guardado.aviso?.intento;
    if (intento) await enviar(intento, true);
  }

  function volverAEditar() {
    guardado.limpiarError();
    setYaGuardada(false);
    setRevisando(false);
  }

  function cerrarAlertaStock() {
    guardado.descartarAviso();
    setRevisando(false);
  }

  return {
    mostrarProblemas,
    revisando,
    setRevisando,
    saving,
    error,
    limpiarError: guardado.limpiarError,
    yaGuardada,
    alertaStock,
    handleRevisar,
    guardar,
    guardarIgual,
    volverAEditar,
    cerrarAlertaStock,
  };
}

export type GuardadoCargaState = ReturnType<typeof useGuardadoCarga>;
