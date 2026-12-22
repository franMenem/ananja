// Reglas de las pantallas en tabla de la revendedora. Datos inventados.
import { describe, expect, it } from "vitest";

import { datosDelPago, estadoLoQueDebes, textoSinPrecio } from "@/lib/dominio/mi-tablas";

const PENDIENTE = { montoCentavos: 30000, estado: "pendiente" as const };
const CONFIRMADO = { montoCentavos: 50000, estado: "confirmado" as const };

describe("datosDelPago", () => {
  it("con todo leído precarga la deuda menos lo pendiente", () => {
    expect(datosDelPago(100000, [PENDIENTE, CONFIRMADO])).toEqual({
      debeCentavos: 100000,
      pendienteCentavos: 30000,
      sugeridoCentavos: 70000,
    });
  });

  it("sin la deuda: no es 0 y no precarga", () => {
    expect(datosDelPago(null, [PENDIENTE])).toEqual({
      debeCentavos: null,
      pendienteCentavos: 30000,
      sugeridoCentavos: 0,
    });
  });

  it("sin los pagos: no precarga la deuda entera", () => {
    expect(datosDelPago(100000, null)).toEqual({
      debeCentavos: 100000,
      pendienteCentavos: null,
      sugeridoCentavos: 0,
    });
  });
});

describe("estadoLoQueDebes", () => {
  it("'Al día' solo con las dos lecturas", () => {
    expect(estadoLoQueDebes(0, 0).alDia).toBe(true);
    expect(estadoLoQueDebes(null, 0).alDia).toBe(false);
    expect(estadoLoQueDebes(0, null).alDia).toBe(false);
  });

  it("'por confirmar' solo si se leyeron los pagos y hay algo", () => {
    expect(estadoLoQueDebes(null, 500).porConfirmarCentavos).toBe(500);
    expect(estadoLoQueDebes(500, null).porConfirmarCentavos).toBeNull();
    expect(estadoLoQueDebes(500, 0).porConfirmarCentavos).toBeNull();
  });
});

it("textoSinPrecio", () => {
  expect(textoSinPrecio(2)).toBe("2 sin precio cargado");
});
