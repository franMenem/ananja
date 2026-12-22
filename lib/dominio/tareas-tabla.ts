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

/** Lecturas de Tareas que pueden fallar sin tirar abajo la lista. */
export interface TareasSinLeer {
  pagos: boolean;
  depositos: boolean;
  deudas: boolean;
  /** Desde cuándo está la plata en mano: no quita tareas, solo su urgencia. */
  antiguedad: boolean;
}

/** El aviso que acompaña a la lista cuando algo no se pudo leer; `null` si se
 * leyó todo. */
export function avisoDeTareasSinLeer({ pagos, depositos, deudas, antiguedad }: TareasSinLeer): string | null {
  const que = [
    pagos && "los pagos por confirmar",
    depositos && "los depósitos avisados",
    deudas && "las deudas viejas",
  ].filter(Boolean) as string[];
  const frases: string[] = [];
  if (que.length > 0) {
    const lista = que.length === 1 ? que[0] : `${que.slice(0, -1).join(", ")} ni ${que.at(-1)}`;
    frases.push(`No se pudieron leer ${lista}. Puede haber cosas para hacer que no ves.`);
  }
  if (antiguedad) {
    frases.push("No se pudo leer desde cuándo está la plata en mano: puede faltar marcarla como urgente.");
  }
  return frases.length > 0 ? frases.join(" ") : null;
}
