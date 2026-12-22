import { describe, expect, it } from "vitest";

import { NEGOCIO } from "@/lib/negocio";

import {
  calcularDeudaConPendientes,
  comprobanteObligatorio,
  DESTINO_CUENTA,
  filtrarPagosPorEstado,
  historialPagos,
  mediosPermitidosPago,
  pagoRevendedorFila,
  ponerTextoDestino,
  textoDestinoPago,
  textoEstadoPago,
  type MovimientoPago,
  type PagoHistorial,
  type PagoRevendedorFuente,
  type RendicionHistorial,
} from "@/lib/dominio/pagos-revendedor";

describe("calcularDeudaConPendientes", () => {
  it("solo los pagos pendientes suman a 'pendiente de confirmar'", () => {
    const r = calcularDeudaConPendientes(5000000, [
      { montoCentavos: 1000000, estado: "pendiente" },
      { montoCentavos: 700000, estado: "confirmado" },
      { montoCentavos: 300000, estado: "rechazado" },
      { montoCentavos: 500000, estado: "pendiente" },
    ]);
    expect(r).toEqual({
      debeCentavos: 5000000,
      pendienteCentavos: 1500000,
      aPagarSugeridoCentavos: 3500000,
    });
  });

  it("la precarga nunca es negativa (ya informó todo o más)", () => {
    expect(
      calcularDeudaConPendientes(1000000, [{ montoCentavos: 1500000, estado: "pendiente" }])
        .aPagarSugeridoCentavos,
    ).toBe(0);
  });

  it("con saldo a favor (pagó de más) no sugiere pagar nada", () => {
    const r = calcularDeudaConPendientes(-20000, []);
    expect(r.debeCentavos).toBe(-20000);
    expect(r.aPagarSugeridoCentavos).toBe(0);
  });
});

describe("historialPagos", () => {
  const pago = (p: Partial<PagoHistorial> & { id: string }): PagoHistorial => ({
    montoCentavos: 100000,
    medioPago: "mercado_pago",
    fecha: "2026-09-10",
    createdAt: "2026-09-10T10:00:00+00:00",
    estado: "pendiente",
    motivoRechazo: null,
    rendicionId: null,
    destinatarioId: null,
    ...p,
  });
  const rendicion = (r: Partial<RendicionHistorial> & { id: string }): RendicionHistorial => ({
    montoCentavos: 200000,
    medioPago: "efectivo",
    fecha: "2026-09-08",
    createdAt: "2026-09-08T10:00:00+00:00",
    via: "directo_cuenta",
    tenedorId: null,
    ...r,
  });

  it("no repite la rendición que se creó al confirmar un pago", () => {
    const movimientos = historialPagos(
      [pago({ id: "p1", estado: "confirmado", rendicionId: "r1" })],
      [rendicion({ id: "r1", fecha: "2026-09-10" })],
    );
    expect(movimientos).toHaveLength(1);
    expect(movimientos[0]).toMatchObject({ id: "p1", origen: "pago", estado: "confirmado" });
  });

  it("una rendición que cargó un admin directo aparece como confirmada", () => {
    const movimientos = historialPagos([], [rendicion({ id: "r9" })]);
    expect(movimientos).toEqual([
      expect.objectContaining({ id: "r9", origen: "rendicion", estado: "confirmado", motivoRechazo: null }),
    ]);
  });

  it("ordena del más reciente al más viejo (fecha y después hora de carga)", () => {
    const movimientos = historialPagos(
      [
        pago({ id: "tarde", fecha: "2026-09-10", createdAt: "2026-09-10T18:00:00+00:00" }),
        pago({ id: "rechazado", estado: "rechazado", motivoRechazo: "No llegó", fecha: "2026-09-01" }),
        pago({ id: "temprano", fecha: "2026-09-10", createdAt: "2026-09-10T08:00:00+00:00" }),
      ],
      [rendicion({ id: "r", fecha: "2026-09-05" })],
    );
    expect(movimientos.map((m) => m.id)).toEqual(["tarde", "temprano", "r", "rechazado"]);
    expect(movimientos[3].motivoRechazo).toBe("No llegó");
  });
});

