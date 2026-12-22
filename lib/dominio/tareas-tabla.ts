/** Textos de las tablas de `/tareas`. Puro. */

import { diasEntre, fechaArgentinaDeTimestamp, fechaDeTabla } from "@/lib/fechas";

/** Columna "Cuándo" de Avisos: "Hoy", "Ayer" o la fecha ("1 oct"; con el año
 * solo si no es el actual). El día es el de Argentina; `hoy` es "yyyy-mm-dd". */
export function cuandoAviso(iso: string, hoy: string): string {
  const dia = fechaArgentinaDeTimestamp(iso);
  const dias = diasEntre(dia, hoy);
  if (dias <= 0) return "Hoy";
  if (dias === 1) return "Ayer";
  return fechaDeTabla(dia, hoy);
}
