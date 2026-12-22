// Las pantallas de Plata con lecturas que fallan: aviso y "—", nunca $ 0 ni
// "no hay". Se arman las páginas reales con una base de mentira. Datos
// inventados.
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const base = vi.hoisted(() => ({ tablas: {} as Record<string, Record<string, unknown>[]>, fallan: new Set<string>() }));

vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} {...rest} {...{ prefetch: undefined }}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {}, back: () => {}, replace: () => {} }),
  usePathname: () => "/plata",
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: () => {
    throw new Error("REDIRECT");
  },
}));
vi.mock("@/components/app/form-page", () => ({
  FormPage: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from(tabla: string) {
      let uno = false;
      const consulta: unknown = new Proxy(
        {},
        {
          get: (_, clave) => {
            if (clave === "then") {
              const filas = base.tablas[tabla] ?? [];
              const respuesta = base.fallan.has(tabla)
                ? { data: null, error: { message: "falla" } }
                : { data: uno ? (filas[0] ?? null) : filas, error: null };
              return (ok: (v: unknown) => unknown) => Promise.resolve(respuesta).then(ok);
            }
            return () => {
              if (clave === "maybeSingle" || clave === "single") uno = true;
              return consulta;
            };
          },
        },
      );
      return consulta;
    },
    rpc: async () => ({ data: [], error: null }),
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null }), createSignedUrls: async () => ({ data: [] }) }) },
  }),
}));

import CuentaMedioPage from "@/app/(app)/plata/cuenta/[medio]/page";
import DeudasPage from "@/app/(app)/plata/deudas/page";
import EnManosPage from "@/app/(app)/plata/en-manos/[id]/page";
import PlataPage from "@/app/(app)/plata/page";

const PERSONA = {
  tenedor_id: "p1",
  nombre: "Persona Inventada",
  rol: "coordinador",
  total_centavos: 123400,
  rendiciones_centavos: 123400,
  ventas_cobros_centavos: 0,
  transferencias_centavos: 0,
  ajustes_centavos: 0,
  depositos_centavos: 0,
  gastos_centavos: 0,
  pagos_deuda_centavos: 0,
};

const texto = (html: string) =>
  html
    .replace(/<!--.*?-->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");

async function plata(...fallan: string[]) {
  base.fallan = new Set(fallan);
  return texto(renderToStaticMarkup(await PlataPage()));
}
async function cuenta(...fallan: string[]) {
  base.fallan = new Set(fallan);
  return texto(renderToStaticMarkup(await CuentaMedioPage({ params: Promise.resolve({ medio: "banco" }) } as never)));
}
async function enMano(...fallan: string[]) {
  base.fallan = new Set(fallan);
  return texto(renderToStaticMarkup(await EnManosPage({ params: Promise.resolve({ id: "p1" }) } as never)));
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  base.tablas = { v_plata_en_manos: [PERSONA] };
  base.fallan = new Set();
});

describe("/plata con lecturas que fallan", () => {
  it("con todo leído y vacío dice que no hay", async () => {
    base.tablas = {};
    const t = await plata();
    expect(t).toContain("Nadie tiene plata en mano.");
    expect(t).toContain("Nadie le debe plata");
    expect(t).toContain("No hay nada pendiente de pago.");
    expect(t).toContain("Todavía no hay movimientos.");
  });

  it("la cuenta: aviso y —", async () => {
    const t = await plata("v_cuenta_ananja");
    expect(t).toContain("No se pudo cargar lo que hay en la cuenta.");
    expect(t).toContain("En la cuenta de Ananja —");
    expect(t).toContain("Mercado Pago —");
  });

  it("en manos: aviso, Total — y sin 'nadie'", async () => {
    const t = await plata("v_plata_en_manos");
    expect(t).toContain("No se pudo cargar la plata en manos de cada persona.");
    expect(t).not.toContain("Nadie tiene plata en mano.");
    expect(t).toContain("Total —");
    expect(t).not.toContain("en efectivo que no figura");
  });

  it.each([
    ["v_deuda_vendedor", "No se pudo cargar la deuda de las revendedoras."],
    ["v_deuda_cliente", "No se pudo cargar la deuda de los clientes."],
  ])("te deben (%s): aviso, Total — y sin 'nadie'", async (tabla, aviso) => {
    base.tablas = {};
    const t = await plata(tabla);
    expect(t).toContain(aviso);
    expect(t).not.toContain("Nadie le debe plata");
    expect(t).toContain("Total —");
  });

  it.each(["v_saldo_lote", "v_saldo_deuda"])("Ananja debe (%s): Total — y sin 'no hay'", async (tabla) => {
    base.tablas = {};
    const t = await plata(tabla);
    expect(t).not.toContain("No hay nada pendiente de pago.");
    expect(t).toContain("Total —");
  });

  it("los movimientos: avisa que están incompletos y no dice que no hay", async () => {
    base.tablas = {};
    const t = await plata("gastos");
    expect(t).toContain("No se pudieron cargar todos los movimientos.");
  });

  it("destino del efectivo ilegible: aviso y sin el botón", async () => {
    expect(await plata()).toContain("Cuenta destino del efectivo");
    const t = await plata("cajas");
    expect(t).toContain("No se pudo leer la cuenta destino del efectivo.");
    expect(t).not.toContain("Cuenta destino del efectivo");
    expect(t).toContain("Ajustar saldo");
  });
});

describe("las otras pantallas de Plata con lecturas que fallan", () => {
  it("cuenta: saldo — y aviso", async () => {
    const t = await cuenta("v_saldos_caja");
    expect(t).toContain("No se pudo cargar el saldo.");
    expect(t).not.toContain("$ 0,00 Saldo inicial");
  });

  it("cuenta: saldo inicial — y aviso", async () => {
    const t = await cuenta("cajas");
    expect(t).toContain("No se pudo cargar el saldo inicial.");
    expect(t).toContain("Saldo inicial —");
  });

  it("cuenta: sin movimientos leídos no dice que no hay", async () => {
    const t = await cuenta("gastos");
    expect(t).toContain("No se pudieron cargar todos los movimientos.");
    expect(t).not.toContain("Todavía no hay movimientos");
  });

  it("en mano: si falla la persona avisa en vez de dar 404", async () => {
    const t = await enMano("v_plata_en_manos");
    expect(t).toContain("No se pudo cargar la plata en mano de esta persona.");
  });

  it("en mano: si falla 'De qué pedido es' avisa y el resto sigue", async () => {
    const t = await enMano("entrega_items", "rendiciones");
    expect(t).toContain("No se pudo calcular de qué pedido es.");
    expect(t).toContain("Persona Inventada tiene que pasar a Ananja");
    expect(t).toContain("Tiene que pasar a Ananja $ 1.234,00");
  });

  it("deudas: aviso, sin tablas ni 'no hay'", async () => {
    base.tablas = {};
    base.fallan = new Set(["v_saldo_deuda"]);
    const t = texto(renderToStaticMarkup(await DeudasPage()));
    expect(t).toContain("No se pudo cargar la lista de deudas.");
    expect(t).not.toContain("No hay deudas pendientes.");
    expect(t).not.toContain("Saldadas");
  });
});
