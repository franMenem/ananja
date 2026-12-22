/** Origen del movimiento en una palabra: Compra, Consumo de pedido o Ajuste. */
export function fraseMovimientoInsumo(m: { gasto_id: string | null; lote_id: string | null }): string {
  if (m.gasto_id) return "Compra";
  if (m.lote_id) return "Consumo de pedido";
  return "Ajuste";
}
