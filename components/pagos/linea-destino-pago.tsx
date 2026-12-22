/**
 * Línea "a quién fue el pago" del detalle de un renglón de pago. Una sola
 * para `/mi` ("Se lo diste a") y la ficha de admin ("Se lo pagó a"), así las
 * dos pantallas no quedan desparejas. Sin texto (destino desconocido) no
 * dibuja nada.
 */
export function LineaDestinoPago({
  texto,
  rotulo,
}: {
  /** `MovimientoPago.destinoTexto`. */
  texto: string | null;
  rotulo: "Se lo diste a:" | "Se lo pagó a:";
}) {
  if (!texto) return null;
  return (
    <p>
      <span className="font-semibold text-text">{rotulo}</span> {texto}
    </p>
  );
}
