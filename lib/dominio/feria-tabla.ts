/**
 * Totales de las tablas de feria (detalle del admin y `/mi/feria`) — puro.
 * `null` es "no se sabe", no es 0: un sumando desconocido deja el total
 * desconocido y la pantalla muestra "—".
 */

export function sumaONull(valores: (number | null)[]): number | null {
  let total = 0;
  for (const v of valores) {
    if (v === null) return null;
    total += v;
  }
  return total;
}

type FilaDeFeria = {
  entregadas: number | null;
  vendidas: number | null;
  devueltas: number | null;
  degustadas: number | null;
  faltan: number | null;
  total_vendido_centavos: number | null;
};

/** Fila "Total" de la tabla de participantes. */
export function totalesTablaFeria(participantes: FilaDeFeria[]) {
  return {
    entregadas: sumaONull(participantes.map((p) => p.entregadas)),
    vendidas: sumaONull(participantes.map((p) => p.vendidas)),
    devueltas: sumaONull(participantes.map((p) => p.devueltas)),
    faltan: sumaONull(participantes.map((p) => p.faltan)),
    degustadas: sumaONull(participantes.map((p) => p.degustadas)),
    totalVendidoCentavos: sumaONull(participantes.map((p) => p.total_vendido_centavos)),
  };
}

/** Lo que declaró haber juntado una participante que ya cerró. */
export function declaradoCentavos(p: {
  efectivo_centavos: number | null;
  mercado_pago_centavos: number | null;
  banco_centavos: number | null;
}): number | null {
  return sumaONull([p.efectivo_centavos, p.mercado_pago_centavos, p.banco_centavos]);
}

type ProductoDeMiFeria = {
  entregadas: number;
  vendidas: number;
  devueltas: number;
  degustadasCarga: number;
  degustadasCierre: number;
};

/** Fila "Total" de las tablas de `/mi/feria`. */
export function totalesProductosFeria(productos: ProductoDeMiFeria[]) {
  const total = (campo: keyof ProductoDeMiFeria) => productos.reduce((a, p) => a + p[campo], 0);
  return {
    entregadas: total("entregadas"),
    vendidas: total("vendidas"),
    devueltas: total("devueltas"),
    degustadasCarga: total("degustadasCarga"),
    degustadasCierre: total("degustadasCierre"),
  };
}
