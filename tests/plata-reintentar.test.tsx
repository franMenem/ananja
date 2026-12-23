// @vitest-environment jsdom
// Repetir no duplica en las pantallas de plata: corte y "Reintentar", editar
// tras un corte, validación que falla con el corte pendiente y hojas que se
// cierran y se reabren. La base es un doble de `guardar_una_vez`. Datos
// inventados.
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Args = Record<string, unknown>;
type Envio = { p_clave: string; p_operacion: string; p_args: Args };
type Resp = { data: unknown; error: { message: string; code: string; details?: string } | null };

/** Lo guardado por clave, como la tabla `operaciones`. */
const guardadas = new Map<string, string>();
const envios: Envio[] = [];
let cortarProxima = false;

const rpc = vi.fn(async (nombre: string, envio: Envio): Promise<Resp> => {
  if (nombre !== "guardar_una_vez") return { data: null, error: { message: "SIN_FUNCION", code: "XX000" } };
  envios.push(structuredClone(envio));
  const resto = { ...envio.p_args };
  delete resto.p_permitir_negativo;
  const hash = JSON.stringify(resto);
  const previo = guardadas.get(envio.p_clave);
  if (previo !== undefined && previo !== hash) {
    return { data: null, error: { message: "OPERACION_YA_GUARDADA", code: "P0001" } };
  }
  guardadas.set(envio.p_clave, hash);
  if (cortarProxima) {
    cortarProxima = false;
    return { data: null, error: { message: "TypeError: Failed to fetch", code: "" } };
  }
  return { data: { gasto_id: "g1" }, error: null };
});

const push = vi.fn();
const notificarPush = vi.fn();
const subir = vi.fn(async (archivo: File) => `carpeta/${archivo.name}`);

vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- no va al <a>
  default: ({ href, children, prefetch: _p, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: () => {} }), usePathname: () => "/" }));
vi.mock("@/components/page-header-context", () => ({ SetFormHeader: () => null }));
vi.mock("@/components/app/form-header-desktop", () => ({ FormHeaderDesktop: () => null }));
vi.mock("@/components/tareas-badge", () => ({ useRefrescarTareas: () => () => {} }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc }) }));
vi.mock("@/lib/push-client", () => ({ notificarPush: (...a: unknown[]) => notificarPush(...a) }));
vi.mock("@/lib/vendedor-actual", () => ({
  useVendedorActual: () => ({ vendedor: { id: "v1", nombre: "Persona" }, loading: false }),
}));
vi.mock("@/app/(app)/gastos/categoria-select", () => ({
  CategoriaSelect: ({ onChange }: { onChange: (id: string) => void }) => (
    <button type="button" onClick={() => onChange("cat1")}>
      Elegir categoría
    </button>
  ),
}));
vi.mock("@/lib/foto-compra", () => ({ subirFotoCompra: (f: File) => subir(f), validarFotoCompra: () => null }));
vi.mock("@/lib/storage", () => ({
  ArchivoInvalidoError: class extends Error {},
  subirComprobantePagoRevendedor: (f: File) => subir(f),
  subirComprobanteDepositoCoordinador: (f: File) => subir(f),
  validarArchivoComprobante: () => null,
}));

