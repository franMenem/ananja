import { FilasResultado } from "@/components/plata/resultado-mes";
import { EsqueletoGananciaHeader } from "@/components/ganancia/esqueletos";
import { claseChip } from "@/components/ui/chip";
import { NumeroGrande } from "@/components/ui/numero-grande";
import { Tarjeta } from "@/components/ui/tarjeta";
import { labelDePeriodo } from "@/lib/fechas";
import { reglaGanancia } from "@/lib/dominio/gastos-ganancia-tabla";
import type { DesgloseResultado } from "@/lib/dominio/margen";
import { formatCentavos } from "@/lib/money";

/** Los dos períodos de `/ganancia` — chip "Este mes"/"Este año", default
 * "Este año" (`app/(app)/ganancia/page.tsx`). */
export type Periodo = "mes" | "anio";

const OPCIONES_PERIODO: { value: Periodo; label: string }[] = [
  { value: "mes", label: "Este mes" },
  { value: "anio", label: "Este año" },
];

/**
 * Cabecera de `/ganancia`: los chips de período (siempre visibles, incluso
 * mientras carga) y, cuando ya hay datos (`desglose` no es `null`), la
 * tarjeta con UNA sola ganancia: "Ganaste en <período>" y, debajo, la cuenta
 * en filas (mismo componente que la tarjeta "Resultado" de `/plata`). El
 * número grande es el total de la cuenta, por eso las filas van sin "Ganaste".
 */
export function GananciaHeader({
  periodo,
  onChangePeriodo,
  desglose,
  cargando = false,
}: {
  periodo: Periodo;
  onChangePeriodo: (periodo: Periodo) => void;
  /** `null` mientras carga o si no hay nada que mostrar todavía — la
   * tarjeta no se renderiza en ese caso. */
  desglose: DesgloseResultado | null;
  /** Mientras llega la lectura lenta (`v_margen_ventas`): en lugar de la
   * tarjeta, un esqueleto del mismo tamaño. */
  cargando?: boolean;
}) {
  // Misma regla que las filas y el Total de "Por mes". `null` = hay ventas y
  // ninguna tiene costo.
  const ganancia = desglose
    ? reglaGanancia({
        algunCostoCargado: desglose.algunCostoCargado,
        unidadesSinCosto: desglose.unidadesSinCosto,
        margenCentavos: desglose.gananciaCentavos + desglose.gastosCentavos,
        gastosCentavos: desglose.gastosCentavos,
      }).gananciaCentavos
    : null;

  return (
    <>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Período">
        {OPCIONES_PERIODO.map((opcion) => (
          <button
            key={opcion.value}
            type="button"
            onClick={() => onChangePeriodo(opcion.value)}
            aria-pressed={periodo === opcion.value}
            className={claseChip(periodo === opcion.value)}
          >
            {opcion.label}
          </button>
        ))}
      </div>

      {cargando && <EsqueletoGananciaHeader />}

      {!cargando && desglose && (
        <Tarjeta className="flex flex-col gap-3">
          <NumeroGrande
            etiqueta={`Ganaste en ${labelDePeriodo(desglose.periodo).toLowerCase()}`}
            tono={ganancia === null || ganancia === 0 ? undefined : ganancia > 0 ? "ok" : "debe"}
          >
            {ganancia === null ? "Sin costos cargados" : formatCentavos(ganancia)}
          </NumeroGrande>
          <div className="border-t border-line pt-2">
            <FilasResultado desglose={desglose} mostrarTotal={false} />
          </div>
        </Tarjeta>
      )}
    </>
  );
}
