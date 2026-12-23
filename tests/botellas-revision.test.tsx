// @vitest-environment jsdom
// Correcciones de la revisión de botellas: cierre de feria desde el servidor,
// degustación cortada, venta propia, foto de la venta, cortes de feria y
// «Cargar otro» con el stock nuevo. Datos inventados.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";

import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Resp = { data: unknown; error: { message: string; code?: string; details?: string } | null };
const pedidos: { nombre: string; p: Record<string, unknown> }[] = [];
let respuestas: Resp[] = [];
let subidas: (string | Error)[] = [];
let lecturas = 0;
const refresh = vi.fn();
const CORTE: Resp = { data: null, error: { message: "TypeError: Failed to fetch", code: "" } };
/** Un 502 de la puerta de enlace llega sin `code`. */
const PUERTA: Resp = { data: null, error: { message: "<html>502 Bad Gateway</html>" } };

async function rpc(nombre: string, p: Record<string, unknown>): Promise<Resp> {
  if (nombre === "lotes_disponibles_coordinador") {
    lecturas++;
    return { data: [{ lote_id: "l1", fecha: "2026-01-02", quedan: 9 }], error: null };
  }
  pedidos.push({ nombre, p: structuredClone(p) });
  return respuestas.shift() ?? { data: {}, error: null };
}

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, refresh }), usePathname: () => "/x" }));
vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock("@/components/page-header-context", () => ({ SetFormHeader: () => null }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc }) }));
vi.mock("@/lib/push-client", () => ({ notificarPush: async () => {} }));
vi.mock("@/lib/storage", () => ({
  getSignedUrl: async () => null,
  subirComprobante: async () => {
    const r = subidas.shift()!;
    if (r instanceof Error) throw r;
    return r;
  },
}));
vi.mock("@/lib/vendedor-actual", () => ({
  useVendedorActual: () => ({ vendedor: { id: "v1", nombre: "Persona" }, loading: false }),
}));
vi.mock("@/lib/revendedores", async (o) => ({
  ...(await o<typeof import("@/lib/revendedores")>()),
  buscarCargasParecidas: async () => [],
}));
vi.mock("@/components/comprobante-form/use-catalogos-comprobante", () => {
  const c = {
    productos: [{ id: "p1", nombre: "Botella 500 ml", presentacion_ml: 500 }],
    productosLoading: false,
    lotesConStock: [],
  };
  return { useCatalogosComprobante: () => c };
});
vi.mock("@/components/comprobante-form/seccion-cliente", () => ({ SeccionCliente: () => null }));

import { ComprobanteForm } from "@/components/comprobante-form";
import { VentaCoordinador } from "@/components/coordinador/venta-coordinador";
import { CierreFeriaAdminForm } from "@/components/ferias/cierre-feria-form";
import { DetalleFeria } from "@/components/ferias/detalle-feria";
import { FeriaForm } from "@/components/ferias/feria-form";
import { ParticipanteFeria } from "@/components/ferias/participante-feria";
import { CoordinadorHome } from "@/components/mi/coordinador-home";
import { VentaForm } from "@/components/mi/venta-form";
import { EntregaForm } from "@/components/revendedores/entrega-form";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let el: HTMLElement | null = null;
async function montar(e: ReactElement, enTabla = false) {
  el = document.createElement(enTabla ? "table" : "div");
  document.body.appendChild(el);
  root = createRoot(enTabla ? el.appendChild(document.createElement("tbody")) : el);
  await act(async () => root!.render(e));
}
beforeEach(() => {
  pedidos.length = 0;
  respuestas = [];
  subidas = [];
  lecturas = 0;
  refresh.mockClear();
  URL.createObjectURL = () => "blob:x";
  URL.revokeObjectURL = () => {};
});
afterEach(() => {
  act(() => root?.unmount());
  el?.remove();
  root = null;
  document.body.innerHTML = "";
});

const texto = () => document.body.textContent ?? "";
const botones = () => Array.from(document.querySelectorAll<HTMLButtonElement>("button"));
const boton = (t: string) =>
  botones().find((b) => b.textContent!.trim().startsWith(t) || b.getAttribute("aria-label")?.startsWith(t));
const clic = (t: string) => act(async () => boton(t)!.click());
const enviar = () =>
  act(async () => {
    document.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
function escribir(selector: string, valor: string, evento = "input") {
  const c = document.querySelector<HTMLInputElement>(selector)!;
  return act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(c), "value")!.set!.call(c, valor);
    c.dispatchEvent(new Event(evento, { bubbles: true }));
  });
}