import { AjusteCajaAcciones } from "@/components/caja/ajuste-caja-acciones";
import { AjustarSaldoButton } from "@/components/caja/ajustar-saldo-button";
import { DeudaForm } from "@/components/caja/deuda-form";
import { CobroForm } from "@/components/cobros/cobro-form";
import { PagoDeudaForm } from "@/components/deudas/pago-deuda-form";
import { GastoForm } from "@/components/gasto-form";
import { InformarDepositoCoordinador } from "@/components/mi/informar-deposito-coordinador";
import { PagoForm } from "@/components/mi/pago-form";
import { DepositarForm } from "@/components/plata/depositar-form";
import { ActualizarCostoLoteForm } from "@/components/stock/actualizar-costo-lote-form";
import { PagoLoteForm } from "@/components/stock/pago-lote-form";
import { ConfirmarPagoRapido } from "@/components/tareas/confirmar-pago-rapido";
import { DepositarRapido } from "@/components/tareas/depositar-rapido";
import { MENSAJE_NO_SABEMOS, MENSAJE_SUBIDA_FALLIDA_CON_CORTE } from "@/lib/dominio/corte";
import { costosLoteStateVacio } from "@/lib/dominio/lotes";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const botones = () => [...document.querySelectorAll<HTMLButtonElement>("button")];
const boton = (texto: string) => botones().find((b) => b.textContent?.includes(texto));
const clic = (texto: string) => act(async () => boton(texto)!.click());
const texto = () => document.body.textContent ?? "";
const entrada = (selector: string) => document.querySelector<HTMLInputElement>(selector)!;

async function escribir(elemento: HTMLInputElement | HTMLTextAreaElement, valor: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(elemento), "value")!.set!.call(elemento, valor);
    elemento.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function adjuntar(nombre = "a.jpg", selector = "input[type=file]:not([capture])") {
  const input = entrada(selector);
  Object.defineProperty(input, "files", {
    value: [new File(["x"], nombre, { type: "image/jpeg" })],
    configurable: true,
  });
  await act(async () => void input.dispatchEvent(new Event("change", { bubbles: true })));
}

const delFormulario = () => document.querySelector<HTMLButtonElement>("form button[type=submit]")!;

type Pantalla = {
  nombre: string;
  operacion: string;
  /** `bajo`: el saldo leído ya refleja el primer intento. */
  ui: (bajo: boolean) => ReactElement;
  completar: () => Promise<void>;
  guardar: () => HTMLButtonElement;
  /** El campo que se edita y se invalida. */
  campo: () => HTMLInputElement;
  otroValor: string;
  invalido: string;
  subidas?: number;
  hoja?: { abrir: string; cerrar: string };
};

const enLaHoja = (verbo: string) => () =>
  [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
    (b) => b.textContent?.includes(verbo) || b.textContent?.includes("Reintentar"),
  )!;

