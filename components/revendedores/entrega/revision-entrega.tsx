import { BotonAccion } from "@/components/boton-accion";
import { MontoInput } from "@/components/monto-input";
import { Aviso } from "@/components/ui/aviso";
import { AvisoCargaRepetida } from "@/components/revendedores/aviso-carga-repetida";
import type { FilaRevision } from "@/components/revendedores/entrega/tipos";
import type { LugarCorte } from "@/lib/dominio/corte";
import { CamposBloqueables } from "@/components/ui/campos-bloqueables";
import { ErrorDeGuardado } from "@/components/ui/error-de-guardado";
import type { LoteConStockDeProducto } from "@/lib/dominio/lotes-disponibles";
import { formatFecha } from "@/lib/fechas";
import { formatCentavos, parseMontoInput } from "@/lib/money";
import { NEGOCIO, envase } from "@/lib/negocio";
import type { CargaParecida } from "@/lib/dominio/cargas-parecidas";

/** Paso 2 de `EntregaForm`, solo para una entrega (no una devolución):
 * "Revisá la entrega" — por cada producto y lote, el costo Ananja del lote
 * (solo lectura), lo que se le cobra a la revendedora (editable, precargado
 * con ese costo) y el precio de venta sugerido (editable, precargado con el
 * minorista sugerido del lote). */
export function RevisionEntrega({
  vendedorNombre,
  fecha,
  filas,
  nombrePorProducto,
  loteDe,
  onActualizarFila,
  totalCentavos,
  error,
  guardado,
  reintentar = false,
  onCargarOtro,
  notaDegustacion = null,
  saving,
  bloqueado,
  avisoParecidas,
  avisoBuscando,
  onAvisoGuardarIgual,
  onAvisoRevisar,
  onConfirmar,
  onVolverAEditar,
}: {
  vendedorNombre: string;
  fecha: string;
  filas: FilaRevision[];
  nombrePorProducto: Map<string, string>;
  loteDe: (productoId: string, loteId: string | null) => LoteConStockDeProducto | undefined;
  onActualizarFila: (clave: string, campo: "costo" | "sugerido", valor: string) => void;
  totalCentavos: number;
  error: { mensaje: string; lugar?: LugarCorte } | null;
  /** Clave contra duplicados (corte sin resolver). */
  guardado?: { error: { mensaje: string; lugar?: LugarCorte } | null; ofrecerCargarOtro: boolean };
  reintentar?: boolean;
  onCargarOtro?: () => void;
  notaDegustacion?: string | null;
  saving: boolean;
  /** Los campos no se pueden tocar (se envía o se espera un aviso). */
  bloqueado: boolean;
  avisoParecidas: CargaParecida[] | null;
  avisoBuscando: boolean;
  onAvisoGuardarIgual: () => void;
  onAvisoRevisar: () => void;
  onConfirmar: () => void;
  onVolverAEditar: () => void;
}) {
  return (
    <div className="flex flex-col gap-5">
      <p className="text-[14px] text-text-muted">
        Para <span className="font-medium text-text">{vendedorNombre}</span> · {formatFecha(fecha)}.
        Revisá cuánto le cobrás por cada {envase(1)} que venda y a cuánto le sugerimos venderla.
      </p>

      <CamposBloqueables bloqueado={bloqueado}>
        <div className="flex flex-col">
          {filas.map((fila) => {
            const lote = loteDe(fila.productoId, fila.loteId);
            const costo = parseMontoInput(fila.costo);
            const sugerido = parseMontoInput(fila.sugerido);
            return (
              <div key={fila.clave} className="flex flex-col gap-3 border-b border-border py-4">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 break-words text-[16px] font-medium text-text">
                    {nombrePorProducto.get(fila.productoId) ?? "?"}
                  </span>
                  <span className="shrink-0 tabular-nums text-text">
                    {fila.cantidad} {envase(fila.cantidad)}
                  </span>
                </div>
                <span className="text-[14px] text-text-muted">
                  {lote ? `Pedido del ${formatFecha(lote.fecha)}` : "Sin pedido elegido"}
                </span>

                <div className="flex items-baseline justify-between gap-3 text-[16px]">
                  <span className="text-text-muted">Costo {NEGOCIO.nombre} (pedido)</span>
                  <span className="shrink-0 tabular-nums text-text">
                    {fila.costoLote !== null ? formatCentavos(fila.costoLote) : "Sin costo cargado"}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <MontoInput
                    id={`costo-${fila.clave}`}
                    label="Le cobrás a la revendedora"
                    value={fila.costo}
                    onChange={(value) => onActualizarFila(fila.clave, "costo", value)}
                    required
                    placeholder="$ 0,00"
                    simbolo={null}
                    cajaClassName="mt-1.5 flex items-center border border-border bg-surface px-3 focus-within:border-primary"
                    inputClassName="min-h-12 w-full min-w-0 bg-transparent text-base text-text tabular-nums focus:outline-none"
                  />
                  <MontoInput
                    id={`sugerido-${fila.clave}`}
                    label="Precio de venta sugerido"
                    value={fila.sugerido}
                    onChange={(value) => onActualizarFila(fila.clave, "sugerido", value)}
                    placeholder="$ 0,00"
                    simbolo={null}
                    cajaClassName="mt-1.5 flex items-center border border-border bg-surface px-3 focus-within:border-primary"
                    inputClassName="min-h-12 w-full min-w-0 bg-transparent text-base text-text tabular-nums focus:outline-none"
                  />
                </div>

                {fila.sinCostosDelLote && (
                  <p className="text-[14px] text-accent">
                    {lote
                      ? "Este pedido todavía no tiene costos cargados: completá a mano cuánto le cobrás."
                      : "Sin pedido no hay costo para precargar: completá a mano cuánto le cobrás."}
                  </p>
                )}
                {costo !== null && sugerido !== null && sugerido < costo && (
                  <p className="text-[14px] text-accent">
                    Ojo: el precio sugerido es menor a lo que le cobrás.
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </CamposBloqueables>

      <p className="text-[16px] text-text">
        Si vende todo, le va a deber{" "}
        <span className="font-medium tabular-nums">{formatCentavos(totalCentavos)}</span>.
      </p>

      {notaDegustacion && <Aviso role="status">{notaDegustacion}</Aviso>}
      <ErrorDeGuardado error={error} guardado={guardado} ocupado={saving} onCargarOtro={onCargarOtro} />

      {avisoParecidas ? (
        <AvisoCargaRepetida
          parecidas={avisoParecidas}
          cargando={saving}
          onGuardarIgual={onAvisoGuardarIgual}
          onRevisar={onAvisoRevisar}
        />
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row">
          <BotonAccion
            data-guardar
            cargando={saving || avisoBuscando}
            textoCargando="Guardando…"
            type="button"
            onClick={onConfirmar}
            className="flex min-h-[54px] flex-[1.6] items-center justify-center bg-primary px-4 text-[16px] font-medium text-primary-foreground transition-colors hover:bg-primary-hover disabled:opacity-45 rounded-xl"
          >
            {reintentar ? "Reintentar" : "Confirmar entrega"}
          </BotonAccion>
          <button
            type="button"
            onClick={onVolverAEditar}
            disabled={saving || avisoBuscando}
            className="flex min-h-[54px] flex-1 items-center justify-center border border-border px-4 text-[16px] font-medium text-text-muted disabled:opacity-45"
          >
            Volver a editar
          </button>
        </div>
      )}
    </div>
  );
}
