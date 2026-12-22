import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { HeroeRevendedora } from "@/components/revendedores/ficha/heroe";
import { PreciosViejos } from "@/components/revendedores/ficha/en-poder";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));
vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

/** Supabase de mentira donde todo falla, salvo (si hay `persona`) leerla por id. */
const base: { persona: Record<string, unknown> | null; consultas: number } = { persona: null, consultas: 0 };
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const error = { message: "sin red" };
    const cadena = (tabla: string): unknown => {
      const paso: Record<string, unknown> = new Proxy(
        {},
        {
          get: (_t, metodo: string) => {
            if (metodo === "then") {
              return (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error }).then(ok);
            }
            if (tabla === "vendedores" && (metodo === "maybeSingle" || metodo === "single")) {
              return async () => (base.persona ? { data: base.persona, error: null } : { data: null, error });
            }
            return () => paso;
          },
        },
      );
      return paso;
    };
    return {
      from: (tabla: string) => {
        base.consultas += 1;
        return cadena(tabla);
      },
      rpc: () => cadena("rpc"),
    };
  },
}));

import FichaPage from "@/app/(app)/revendedores/[id]/page";

const plata = { debeCentavos: 5000, pendienteCentavos: 0, rendidoCentavos: 0 };

describe("ficha con lecturas que fallaron", () => {
  it("admin con el espacio apagado: '—' y 'Espacio apagado', sin 'Al día'", () => {
    const html = renderToStaticMarkup(<HeroeRevendedora {...plata} debeCentavos={null} espacioApagado />);
    expect(html).toContain("Espacio apagado");
    expect(html).toContain("—");
    expect(html).not.toContain("Al día");
  });
  it("sin deuda leída no muestra $ 0 ni 'Al día'", () => {
    const html = renderToStaticMarkup(<HeroeRevendedora {...plata} debeCentavos={null} rendidoCentavos={null} />);
    expect(html).toContain("Ya pagó —");
    expect(html).not.toContain("$");
    expect(html).not.toContain("Al día");
  });
  it("sin los pagos por confirmar no dice 'Al día'", () => {
    const html = renderToStaticMarkup(<HeroeRevendedora {...plata} debeCentavos={0} pendienteCentavos={null} />);
    expect(html).toContain("por confirmar: no se pudo leer");
    expect(html).not.toContain("Al día");
  });
  it("si no se sabe el encargado no nombra a Ananja ni a nadie", () => {
    const html = renderToStaticMarkup(<HeroeRevendedora {...plata} pendienteCentavos={1000} encargadoIlegible />);
    expect(html).not.toContain("Ananja");
    expect(html).toContain("confirme el encargado");
  });
  it("'Vendió este mes' sin ventas leídas es '—'", () => {
    expect(renderToStaticMarkup(<HeroeRevendedora {...plata} vendidasEnElMes={null} />)).toContain("Vendió este mes: —");
  });
  it("el plegado de precios muestra el aviso en vez de vaciarse", () => {
    const html = renderToStaticMarkup(<PreciosViejos vendedorId="v" productos={[]} aviso="No se pudieron cargar los precios." />);
    expect(html).toContain('role="alert"');
    expect(html).toContain("No se pudieron cargar los precios.");
  });
});

const ID = "00000000-0000-4000-8000-000000000001";
const pagina = async (id: string) =>
  renderToStaticMarkup(
    await FichaPage({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) }),
  );

describe("página de la ficha", () => {
  it("un id que no es uuid: 'No encontramos…' sin consultar", async () => {
    base.consultas = 0;
    const html = await pagina("cualquiera");
    expect(html).toContain("No encontramos esta revendedora.");
    expect(base.consultas).toBe(0);
  });
  it("si falla leer la persona: 'No se pudo cargar la ficha.'", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    base.persona = null;
    const html = await pagina(ID);
    expect(html).toContain("No se pudo cargar la ficha.");
    expect(html).not.toContain("No encontramos");
  });
  it("si falla todo lo demás: avisos y '—', nunca $ 0, 'Al día' ni listas vacías", async () => {
    base.persona = { id: ID, nombre: "Prueba", rol: "revendedor", revende: false, activo: true, encargado_id: null };
    const html = await pagina(ID);
    for (const t of [
      "No se pudo cargar el encargado.",
      "Encargado: —",
      "No se pudo cargar lo que tiene.",
      "No se pudieron cargar todos los movimientos.",
      "No se pudo cargar la plata.",
      "Precio para entregas viejas",
    ]) {
      expect(html).toContain(t);
    }
    expect(html).not.toContain("Al día");
    expect(html).not.toContain("Todavía no hay movimientos");
    expect(html).not.toContain("No tiene botellas ahora");
    expect(html).not.toMatch(/\$\s?0\b/);
  });
  it("admin con el espacio apagado: sin botones de carga", async () => {
    base.persona = { id: ID, nombre: "Prueba", rol: "admin", revende: false, activo: true, encargado_id: null };
    const html = await pagina(ID);
    expect(html).not.toContain("Entregar botellas");
    expect(html).toContain("Espacio apagado");
  });
});

describe("página de la ficha de una coordinadora con todo caído", () => {
  it("avisos y '—', nunca $ 0, 'Al día' ni 'no hay'", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    base.persona = { id: ID, nombre: "Prueba", rol: "coordinador", revende: false, activo: true, encargado_id: null };
    const html = await pagina(ID);
    for (const t of [
      "No se pudo cargar la plata en mano.",
      "No se pudo cargar la lista de revendedoras.",
      "No se pudieron cargar los nombres de los productos.",
      "No se pudieron cargar las ventas.",
      "No se pudieron cargar las entregas.",
      "No se pudo calcular.",
    ]) {
      expect(html).toContain(t);
    }
    expect(html).not.toContain("Al día");
    expect(html).not.toContain("ninguna revendedora");
    expect(html).not.toContain("Todavía no");
    expect(html).not.toMatch(/\$\s?0\b/);
  });
});
