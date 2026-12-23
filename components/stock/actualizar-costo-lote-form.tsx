"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { FormHeaderDesktop } from "@/components/app/form-header-desktop";
import { AccionesForm } from "@/components/ui/acciones-form";
import { Aviso } from "@/components/ui/aviso";
import { CamposBloqueables } from "@/components/ui/campos-bloqueables";
import { ErrorDeGuardado } from "@/components/ui/error-de-guardado";
import { useClaveGuardado } from "@/components/ui/use-clave-guardado";
import { useDevolverFoco } from "@/components/ui/use-devolver-foco";
import { useEnvio } from "@/components/ui/use-envio";
import { SetFormHeader } from "@/components/page-header-context";
import { useProveedor } from "@/components/stock/proveedor-context";
import {
  CostosLoteCampos,
  type EtiquetaInsumoLote,
  type ProductoLoteItem,
} from "@/components/stock/costos-lote-campos";
import type { RecetaEtiquetaConInsumo } from "@/lib/dominio/costos-lote";
import { formatFechaHora } from "@/lib/fechas";
import {
  camposCostosLoteInvalidos,
  construirPCostosLote,
  mensajeCamposInvalidos,
  mensajeErrorLote,
  type CostosLoteState,
} from "@/lib/dominio/lotes";
import type { ArgsUnaVez } from "@/lib/guardar-una-vez";
import { actualizarCostoLoteVigente, argsActualizarCostoLote } from "@/lib/lotes";
import { NEGOCIO } from "@/lib/negocio";
import { parseMontoInput } from "@/lib/money";
import { createClient } from "@/lib/supabase/client";

/** Los campos por su valor: el formato al salir de uno no es una edición. */
const valores = (estado: unknown) =>
  JSON.stringify(estado, (_, v) => (typeof v === "string" ? (parseMontoInput(v) ?? v) : v));

type ActualizarCostoLoteFormProps = {
  loteId: string;
  titulo: string;
  items: ProductoLoteItem[];
  recetasEtiqueta: RecetaEtiquetaConInsumo[];
  etiquetas: EtiquetaInsumoLote[];
  valorInicial: CostosLoteState;
  /** Σ `v_stock_por_lote.quedan` de este lote — cuántas botellas van a
   * quedar afectadas por esta actualización. 0: se avisa que no cambia
   * nada de lo ya entregado/vendido (que es TODO lo que tiene este lote). */
  enDeposito: number;
  avisoEtiquetaLegado?: boolean;
  /** `created_at` de la última `lote_valoraciones` de este lote (S2,
   * revisión adversarial) — `valorInicial` salió de ahí, no de los costos
   * originales del pedido. `null`: es la primera actualización, `valorInicial`
   * salió de "Editar costos" como siempre. */
  precargadoDesdeFecha?: string | null;
};

/**
 * "Actualizar costos del depósito" (`/stock/lotes/[id]/actualizar-costos`):
 * costo de REPOSICIÓN de un lote — reusa los mismos campos que "Editar
 * costos" (`CostosLoteCampos`, mismo `CostosLoteState`/`construirPCostosLote`
 * que el formulario del pedido), pero SIN el paso "Revisá el pedido"
 * (pagos/redondeos/"Monto real" — eso sigue siendo exclusivo del costo
 * ORIGINAL, lo que realmente se le pagó al proveedor) y guardando vía
 * `actualizar_costo_lote_vigente` en vez de `fijar_costos_lote`: agrega una
 * fila a `lote_valoraciones` (historial), nunca toca `lote_costos`/
 * `gastos`/`deudas`/`lotes_produccion`. Afecta SOLO las botellas que
 * siguen en el depósito — lo ya entregado/vendido conserva su costo
 * congelado (0044/0052), y lo pagado al proveedor no cambia.
 */
