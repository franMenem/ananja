import { describe, expect, it } from "vitest";

import { calcularDeudaAceiteLoteUsdCentavos } from "@/lib/dominio/costos-lote";

/**
 * `calcularDeudaAceiteLoteUsdCentavos` — espejo puro de
 * `__SCHEMA__.sincronizar_deuda_aceite_lote`
 * (`supabase/migrations/0047_deuda_aceite_proveedor.sql`): la deuda
 * automática con el proveedor de aceite nace SOLO cuando el precio de la
 * línea de aceite del lote vino de la rama USD × dólar de
 * `aplicar_costos_lote` (`usaBranchUsd`) — un ARS explícito o el promedio
 * del tanque no dan un USD/L confiable, así que no se inventa una deuda.
 */
describe("calcularDeudaAceiteLoteUsdCentavos", () => {
  it("140 L a USD 3,50/L (rama USD × dólar) -> USD 490,00 de deuda", () => {
    expect(
      calcularDeudaAceiteLoteUsdCentavos({
        litros: 140,
        usaBranchUsd: true,
        usdPorLitroCentavos: 350, // USD 3,50
      }),
    ).toBe(49_000); // USD 490,00 en centavos
  });

  it("escala con los litros (33,333 L a USD 3,50/L)", () => {
    expect(
      calcularDeudaAceiteLoteUsdCentavos({
        litros: 33.333,
        usaBranchUsd: true,
        usdPorLitroCentavos: 350,
      }),
    ).toBe(11_667); // round(33.333 * 400) = 11.666,55 -> 11.667
  });

  it("precio ARS explícito (usaBranchUsd false): null — no se inventa un USD", () => {
    expect(
      calcularDeudaAceiteLoteUsdCentavos({
        litros: 140,
        usaBranchUsd: false,
        usdPorLitroCentavos: 350,
      }),
    ).toBeNull();
  });

  it("promedio del tanque (usaBranchUsd false, sin USD/L cargado): null", () => {
    expect(
      calcularDeudaAceiteLoteUsdCentavos({
        litros: 140,
        usaBranchUsd: false,
        usdPorLitroCentavos: null,
      }),
    ).toBeNull();
  });

  it("sin litros (0): null, aunque haya USD/L cargado", () => {
    expect(
      calcularDeudaAceiteLoteUsdCentavos({
        litros: 0,
        usaBranchUsd: true,
        usdPorLitroCentavos: 350,
      }),
    ).toBeNull();
  });

  it("rama USD pero sin usdPorLitroCentavos (caso defensivo): null", () => {
    expect(
      calcularDeudaAceiteLoteUsdCentavos({
        litros: 140,
        usaBranchUsd: true,
        usdPorLitroCentavos: null,
      }),
    ).toBeNull();
  });
});
