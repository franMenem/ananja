/**
 * Fila Total de las tablas de la coordinadora (ficha y `/mi`). Puras: solo
 * suman lo que las filas muestran. Un dato desconocido (`null`) deja su total
 * desconocido.
 */

import type { RevendedoraCoordinador } from "@/lib/dominio/coordinador";

export type TotalesRevendedoras = {
  botellas: number | null;
  valorCentavos: number | null;
  debeCentavos: number | null;
};

/** Suma lo positivo: un valor o una deuda que no es mayor que 0 no se muestra
 * como cifra ("—" / "Al día"), así que tampoco resta en el total. */
function sumarMostrado(valores: (number | null)[]): number | null {
  let total = 0;
  for (const v of valores) {
    if (v === null) return null;
    if (v > 0) total += v;
  }
  return total;
}

export function totalesDeRevendedoras(filas: RevendedoraCoordinador[]): TotalesRevendedoras {
  return {
    // Las botellas sí pueden ser negativas y la celda muestra el número.
    botellas: filas.reduce<number | null>(
      (acc, f) => (acc === null || f.enPoder === null ? null : acc + f.enPoder),
      0,
    ),
    valorCentavos: sumarMostrado(filas.map((f) => f.valorEnPoderCentavos)),
    debeCentavos: sumarMostrado(filas.map((f) => f.debeCentavos)),
  };
}
