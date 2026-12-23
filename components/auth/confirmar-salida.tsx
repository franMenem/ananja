import { BottomSheet } from "@/components/bottom-sheet";
import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";

/** "Cerrar sesión" con guardados sin confirmar (ver `useCerrarSesion`). */
export function ConfirmarSalida({
  abierta,
  onCancelar,
  onSalir,
}: {
  abierta: boolean;
  onCancelar: () => void;
  onSalir: () => void;
}) {
  return (
    <BottomSheet open={abierta} onClose={onCancelar} ariaLabel="Cerrar sesión" variant="accent">
      <p className="text-[16px] text-text">Tenés guardados sin confirmar. Si cerrás la sesión, se pierde el aviso.</p>
      <div className="mt-4 flex flex-col gap-2">
        <button type="button" onClick={onSalir} className={`${BOTON_PRIMARIO} flex w-full px-4`}>
          Cerrar sesión
        </button>
        <button type="button" onClick={onCancelar} className={`${BOTON_SECUNDARIO} flex w-full px-4`}>
          Cancelar
        </button>
      </div>
    </BottomSheet>
  );
}