describe("historialPagos: a dónde fue la plata", () => {
  const pago = (p: Partial<PagoHistorial> & { id: string }): PagoHistorial => ({
    montoCentavos: 100000,
    medioPago: "mercado_pago",
    fecha: "2026-09-10",
    createdAt: "2026-09-10T10:00:00+00:00",
    estado: "pendiente",
    motivoRechazo: null,
    rendicionId: null,
    destinatarioId: null,
    ...p,
  });
  const rendicion = (r: Partial<RendicionHistorial> & { id: string }): RendicionHistorial => ({
    montoCentavos: 100000,
    medioPago: "efectivo",
    fecha: "2026-09-10",
    createdAt: "2026-09-10T10:00:00+00:00",
    via: "encargado",
    tenedorId: null,
    ...r,
  });
  const destinoDe = (m: MovimientoPago[], id: string) => m.find((x) => x.id === id)!.destino;

  it("pago pendiente: va a quien se lo informó (persona o cuenta)", () => {
    const m = historialPagos(
      [pago({ id: "a", destinatarioId: "enc1" }), pago({ id: "b", destinatarioId: null })],
      [],
    );
    expect(destinoDe(m, "a")).toEqual({ tipo: "persona", personaId: "enc1" });
    expect(destinoDe(m, "b")).toEqual({ tipo: "cuenta" });
  });

  it("pago rechazado: también mira el destinatario del pago", () => {
    const m = historialPagos([pago({ id: "r", estado: "rechazado", destinatarioId: "enc1" })], []);
    expect(destinoDe(m, "r")).toEqual({ tipo: "persona", personaId: "enc1" });
  });

  it("confirmado con rendición directo_cuenta: cuenta, aunque el pago nombrara a una persona", () => {
    const m = historialPagos(
      [pago({ id: "p", estado: "confirmado", rendicionId: "r1", destinatarioId: "enc1" })],
      [rendicion({ id: "r1", via: "directo_cuenta" })],
    );
    expect(destinoDe(m, "p")).toEqual({ tipo: "cuenta" });
  });

  it("la rendición manda: el tenedor puede ser otro que el destinatario del pago", () => {
    const m = historialPagos(
      [pago({ id: "p", estado: "confirmado", rendicionId: "r1", destinatarioId: "enc1" })],
      [rendicion({ id: "r1", via: "encargado", tenedorId: "enc2" })],
    );
    expect(destinoDe(m, "p")).toEqual({ tipo: "persona", personaId: "enc2" });
  });

  it("rendición cargada por un admin: por via y tenedor", () => {
    const m = historialPagos(
      [],
      [
        rendicion({ id: "x", via: "encargado", tenedorId: "enc1" }),
        rendicion({ id: "y", via: "cliente_directo" }),
        rendicion({ id: "z", via: "directo_cuenta" }),
      ],
    );
    expect(destinoDe(m, "x")).toEqual({ tipo: "persona", personaId: "enc1" });
    expect(destinoDe(m, "y")).toEqual({ tipo: "cuenta" });
    expect(destinoDe(m, "z")).toEqual({ tipo: "cuenta" });
  });

  it("confirmado sin rendición localizable (sin id o eliminada): vuelve al destinatario del pago", () => {
    const m = historialPagos(
      [
        pago({ id: "sin", estado: "confirmado", rendicionId: null, destinatarioId: "enc1" }),
        pago({ id: "borrada", estado: "confirmado", rendicionId: "ya-no-esta", destinatarioId: null }),
      ],
      [],
    );
    expect(destinoDe(m, "sin")).toEqual({ tipo: "persona", personaId: "enc1" });
    expect(destinoDe(m, "borrada")).toEqual({ tipo: "cuenta" });
  });

  it("encargado sin tenedor: desconocido", () => {
    const m = historialPagos([], [rendicion({ id: "x", via: "encargado", tenedorId: null })]);
    expect(destinoDe(m, "x")).toEqual({ tipo: "desconocido" });
  });
});

