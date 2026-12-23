import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";
import { BotonAccion } from "@/components/boton-accion";
import { BottomSheet } from "@/components/bottom-sheet";
import { TextoAvisoStock } from "@/components/ui/texto-aviso-stock";
import type { AvisoStock } from "@/lib/dominio/aviso-stock";

/** "No hay stock suficiente" al confirmar (depósito de Ananja en una
 * entrega, o lo que tiene la revendedora en una devolución): deja guardar
 * igual (`permitirNegativo`) o volver a revisar cantidades. */
export function AlertaStockEntrega({
  alerta,
  saving,
  onGuardarIgual,
  onCerrar,
}: {
  alerta: AvisoStock | null;
  saving: boolean;
  onGuardarIgual: () => void;
  onCerrar: () => void;
}) {
  return (
    <BottomSheet
      open={alerta !== null}
      ariaLabel="No hay stock suficiente"
      variant="accent"
      onClose={onCerrar}
      bloqueada={saving}
    >
      <h2 className="font-display text-[24px] text-text">No hay stock suficiente</h2>
      {alerta && <TextoAvisoStock aviso={alerta} className="mt-2 text-[16px] text-text-muted" />}
      <div className="mt-5 flex gap-2">
        <BotonAccion
          onClick={onGuardarIgual}
          cargando={saving}
          textoCargando="Guardando…"
          className={`${BOTON_PRIMARIO} flex-[1.6] px-4`}
        >
          Guardar igual
        </BotonAccion>
        <button
          type="button"
          onClick={onCerrar}
          disabled={saving}
          className={`${BOTON_SECUNDARIO} flex-1 px-4`}
        >
          Revisar cantidades
        </button>
      </div>
    </BottomSheet>
  );
}