const PANTALLAS: Pantalla[] = [
  {
    nombre: "cobro",
    operacion: "registrar_cobro",
    ui: (bajo) => <CobroForm comprobanteId="c1" deudaCentavos={bajo ? 0 : 500000} volverA="/x" />,
    completar: () => clic("Efectivo"),
    guardar: delFormulario,
    campo: () => entrada("#cobro-monto"),
    otroValor: "1000",
    invalido: "0",
  },
  {
    nombre: "deuda nueva",
    operacion: "crear_deuda",
    ui: () => <DeudaForm />,
    completar: async () => {
      await escribir(entrada("#descripcion"), "Algo inventado");
      await escribir(entrada("#monto"), "1500");
    },
    guardar: delFormulario,
    campo: () => entrada("#monto"),
    otroValor: "1000",
    invalido: "0",
  },
  {
    nombre: "pago de deuda",
    operacion: "registrar_pago_deuda",
    ui: (bajo) => <PagoDeudaForm deudaId="d1" moneda="ARS" restanteCentavos={bajo ? 0 : 500000} dolarCentavos={null} />,
    completar: () => clic("Efectivo"),
    guardar: delFormulario,
    campo: () => entrada("#pago-monto"),
    otroValor: "1000",
    invalido: "0",
  },
  {
    nombre: "gasto con foto",
    operacion: "crear_gasto",
    ui: () => <GastoForm />,
    completar: async () => {
      await escribir(entrada("#monto"), "1500");
      await clic("Elegir categoría");
      await clic("Efectivo");
      await adjuntar();
    },
    guardar: delFormulario,
    campo: () => entrada("#monto"),
    otroValor: "1000",
    invalido: "0",
    subidas: 1,
  },
  {
    nombre: "pasar a la cuenta",
    operacion: "registrar_deposito_cuenta",
    ui: (bajo) => (
      <DepositarForm personas={[{ id: "p1", nombre: "Ana" }]} montosPorPersona={{ p1: bajo ? 0 : 500000 }} tenedorInicial="p1" />
    ),
    completar: () => clic("Mercado Pago"),
    guardar: delFormulario,
    campo: () => entrada("#deposito-monto"),
    otroValor: "1000",
    invalido: "0",
  },
  {
    nombre: "pago de revendedora",
    operacion: "informar_pago_revendedor",
    ui: (bajo) => (
      <PagoForm vendedorId="v1" encargado={null} debeCentavos={bajo ? 0 : 500000} pendienteCentavos={0} sugeridoCentavos={500000} />
    ),
    completar: async () => {
      await clic("Mercado Pago");
      await adjuntar();
    },
    guardar: delFormulario,
    campo: () => entrada("#monto"),
    otroValor: "1000",
    invalido: "0",
    subidas: 1,
  },
  {
    nombre: "pago de pedido",
    operacion: "registrar_pago_lote",
    ui: (bajo) => (
      <PagoLoteForm loteId="l1" pendienteCentavos={bajo ? 0 : 500000} conceptos={[]} pagadoSinConceptoCentavos={0} />
    ),
    completar: () => clic("Efectivo"),
    guardar: delFormulario,
    campo: () => entrada("form input[inputmode]"),
    otroValor: "1000",
    invalido: "0",
  },
  {
    nombre: "actualizar costos",
    operacion: "actualizar_costo_lote_vigente",
    ui: () => (
      <ActualizarCostoLoteForm
        loteId="l1"
        titulo="Pedido inventado"
        items={[]}
        recetasEtiqueta={[]}
        etiquetas={[]}
        valorInicial={{ ...costosLoteStateVacio(), otros: "1.234,00" }}
        enDeposito={3}
      />
    ),
    completar: async () => {},
    guardar: delFormulario,
    campo: () => [...document.querySelectorAll("input")].find((i) => /^(1\.234,00|1000|1\.000,00|1\*)$/.test(i.value))!,
    otroValor: "1000",
    invalido: "1*",
  },
  {
    nombre: "ajustar saldo (hoja)",
    operacion: "crear_ajuste_caja",
    ui: () => <AjustarSaldoButton />,
    completar: async () => {
      await escribir(entrada("#ajuste-monto"), "1500");
      await escribir(document.querySelector("textarea")!, "Conteo inventado");
    },
    guardar: delFormulario,
    campo: () => entrada("#ajuste-monto"),
    otroValor: "1000",
    invalido: "0",
    hoja: { abrir: "Ajustar saldo", cerrar: "Cancelar" },
  },
  {
    nombre: "depositar rápido (hoja)",
    operacion: "registrar_deposito_cuenta",
    ui: (bajo) => <DepositarRapido tenedorId="p1" montoCentavos={bajo ? 0 : 500000} medioInicial="banco" />,
    completar: async () => {},
    guardar: enLaHoja("Guardar depósito"),
    campo: () => entrada("#deposito-rapido-p1"),
    otroValor: "1000",
    invalido: "0",
    hoja: { abrir: "Pasar a la cuenta", cerrar: "Cancelar" },
  },
  {
    nombre: "avisé que la pasé (hoja)",
    operacion: "informar_deposito_cuenta",
    ui: (bajo) => <InformarDepositoCoordinador montoCentavos={bajo ? 0 : 500000} vendedorId="v1" />,
    completar: async () => {
      await clic("Mercado Pago");
      await adjuntar();
    },
    guardar: enLaHoja("Avisar"),
    campo: () => entrada("#informar-deposito-monto"),
    otroValor: "1000",
    invalido: "0",
    subidas: 1,
    hoja: { abrir: "Avisé que la pasé", cerrar: "Cancelar" },
  },
];