describe("textoDestinoPago", () => {
  const nombres = new Map([["enc1", "Marcela"]]);
  it("cuenta: el destino de la cuenta del negocio", () => {
    expect(textoDestinoPago({ tipo: "cuenta" }, { nombrePorId: nombres, contexto: "revendedora" })).toBe(
      `Cuenta de ${NEGOCIO.nombre}`,
    );
  });
  it("persona con nombre: el nombre", () => {
    expect(
      textoDestinoPago({ tipo: "persona", personaId: "enc1" }, { nombrePorId: nombres, contexto: "revendedora" }),
    ).toBe("Marcela");
  });
  it("persona sin nombre: 'Un encargado de <negocio>' para la revendedora, 'Un encargado' para admin", () => {
    const d = { tipo: "persona", personaId: "otro" } as const;
    expect(textoDestinoPago(d, { nombrePorId: nombres, contexto: "revendedora" })).toBe(
      `Un encargado de ${NEGOCIO.nombre}`,
    );
    expect(textoDestinoPago(d, { nombrePorId: nombres, contexto: "admin" })).toBe("Un encargado");
  });
  it("desconocido: null (no se muestra la línea)", () => {
    expect(textoDestinoPago({ tipo: "desconocido" }, { nombrePorId: nombres, contexto: "admin" })).toBeNull();
  });
  it("ponerTextoDestino completa destinoTexto de cada movimiento", () => {
    const m = historialPagos(
      [
        {
          id: "p",
          montoCentavos: 1,
          medioPago: "banco",
          fecha: "2026-09-10",
          createdAt: "2026-09-10T10:00:00+00:00",
          estado: "pendiente",
          motivoRechazo: null,
          rendicionId: null,
          destinatarioId: "enc1",
        },
      ],
      [],
    );
    expect(m[0].destinoTexto).toBeNull();
    expect(ponerTextoDestino(m, { nombrePorId: nombres, contexto: "admin" })[0].destinoTexto).toBe("Marcela");
  });
});

describe("medios y comprobante", () => {
  it("a un encargado se le puede pagar en efectivo; a Ananja no", () => {
    expect(mediosPermitidosPago({ id: "t", nombre: "Laura" })).toContain("efectivo");
    expect(mediosPermitidosPago(null)).toEqual(["mercado_pago", "banco"]);
  });

  it("el comprobante es obligatorio salvo en efectivo", () => {
    expect(comprobanteObligatorio("efectivo")).toBe(false);
    expect(comprobanteObligatorio("banco")).toBe(true);
    expect(comprobanteObligatorio("mercado_pago")).toBe(true);
    expect(comprobanteObligatorio(null)).toBe(false);
  });
});

// --- Lista admin de pagos (`/comprobantes?tab=pagos`) ---------------------

function pagoFuente(parcial: Partial<PagoRevendedorFuente> = {}): PagoRevendedorFuente {
  return {
    id: "p1",
    monto_centavos: 1_250_000,
    medio_pago: "mercado_pago",
    fecha: "2026-10-01",
    created_at: "2026-10-01T15:00:00Z",
    nota: null,
    estado: "pendiente",
    resuelto_en: null,
    motivo_rechazo: null,
    imagen_path: "revendedores/v1/foto.jpg",
    destinatario_id: "enc1",
    vendedor: { nombre: "Sofi" },
    destinatario: { nombre: "Laura" },
    resolvio: null,
    ...parcial,
  };
}

