// @vitest-environment jsdom
// Eliminar una feria y cambiar lo que se le cobra a cada revendedora (0104). Datos inventados.
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

const refresh = vi.fn();
const push = vi.fn();
vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }), usePathname: () => "/ferias" }));
const rpc = vi.fn();
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc }) }));

import { DetalleFeria } from "@/components/ferias/detalle-feria";
import { mensajeErrorFeria, mensajeErrorPrecioFeria } from "@/lib/dominio/feria";
import {
  diferenciaDeuda,
  personasDeFeria,
  preciosPorTamano,
  preciosQueCambian,
  textoEliminarPersona,
  textoLeCobras,
  textoPartesCerradas,
  type CuentasFeria,
  type ItemFeria,
} from "@/lib/dominio/feria-precio-eliminar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const item = (o: Partial<ItemFeria> = {}): ItemFeria => ({
  id: "i1",
  vendedorId: "v1",
  productoId: "a",
  cantidad: 10,
  cobradoCentavos: 540000,
  costoAnanjaCentavos: 500000,
  ventas: [],
  ...o,
});
const cuentas = (items: ItemFeria[], persona: Partial<CuentasFeria["personas"][string]> = {}): CuentasFeria => ({
  items,
  personas: { v1: { nombre: "Ana", deudaCentavos: 1080000, pago: false, encargado: null, ...persona } },
});
const parte = (o: Record<string, unknown> = {}) =>
  ({
    feria_id: "f1", vendedor_id: "v1", vendedor_nombre: "Ana", estado: "pendiente", cerrada_at: null,
    entregadas: 10, devueltas: 0, degustadas: 0, degustadas_carga: 0, degustadas_cierre: 0, vendidas: 0, faltan: 10,
    total_vendido_centavos: 0, costo_centavos: 0, efectivo_centavos: 0, mercado_pago_centavos: 0, banco_centavos: 0,
    ...o,
  }) as never;
const producto = {
  feria_id: "f1", vendedor_id: "v1", producto_id: "a", producto_nombre: "250 ml", entregadas: 10, vendidas: 0,
  devueltas: 0, degustadas: 0, degustadas_carga: 0, degustadas_cierre: 0, precio_feria_centavos: 900000,
} as never;
const plano = (t: string | null | undefined) => (t ?? "").replace(/\s+/g, " ");

let root: Root | null = null;
let caja: HTMLElement | null = null;
function montar(ui: ReactElement) {
  caja = document.body.appendChild(document.createElement("div"));
  root = createRoot(caja);
  act(() => root!.render(ui));
}
const detalle = (c: CuentasFeria | null, participantes = [parte()], estado = "abierta") => (
  <DetalleFeria
    feria={{ id: "f1", admin_id: null, created_at: "", nota: null, lugar: null, nombre: "Feria X", estado, fecha: "2026-11-01" }}
    participantes={participantes}
    productosPorPersona={{ v1: [producto] }}
    cuentas={c}
    revendedoras={[]}
  />
);
afterEach(() => {
  act(() => root?.unmount());
  caja?.remove();
  root = null;
  vi.clearAllMocks();
});
const boton = (t: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim().startsWith(t));
const clic = async (t: string) => {
  const b = boton(t);
  if (!b) throw new Error(`no hay botón ${t}`);
  await act(async () => b.click());
};
const hoja = () => document.querySelector('[role="dialog"]');
async function escribir(valor: string) {
  const input = hoja()!.querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, valor);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("cálculos", () => {
  it("suma por persona, también quien llevó botellas y ya no participa", () => {
    const c = cuentas([
      item({ ventas: [{ cantidad: 2, cobradoCentavos: 540000 }] }),
      item({ id: "i2", vendedorId: "v2", cantidad: 3 }),
    ]);
    c.personas.v2 = { nombre: "Bea", deudaCentavos: 0, pago: false, encargado: null };
    expect(personasDeFeria([{ vendedor_id: "v1", vendedor_nombre: "Ana", degustadas_carga: 1 }], c)).toEqual([
      { vendedorId: "v1", nombre: "Ana", entregadas: 10, vendidas: 2, degustadasCarga: 1 },
      { vendedorId: "v2", nombre: "Bea", entregadas: 3, vendidas: 0, degustadasCarga: 0 },
    ]);
  });

  it("dice qué pasa con lo de cada una", () => {
    const p = { vendedorId: "v1", nombre: "Ana", entregadas: 11, vendidas: 0, degustadasCarga: 1 };
    expect(textoEliminarPersona(p)).toBe("Las 11 botellas de Ana vuelven al depósito, y 1 de degustación.");
    expect(textoEliminarPersona({ ...p, entregadas: 0 })).toBe("La botella de degustación de Ana vuelve al depósito.");
    expect(textoEliminarPersona({ ...p, entregadas: 0, degustadasCarga: 0 })).toBe("Ana no tiene botellas cargadas.");
    expect(textoEliminarPersona({ ...p, vendidas: 7 })).toContain("Ana ya vendió 7: sus botellas y ventas quedan");
  });

  it("nombra a todas las que cerraron", () => {
    const cerrada = (vendedor_nombre: string) => ({ estado: "cerrada", vendedor_nombre });
    expect(textoPartesCerradas([{ estado: "pendiente", vendedor_nombre: "Ana" }])).toBeNull();
    expect(textoPartesCerradas([cerrada("Ana")])).toContain("Ana ya cerró su parte");
    expect(textoPartesCerradas([cerrada("Ana"), cerrada("Bea"), cerrada("Caro")])).toContain("Ana, Bea y Caro ya cerraron");
  });

  it("precio por tamaño: uno, varios o ninguno", () => {
    const texto = (items: ItemFeria[]) => plano(textoLeCobras(preciosPorTamano(items).get("a")));
    expect(texto([item()])).toBe("$ 5.400,00");
    expect(texto([item({ cobradoCentavos: 600000 }), item({ id: "i2" })])).toBe("$ 5.400,00 a $ 6.000,00");
    expect(texto([item({ cobradoCentavos: null })])).toBe("—");
  });

  it("cambia si el renglón o una venta suya tiene otro precio; la deuda, solo por lo vendido", () => {
    const vendido = item({ ventas: [{ cantidad: 2, cobradoCentavos: 500000 }] });
    expect(preciosQueCambian([item()], new Map([["a", 540000]]))).toEqual([]);
    expect(preciosQueCambian([vendido], new Map([["a", 540000]]))).toEqual([{ productoId: "a", precioCentavos: 540000 }]);
    expect(diferenciaDeuda([vendido], new Map([["a", 600000]]))).toBe(200000);
    expect(diferenciaDeuda([item()], new Map([["a", 600000]]))).toBe(0);
  });
});