export function ActualizarCostoLoteForm({
  loteId,
  titulo,
  items,
  recetasEtiqueta,
  etiquetas,
  valorInicial,
  enDeposito,
  avisoEtiquetaLegado = false,
  precargadoDesdeFecha = null,
}: ActualizarCostoLoteFormProps) {
  const router = useRouter();
  const proveedor = useProveedor();
  const [costos, setCostos] = useState<CostosLoteState>(valorInicial);
  const envio = useEnvio();
  const c = useClaveGuardado<ArgsUnaVez<"actualizar_costo_lote_vigente">>();
  const saving = envio.ocupado;
  const recordarFoco = useDevolverFoco(saving);
  const [error, setError] = useState<string | null>(null);

  const productoIds = items.map((i) => i.productoId);
  const etiquetaInsumoIds = etiquetas.map((e) => e.insumoId);

  /** Valida y arma lo que se manda; `null` si hay un error (ya a la vista). */
  function armar(): ArgsUnaVez<"actualizar_costo_lote_vigente"> | null {
    const invalidos = camposCostosLoteInvalidos(costos, productoIds, etiquetaInsumoIds);
    if (invalidos.length > 0) {
      setError(mensajeCamposInvalidos(invalidos));
      return null;
    }

    // Sin redondeos: esta pantalla no tiene paso de "Revisá el pedido" —
    // el costo se calcula directo de lo cargado acá.
    const pCostos = construirPCostosLote(costos, productoIds, etiquetaInsumoIds);
    if (!pCostos) {
      setError("Cargá al menos un costo.");
      return null;
    }
    return argsActualizarCostoLote(loteId, pCostos);
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const args = c.envioAReintentar() ?? armar();
    if (!args || !envio.empezar()) return;
    recordarFoco();

    const { error: rpcError } = await actualizarCostoLoteVigente(createClient(), c.clave(), args);
    const que = c.recibir(rpcError, args, { nombre: "el pedido", href: `/stock/lotes/${loteId}` });
    if (que === "exito") {
      envio.completar();
      router.push(`/stock/lotes/${loteId}`);
      router.refresh();
      return;
    }
    if (que === "error") setError(mensajeErrorLote(rpcError!.message, rpcError!.details));
    envio.liberar();
  }

  const plural = enDeposito === 1 ? NEGOCIO.envase.singular : NEGOCIO.envase.plural;

  return (
    <div className="flex flex-col gap-5 pb-8">
      <SetFormHeader
        title="Actualizar costos"
        backHref={`/stock/lotes/${loteId}`}
        backLabel="Volver al pedido"
      />
      <FormHeaderDesktop />
      <p className="-mt-2 text-[15px] text-text-muted">
        ¿A qué costo valuamos lo que queda en el depósito? ({titulo})
      </p>

      <Aviso>
        {enDeposito > 0 ? (
          <p className="text-[15px] leading-snug">
            Cambia el costo de las <strong className="font-semibold">{enDeposito}</strong> {plural} que
            quedan en el depósito. Lo ya entregado o vendido no cambia, y lo pagado {proveedor.a} tampoco.
          </p>
        ) : (
          <p className="text-[15px] leading-snug">
            Este pedido no tiene {NEGOCIO.envase.plural} en el depósito — actualizar el costo no cambia
            nada de lo ya entregado o vendido, que es todo lo que tiene este pedido hoy.
          </p>
        )}
      </Aviso>

      {precargadoDesdeFecha && (
        <p className="text-[14px] leading-snug text-text-muted">
          Precargado con la actualización del {formatFechaHora(precargadoDesdeFecha)}.
        </p>
      )}

      <form onSubmit={handleSubmit} className="flex flex-col gap-5">
        <CamposBloqueables bloqueado={saving}>
          <CostosLoteCampos
            items={items}
            recetasEtiqueta={recetasEtiqueta}
            etiquetas={etiquetas}
            value={costos}
            onChange={(nuevos) => {
              setCostos(nuevos);
              if (valores(nuevos) !== valores(costos)) c.editar();
            }}
            avisoEtiquetaLegado={avisoEtiquetaLegado}
            soloCosto
          />
        </CamposBloqueables>

        <ErrorDeGuardado
          error={error ? { mensaje: error } : null}
          guardado={c}
          ocupado={saving}
          onCargarOtro={() => {
            c.cargarOtro(() => setCostos(valorInicial));
            setError(null);
          }}
        />

        <AccionesForm
          etiqueta={c.reintentar ? "Reintentar" : "Actualizar costos"}
          cargando={saving}
          cancelarHref={`/stock/lotes/${loteId}`}
          fija
        />
      </form>
    </div>
  );
}
