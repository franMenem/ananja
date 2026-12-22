import type { ReactNode } from "react";

/**
 * Campos de un formulario que no se pueden tocar mientras se envía lo que
 * muestran (o mientras un aviso con "Guardar igual" espera respuesta). Con
 * `contents` el fieldset no ocupa lugar: la disposición es la de siempre. Los
 * botones de guardar van afuera.
 */
export function CamposBloqueables({ bloqueado, children }: { bloqueado: boolean; children: ReactNode }) {
  return (
    <fieldset disabled={bloqueado} className="contents">
      {children}
    </fieldset>
  );
}