let root: Root | null = null;
let el: HTMLDivElement | null = null;

async function montar(p: Pantalla) {
  el = document.createElement("div");
  document.body.appendChild(el);
  root = createRoot(el);
  await act(async () => root!.render(p.ui(false)));
  if (p.hoja) await clic(p.hoja.abrir);
  await p.completar();
}

const enviar = (p: Pantalla) => act(async () => p.guardar().click());

/** Primer intento: queda guardado en la base pero la respuesta no llega. */
async function cortado(p: Pantalla) {
  await montar(p);
  cortarProxima = true;
  await enviar(p);
  expect(envios).toHaveLength(1);
  expect(envios[0].p_operacion).toBe(p.operacion);
  expect(texto()).toContain("Tocá Reintentar: si ya estaba, no se carga dos veces.");
  expect(p.guardar().textContent).toContain("Reintentar");
}

beforeEach(() => {
  guardadas.clear();
  envios.length = 0;
  cortarProxima = false;
});
afterEach(() => {
  act(() => root?.unmount());
  el?.remove();
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

describe.each(PANTALLAS)("$nombre", (p) => {
  it("Reintentar manda la misma clave y los mismos argumentos, aunque el saldo ya haya bajado", async () => {
    await cortado(p);
    await act(async () => root!.render(p.ui(true)));
    await enviar(p);
    expect(envios).toHaveLength(2);
    expect(envios[1]).toEqual(envios[0]);
    expect(guardadas.size).toBe(1);
    expect(subir).toHaveBeenCalledTimes(p.subidas ?? 0);
    expect(texto()).not.toContain("Se cortó la conexión");
    expect(texto()).not.toContain("Guardar igual");
    if (p.hoja) expect(document.querySelector('[role="dialog"]')).toBeNull();
    else expect(push).toHaveBeenCalledTimes(1);
  });

  it("editar tras el corte: misma clave, «ya guardada» y «Cargar otro» renueva la clave", async () => {
    await cortado(p);
    await escribir(p.campo(), p.otroValor);
    expect(p.guardar().textContent).not.toContain("Reintentar");
    await enviar(p);
    expect(envios[1].p_clave).toBe(envios[0].p_clave);
    expect(envios[1].p_args).not.toEqual(envios[0].p_args);
    expect(texto()).toContain("El primer intento sí se había guardado");
    await clic("Cargar otro");
    expect(texto()).not.toContain("El primer intento sí se había guardado");
    // Lo escrito queda: es distinto de lo guardado.
    await enviar(p);
    expect(envios[2].p_clave).not.toBe(envios[0].p_clave);
  });

  it("el formato al salir del campo no cuenta como edición", async () => {
    await montar(p);
    // Sin salir del campo: queda "1000" y el formato llega después del corte.
    await escribir(p.campo(), "1000");
    cortarProxima = true;
    await enviar(p);
    await act(async () => {
      p.campo().focus();
      p.campo().blur();
    });
    expect(p.campo().value).toBe("1.000,00");
    expect(p.guardar().textContent).toContain("Reintentar");
    await enviar(p);
    expect(envios[1]).toEqual(envios[0]);
  });

  it("una validación que falla deja el corte pendiente", async () => {
    await cortado(p);
    await escribir(p.campo(), p.invalido);
    await enviar(p);
    expect(envios).toHaveLength(1);
    expect(document.querySelector('[role="alert"]')).not.toBeNull();
    expect(boton("Cargar otro")).toBeDefined();
    await escribir(p.campo(), p.otroValor);
    await enviar(p);
    expect(envios[1].p_clave).toBe(envios[0].p_clave);
  });

  it.runIf(p.hoja)("cerrar y reabrir la hoja conserva lo escrito y «Reintentar»", async () => {
    await cortado(p);
    const escrito = p.campo().value;
    await clic(p.hoja!.cerrar);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await clic(p.hoja!.abrir);
    expect(p.campo().value).toBe(escrito);
    expect(texto()).toContain("Tocá Reintentar");
    await enviar(p);
    expect(envios[1]).toEqual(envios[0]);
  });

  it.runIf(p.hoja)("sin corte, cerrar limpia como siempre", async () => {
    await montar(p);
    await escribir(p.campo(), p.otroValor);
    await clic(p.hoja!.cerrar);
    await clic(p.hoja!.abrir);
    expect(p.campo().value).not.toBe(p.otroValor);
    expect(envios).toHaveLength(0);
  });
});

describe("detalles", () => {
  const gasto = PANTALLAS.find((p) => p.operacion === "crear_gasto")!;

  it("el aviso push del gasto sale una sola vez", async () => {
    await cortado(gasto);
    expect(notificarPush).not.toHaveBeenCalled();
    await enviar(gasto);
    expect(notificarPush.mock.calls).toEqual([["gasto_nuevo", "g1"]]);
  });

  it("si la foto nueva no sube con un corte pendiente, se dice y el corte sigue", async () => {
    await cortado(gasto);
    subir.mockRejectedValueOnce(new Error("sin red"));
    await adjuntar("otra.jpg");
    await enviar(gasto);
    expect(texto()).toContain(MENSAJE_SUBIDA_FALLIDA_CON_CORTE);
    expect(boton("Cargar otro")).toBeDefined();
    expect(envios).toHaveLength(1);
  });
});

describe("escrituras sin clave: ninguna queda muda ni trabada", () => {
  const CORTE: Resp = { data: null, error: { message: "TypeError: Failed to fetch", code: "" } };
  async function montarSuelto(nodo: ReactElement) {
    el = document.createElement("div");
    document.body.appendChild(el);
    root = createRoot(el);
    await act(async () => root!.render(nodo));
  }

  it("confirmar un pago desde Tareas: un toque doble manda una vez, a los 20 s avisa y libera", async () => {
    vi.useFakeTimers();
    try {
      rpc.mockImplementationOnce(() => new Promise<Resp>(() => {}));
      await montarSuelto(
        <ConfirmarPagoRapido
          pagoId="p1"
          montoCentavos={100}
          medioPago="efectivo"
          fecha="2020-01-05"
          vendedorNombre="Persona"
          destino="A vos"
          avisoDestinatario={null}
          comprobanteUrl={null}
          tieneComprobante={false}
        />,
      );
      await clic("Confirmar");
      await act(async () => {
        boton("Lo recibí")!.click();
        boton("Lo recibí")!.click();
      });
      expect(rpc).toHaveBeenCalledTimes(1);
      await act(async () => void (await vi.advanceTimersByTimeAsync(20_000)));
      expect(texto()).toContain(MENSAJE_NO_SABEMOS);
      expect(boton("Lo recibí")!.disabled).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("eliminar un ajuste con la conexión cortada dice que no se sabe", async () => {
    rpc.mockResolvedValueOnce(CORTE);
    await montarSuelto(<AjusteCajaAcciones ajusteId="a1" medioPago="efectivo" montoCentavos={100} nota="n" fecha="2020-01-05" />);
    await clic("Eliminar");
    await act(async () => [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].at(-1)!.click());
    expect(texto()).toContain(MENSAJE_NO_SABEMOS);
  });

  it("editar un ajuste con la conexión cortada libera el botón y se puede repetir", async () => {
    rpc.mockResolvedValueOnce(CORTE);
    await montarSuelto(<AjusteCajaAcciones ajusteId="a1" medioPago="efectivo" montoCentavos={100} nota="n" fecha="2020-01-05" />);
    await clic("Editar");
    await clic("Guardar cambios");
    expect(texto()).toContain("no se duplica");
    expect(boton("Guardar cambios")!.disabled).toBe(false);
  });
});