describe("pagoRevendedorFila", () => {
  it("a un encargado: destino es el nombre del encargado", () => {
    const f = pagoRevendedorFila(pagoFuente());
    expect(f).toMatchObject({
      id: "p1",
      quienPago: "Sofi",
      destino: "Laura",
      montoCentavos: 1_250_000,
      medioPago: "mercado_pago",
      fecha: "2026-10-01",
      informadoEn: "2026-10-01T15:00:00Z",
      estado: "pendiente",
      estadoLabel: "Por confirmar",
      resueltoPor: null,
      resueltoEn: null,
      motivoRechazo: null,
      nota: null,
      imagenPath: "revendedores/v1/foto.jpg",
    });
  });

  it("directo a la Cuenta Ananja cuando destinatario_id es null", () => {
    const f = pagoRevendedorFila(pagoFuente({ destinatario_id: null, destinatario: null }));
    expect(f.destino).toBe(DESTINO_CUENTA);
    expect(DESTINO_CUENTA).toBe("Cuenta de Ananja");
  });

  it("confirmado: trae quién y cuándo lo resolvió", () => {
    const f = pagoRevendedorFila(
      pagoFuente({
        estado: "confirmado",
        resolvio: { nombre: "Nico" },
        resuelto_en: "2026-10-02T12:00:00Z",
      }),
    );
    expect(f.estado).toBe("confirmado");
    expect(f.estadoLabel).toBe("Confirmado");
    expect(f.resueltoPor).toBe("Nico");
    expect(f.resueltoEn).toBe("2026-10-02T12:00:00Z");
  });

  it("rechazado: trae el motivo", () => {
    const f = pagoRevendedorFila(
      pagoFuente({
        estado: "rechazado",
        resolvio: { nombre: "Nico" },
        motivo_rechazo: "El monto no coincide",
      }),
    );
    expect(f.estado).toBe("rechazado");
    expect(f.estadoLabel).toBe("Rechazado");
    expect(f.motivoRechazo).toBe("El monto no coincide");
  });

  it("efectivo sin foto y con nota", () => {
    const f = pagoRevendedorFila(
      pagoFuente({ medio_pago: "efectivo", imagen_path: null, nota: "Se lo di en mano" }),
    );
    expect(f.imagenPath).toBeNull();
    expect(f.nota).toBe("Se lo di en mano");
  });

  it("estado desconocido se trata como pendiente", () => {
    expect(pagoRevendedorFila(pagoFuente({ estado: "algo-raro" })).estado).toBe("pendiente");
  });

  it("nombres que no se pudieron resolver caen a un texto genérico", () => {
    const f = pagoRevendedorFila(pagoFuente({ vendedor: null, destinatario: null }));
    expect(f.quienPago).toBe("Una revendedora");
    expect(f.destino).toBe("Su encargado");
  });
});

describe("filtrarPagosPorEstado", () => {
  const filas = [
    pagoRevendedorFila(pagoFuente({ id: "a", estado: "pendiente" })),
    pagoRevendedorFila(pagoFuente({ id: "b", estado: "confirmado" })),
    pagoRevendedorFila(pagoFuente({ id: "c", estado: "rechazado" })),
    pagoRevendedorFila(pagoFuente({ id: "d", estado: "confirmado" })),
  ];

  it("todos devuelve la lista entera y en el mismo orden", () => {
    expect(filtrarPagosPorEstado(filas, "todos").map((f) => f.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("filtra por cada estado conservando el orden", () => {
    expect(filtrarPagosPorEstado(filas, "pendiente").map((f) => f.id)).toEqual(["a"]);
    expect(filtrarPagosPorEstado(filas, "confirmado").map((f) => f.id)).toEqual(["b", "d"]);
    expect(filtrarPagosPorEstado(filas, "rechazado").map((f) => f.id)).toEqual(["c"]);
  });

  it("un estado sin pagos da lista vacía", () => {
    expect(filtrarPagosPorEstado([filas[0]], "rechazado")).toEqual([]);
  });
});

describe("textoEstadoPago", () => {
  it("pendiente: sin 'por …'", () => {
    expect(textoEstadoPago(pagoRevendedorFila(pagoFuente()))).toBe("Por confirmar");
  });

  it("confirmado y rechazado: dicen quién", () => {
    const resolvio = { nombre: "Nico" };
    expect(
      textoEstadoPago(pagoRevendedorFila(pagoFuente({ estado: "confirmado", resolvio }))),
    ).toBe("Confirmado por Nico");
    expect(
      textoEstadoPago(pagoRevendedorFila(pagoFuente({ estado: "rechazado", resolvio }))),
    ).toBe("Rechazado por Nico");
  });

  it("resuelto sin saber quién: solo el estado", () => {
    expect(textoEstadoPago(pagoRevendedorFila(pagoFuente({ estado: "confirmado" })))).toBe(
      "Confirmado",
    );
  });
});