describe("los archivos de servidor no llaman a funciones de módulos \"use client\"", () => {
  const RAIZ = process.cwd();
  const esCliente = (codigo: string) => /^\s*(\/\*[\s\S]*?\*\/\s*|\/\/.*\n\s*)*["']use client["']/.test(codigo);
  const archivos = (carpeta: string): string[] =>
    readdirSync(join(RAIZ, carpeta), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? archivos(`${carpeta}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${carpeta}/${e.name}`] : [],
    );
  function resolver(desde: string, modulo: string): string | null {
    const base = modulo.startsWith("@/")
      ? modulo.slice(2)
      : modulo.startsWith(".")
        ? join(dirname(desde), modulo)
        : null;
    if (base === null) return null;
    const candidatos = [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`, base];
    return candidatos.find((c) => statSync(join(RAIZ, c), { throwIfNoEntry: false })?.isFile()) ?? null;
  }

  /** "nombre" por cada import de un módulo cliente que se llama o se le lee una propiedad. */
  function usos(ruta: string, codigo: string): string[] {
    const fuente = ts.createSourceFile(ruta, codigo, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const deCliente = new Set<string>();
    for (const s of fuente.statements) {
      if (!ts.isImportDeclaration(s) || !s.importClause || s.importClause.isTypeOnly) continue;
      const destino = resolver(ruta, (s.moduleSpecifier as ts.StringLiteral).text);
      if (!destino || !esCliente(readFileSync(join(RAIZ, destino), "utf8"))) continue;
      const { name, namedBindings } = s.importClause;
      if (name) deCliente.add(name.text);
      if (namedBindings && ts.isNamedImports(namedBindings)) {
        for (const e of namedBindings.elements) if (!e.isTypeOnly) deCliente.add(e.name.text);
      } else if (namedBindings) deCliente.add(namedBindings.name.text);
    }
    const malos: string[] = [];
    const recorrer = (n: ts.Node) => {
      if (
        (ts.isCallExpression(n) || ts.isPropertyAccessExpression(n)) &&
        ts.isIdentifier(n.expression) &&
        deCliente.has(n.expression.text)
      ) {
        malos.push(n.expression.text);
      }
      ts.forEachChild(n, recorrer);
    };
    recorrer(fuente);
    return malos;
  }

  it("ninguno", () => {
    const malos = ["app", "components", "lib"].flatMap(archivos).flatMap((ruta) => {
      const codigo = readFileSync(join(RAIZ, ruta), "utf8");
      return esCliente(codigo) ? [] : usos(ruta, codigo)
            // Fuera de `app`, quien llama a un hook es código de cliente.
            .filter((n) => ruta.startsWith("app/") || !/^use[A-Z]/.test(n))
            .map((n) => `${ruta}: ${n}`);
    });
    expect(malos).toEqual([]);
  });

  it("la búsqueda ve la llamada", () => {
    const codigo = 'import { textosCierreFeriaAdmin } from "@/components/ferias/cierre-feria-form";\ntextosCierreFeriaAdmin("x");';
    expect(usos("app/x.tsx", codigo)).toEqual(["textosCierreFeriaAdmin"]);
  });

  it("el cierre del admin arma los textos con el nombre", async () => {
    await montar(
      <CierreFeriaAdminForm feriaId="f" vendedorId="v" productos={[]} volverHref="/x" nombre="Persona Inventada" />,
    );
    expect(texto()).toContain("¿Qué pasó con lo que se llevó Persona Inventada?");
  });
});

describe("entrega de feria con degustación cortada", () => {
  async function cortar() {
    await montar(
      <EntregaForm
        vendedorId="v1"
        vendedorNombre="Persona"
        productos={[{ id: "p1", nombre: "Botella 500 ml" }] as never}
        tipoInicial="entrega"
        feriaId="f1"
        volverHref="/ferias/f1"
        lotesConStock={[{ loteId: "l1", productoId: "p1", fecha: "2026-01-05", quedan: 9, costoAnanjaCentavos: 1000 }] as never}
      />,
    );
    await clic("Sumar una unidad de Botella 500 ml");
    await act(async () =>
      document.querySelector<HTMLButtonElement>('button[aria-label="Sumar una unidad de Botella 500 ml para degustación"]')!.click(),
    );
    await enviar();
    respuestas = [CORTE];
    await clic("Confirmar entrega");
  }

  it("dice que reintentar carga las dos cosas, y las carga", async () => {
    await cortar();
    expect(texto()).toContain("Al reintentar también se carga la degustación.");
    expect(texto()).not.toContain("desde la feria");
    await clic("Reintentar");
    expect(pedidos.map((x) => x.p.p_operacion)).toEqual([
      "registrar_entrega_revendedor",
      "registrar_entrega_revendedor",
      "feria_cargar_degustacion",
    ]);
  });

  it("si la entrega ya estaba guardada, manda a cargarla desde la feria", async () => {
    await cortar();
    respuestas = [{ data: null, error: { message: "OPERACION_YA_GUARDADA", code: "P0001" } }];
    await clic("Reintentar");
    expect(texto()).toContain("La degustación no se cargó: cargala desde la feria.");
    // Si quedara cargada acá, saldría dos veces.
    await clic("Cargar otro");
    pedidos.length = 0;
    await enviar();
    await clic("Confirmar entrega");
    expect(pedidos.map((x) => x.p.p_operacion)).toEqual(["registrar_entrega_revendedor"]);
  });
});

it("venta propia: tocar el tamaño ya elegido no cambia la cantidad", async () => {
  await montar(
    <VentaForm
      productos={
        [
          {
            producto: { id: "p1", nombre: "Botella 500 ml", presentacion_ml: 500 },
            enPoder: 9,
            tramos: [],
            precioManualCentavos: 100,
            ultimoPrecioVentaCentavos: 500000,
          },
        ] as never
      }
    />,
  );
  await clic("Sumar");
  await clic("Sumar");
  await clic("Botella 500 ml");
  expect(document.querySelector<HTMLInputElement>('input[aria-label="Cantidad"]')!.value).toBe("3");
});

it("venta a cliente: reintentar la foto tras un corte cuenta como edición y la manda", async () => {
  await montar(<ComprobanteForm mode="crear" />);
  subidas = [new Error("No se pudo subir la foto."), "2026/x.jpg"];
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, "files", { value: [new File(["x"], "f.jpg", { type: "image/jpeg" })] });
  await act(async () => void input.dispatchEvent(new Event("change", { bubbles: true })));
  await clic("Sumar Botella");
  await escribir("#monto", "1000");
  await clic("Efectivo");
  respuestas = [CORTE];
  await enviar();
  await clic("Reintentar foto");
  expect(botones().some((b) => b.textContent!.trim().startsWith("Reintentar"))).toBe(false);
  await enviar();
  const imagenes = pedidos.map((x) => (x.p.p_args as { p_imagen_path: string | null }).p_imagen_path);
  expect(imagenes).toEqual([null, "2026/x.jpg"]);
  expect(pedidos[1].p.p_clave).toBe(pedidos[0].p.p_clave);
});

describe("un 502 sin código es un corte en las ferias", () => {
  const participante = {
    feria_id: "f1", vendedor_id: "v1", vendedor_nombre: "Persona", estado: "cerrada", entregadas: 1,
    devueltas: 0, degustadas: 0, degustadas_carga: 0, degustadas_cierre: 0, vendidas: 1, faltan: 0,
    total_vendido_centavos: 100, costo_centavos: 0, efectivo_centavos: 100, mercado_pago_centavos: 0,
    banco_centavos: 0,
  };
  const enFeria = (estado: string) => (
    <ParticipanteFeria
      feriaId="f1"
      feriaAbierta
      participante={{ ...participante, estado } as never}
      productos={[] as never}
      productosActivos={[{ id: "a", nombre: "Botella 500 ml" }]}
    />
  );

  it("participante", async () => {
    await montar(enFeria("cerrada"), true);
    await clic("Reabrir");
    respuestas = [PUERTA];
    await clic("Sí, reabrir");
    expect(texto()).toContain("No sabemos si se hizo.");
  });

  it("detalle", async () => {
    await montar(
      <DetalleFeria
        feria={{ id: "f1", nombre: "Feria inventada", fecha: "2026-01-05", estado: "abierta", lugar: null, nota: null } as never}
        participantes={[]}
        productosPorPersona={{}}
        cuentas={null}
        revendedoras={[{ id: "v1", nombre: "Persona" }] as never}
        productosActivos={[]}
        avisoDegustacion={null}
      />,
    );
    await clic("+ Sumar participante");
    respuestas = [PUERTA];
    await clic("Persona");
    expect(texto()).toContain("No sabemos si se hizo.");
  });

  it("cierre", async () => {
    await montar(<CierreFeriaAdminForm feriaId="f" vendedorId="v" productos={[]} volverHref="/x" nombre="Persona" />);
    respuestas = [PUERTA];
    await enviar();
    expect(texto()).toContain("Se cortó la conexión y no sabemos si quedó guardado.");
  });

  it("editar la feria dice que no se sabe y que repetir no duplica", async () => {
    await montar(
      <FeriaForm
        feriaId="f1"
        productos={[]}
        inicial={{ nombre: "Feria inventada", fecha: "2026-01-05", lugar: "", nota: "", precios: {} } as never}
      />,
    );
    respuestas = [PUERTA];
    await enviar();
    expect(texto()).toContain("no sabemos si quedó guardado. Guardá de nuevo: es la misma feria, no se duplica.");
  });

  it("degustación sin stock: dice el tamaño y dónde falta", async () => {
    await montar(enFeria("pendiente"), true);
    await clic("Cargar degustación");
    await escribir("select", "a", "change");
    respuestas = [
      { data: null, error: { message: "STOCK_INSUFICIENTE", code: "P0001", details: JSON.stringify({ producto_id: "a" }) } },
    ];
    await act(async () => document.querySelector<HTMLButtonElement>("[data-guardar]")!.click());
    expect(texto()).toContain("No alcanzan las botellas de Botella 500 ml en el depósito para la degustación.");
  });

  it("degustación sola desde la entrega: mismo texto", async () => {
    await montar(
      <EntregaForm
        vendedorId="v1"
        vendedorNombre="Persona"
        productos={[{ id: "p1", nombre: "Botella 500 ml" }] as never}
        tipoInicial="entrega"
        feriaId="f1"
        lotesConStock={[]}
      />,
    );
    await clic("Sumar una unidad de Botella 500 ml para degustación");
    respuestas = [
      { data: null, error: { message: "STOCK_INSUFICIENTE", code: "P0001", details: JSON.stringify({ producto_id: "p1" }) } },
    ];
    await enviar();
    expect(texto()).toContain("No alcanzan las botellas de Botella 500 ml en el depósito para la degustación.");
  });
});

// Con mala señal, `router.refresh()` puede recargar la página entera y borrar lo
// que se empieza a cargar. Tampoco se releen los lotes: si la lectura fallaba,
// "Confirmar" quedaba habilitado sin campos a la vista. La base valida el stock.
describe("«Cargar otro» no refresca la página", () => {
  async function cortarYCargarOtro(confirmar: () => Promise<void>) {
    respuestas = [CORTE];
    await confirmar();
    refresh.mockClear();
    await clic("Cargar otro");
    expect(refresh).not.toHaveBeenCalled();
  }

  it("venta propia de la revendedora", async () => {
    await montar(
      <VentaForm
        productos={
          [
            {
              producto: { id: "p1", nombre: "Botella 500 ml", presentacion_ml: 500 },
              enPoder: 9,
              tramos: [],
              precioManualCentavos: 100,
              ultimoPrecioVentaCentavos: 500000,
            },
          ] as never
        }
      />,
    );
    await clic("Efectivo");
    await cortarYCargarOtro(enviar);
  });

  it("venta de la coordinadora", async () => {
    await montar(
      <VentaCoordinador
        coordinadorId="v1"
        coordinadorNombre="Persona"
        productos={[{ id: "p1", nombre: "Botella 500 ml" }]}
        modo="propia"
        etiqueta="Vendí yo"
      />,
    );
    await clic("Vendí yo");
    const antes = lecturas;
    await cortarYCargarOtro(() => clic("Confirmar"));
    expect(lecturas).toBe(antes);
  });

  it("entrega de la coordinadora", async () => {
    await montar(
      <CoordinadorHome
        vendedorId="v1"
        nombre="Persona"
        revendedoras={[{ id: "r1", nombre: "Otra", botellas: 0, deudaCentavos: 0 }] as never}
        productos={[{ id: "p1", nombre: "Botella 500 ml", presentacionMl: 500 }]}
        plataEnManoCentavos={0}
      />,
    );
    await clic("Entregar a Otra");
    await clic("Sumar una unidad de Botella 500 ml");
    respuestas = [CORTE];
    await clic("Confirmar entrega");
    const antes = lecturas;
    refresh.mockClear();
    await clic("Cargar otro");
    expect(refresh).not.toHaveBeenCalled();
    expect(lecturas).toBe(antes);
  });
});