describe("textos de error", () => {
  it("usan los nombres del detalle", () => {
    expect(mensajeErrorFeria("PARTES_CERRADAS", '{"personas":["Ana","Bea"]}')).toContain("Ana y Bea ya cerraron su parte");
    expect(mensajeErrorFeria("ENTREGA_CON_DEVOLUCIONES", '{"origen":"manual","persona":"Ana"}')).toContain("Eliminá primero esa devolución");
    expect(mensajeErrorPrecioFeria("PARTICIPACION_CERRADA")).toBe("Ya cerró su parte. Reabrila para cambiar el precio.");
    expect(mensajeErrorPrecioFeria("VENTA_DE_OTRA_FERIA", '{"feria":"Otra"}')).toContain("«Otra»");
    expect(mensajeErrorPrecioFeria("PLATA_YA_DEPOSITADA", '{"tenedor":"Cora"}')).toContain("Cora ya le pasó a Ananja más");
    expect(mensajeErrorPrecioFeria("DIFERENCIA_YA_PAGADA", '{"encargado":"Cora"}')).toContain("a Cora ya se le pagó");
    expect(mensajeErrorPrecioFeria("PLATA_YA_DEPOSITADA", "roto")).not.toContain("undefined");
  });
});

describe("Eliminar feria", () => {
  it("manda lo que se vio y va a la lista", async () => {
    rpc.mockResolvedValueOnce({ data: {}, error: null });
    montar(detalle(cuentas([item()])));
    await clic("Eliminar feria");
    expect(hoja()!.textContent).toContain("Las 10 botellas de Ana vuelven al depósito.");
    expect(hoja()!.textContent).toContain("No se puede deshacer.");
    await clic("Sí, eliminar");
    expect(rpc).toHaveBeenCalledWith("feria_eliminar", {
      p_feria_id: "f1",
      p_antes: [{ vendedor_id: "v1", entregadas: 10, vendidas: 0, degustadas_carga: 0 }],
    });
    expect(push).toHaveBeenCalledWith("/ferias");
  });

  it("con error queda abierta y no navega; un corte no refresca", async () => {
    montar(detalle(cuentas([item()])));
    await clic("Eliminar feria");
    rpc.mockResolvedValueOnce({ data: null, error: { message: "FERIA_CAMBIO", code: "P0001" } });
    await clic("Sí, eliminar");
    expect(hoja()!.textContent).toContain("La feria cambió mientras la mirabas.");
    // Se releen los datos: si no, reintentar mandaría lo mismo.
    expect(refresh).toHaveBeenCalledTimes(1);
    rpc.mockResolvedValueOnce({ data: null, error: { message: "fetch failed", code: "" } });
    await clic("Sí, eliminar");
    expect(hoja()!.textContent).toContain("No sabemos si se hizo.");
    expect(push).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("no se ofrece con una parte cerrada, con la feria cerrada ni sin los datos", () => {
    montar(detalle(cuentas([item()]), [parte({ estado: "cerrada" })]));
    expect(boton("Eliminar feria")).toBeUndefined();
    expect(document.body.textContent).toContain("No se puede eliminar: Ana ya cerró su parte.");
    act(() => root!.render(detalle(cuentas([item()]), [parte({ estado: "cerrada" })], "cerrada")));
    expect(boton("Eliminar feria")).toBeUndefined();
    act(() => root!.render(detalle(null)));
    expect(boton("Eliminar feria")).toBeUndefined();
    expect(boton("Cambiar lo que le cobrás")).toBeUndefined();
    expect(document.body.textContent).toContain("No se pudo cargar lo que le cobrás a cada una.");
  });
});

describe("Cambiar lo que le cobrás", () => {
  const vendido = item({ ventas: [{ cantidad: 2, cobradoCentavos: 540000 }] });

  it("muestra la deuda nueva y manda todos los renglones como se vieron", async () => {
    montar(detalle(cuentas([vendido], { pago: true, encargado: "Cora" })));
    await clic("Cambiar lo que le cobrás");
    expect(hoja()!.querySelector("input")!.value).toBe("5.400,00");
    expect(hoja()!.textContent).not.toContain("su deuda pasa");
    await escribir("6000");
    expect(plano(hoja()!.textContent)).toContain("Ya vendió 2: su deuda pasa de $ 10.800,00 a $ 12.000,00.");
    expect(hoja()!.textContent).toContain("También puede cambiar lo que Cora tiene que pasarle a Ananja");
    rpc.mockResolvedValueOnce({ data: {}, error: null });
    await clic("Guardar");
    expect(rpc).toHaveBeenCalledWith("feria_cambiar_precio", {
      p_feria_id: "f1",
      p_vendedor_id: "v1",
      p_precios: [{ producto_id: "a", precio_centavos: 600000 }],
      p_antes: [{ item_id: "i1", costo_centavos: 540000, cantidad: 10, vendidas: 2 }],
    });
    expect(hoja()).toBeNull();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("avisa si queda por debajo del costo Ananja y no deja guardar cero ni sin cambios", async () => {
    montar(detalle(cuentas([item()])));
    await clic("Cambiar lo que le cobrás");
    await clic("Guardar");
    expect(hoja()!.textContent).toContain("No cambiaste ningún precio.");
    await escribir("4000");
    expect(plano(hoja()!.textContent)).toContain("Ojo: es menos que el costo Ananja ($ 5.000,00).");
    await escribir("0");
    await clic("Guardar");
    expect(hoja()!.textContent).toContain("Revisá el precio de 250 ml");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("con varios precios arranca vacío y dice los de hoy; vacío no cambia", async () => {
    montar(detalle(cuentas([item(), item({ id: "i2", cobradoCentavos: 600000 })])));
    await clic("Cambiar lo que le cobrás");
    expect(hoja()!.querySelector("input")!.value).toBe("");
    expect(plano(hoja()!.textContent)).toContain("Hoy: $ 5.400,00 y $ 6.000,00");
    await clic("Guardar");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("tras un corte, volver al precio de antes se manda igual; si la feria cambió, se relee", async () => {
    montar(detalle(cuentas([item()])));
    await clic("Cambiar lo que le cobrás");
    await escribir("6000");
    rpc.mockResolvedValueOnce({ data: null, error: { message: "fetch failed", code: "" } });
    await clic("Guardar");
    await escribir("5400");
    rpc.mockResolvedValueOnce({ data: null, error: { message: "FERIA_CAMBIO", code: "P0001" } });
    await clic("Guardar");
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc.mock.calls[1][1].p_precios).toEqual([{ producto_id: "a", precio_centavos: 540000 }]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("sin deuda conocida dice solo la diferencia; un precio que falta se nombra", async () => {
    montar(detalle(cuentas([vendido, item({ id: "i2", cobradoCentavos: null })], { deudaCentavos: null })));
    await clic("Cambiar lo que le cobrás");
    expect(plano(hoja()!.textContent)).toContain("Hoy: $ 5.400,00 y sin precio");
    await escribir("6000");
    expect(plano(hoja()!.textContent)).toContain("Ya vendió 2: su deuda sube $ 1.200,00.");
  });

  it("un corte deja lo escrito y no refresca; al reabrir arranca limpia", async () => {
    montar(detalle(cuentas([item()])));
    await clic("Cambiar lo que le cobrás");
    await escribir("6000");
    rpc.mockResolvedValueOnce({ data: null, error: { message: "fetch failed", code: "" } });
    await clic("Guardar");
    expect(hoja()!.textContent).toContain("Podés probar de nuevo: no se duplica.");
    expect(hoja()!.querySelector("input")!.value).toMatch(/^6\.?000/);
    expect(refresh).not.toHaveBeenCalled();
    await clic("Cancelar");
    await clic("Cambiar lo que le cobrás");
    expect(hoja()!.querySelector("input")!.value).toBe("5.400,00");
    expect(hoja()!.querySelector('[role="alert"]')).toBeNull();
  });
});
