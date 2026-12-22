// @vitest-environment jsdom
import type { SupabaseClient } from "@supabase/supabase-js";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ListaRevendedores } from "@/components/personas/lista-revendedores";
import { sumarPendientesPorVendedor } from "@/lib/data/pagos-revendedor";
import {
  armarFilasRevendedoras,
  idsConBotellas,
  totalesDeLista,
  type FuentesLista,
  type PersonaDeFila,
} from "@/lib/dominio/personas";
import type { Database } from "@/lib/types";

vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const persona = (id: string, nombre: string, rol = "revendedor", activo = true): PersonaDeFila => ({
  id,
  nombre,
  rol,
  activo,
});
const stock = (vendedor_id: string, en_poder: number) => ({ vendedor_id, producto_id: "p", en_poder });

const FUENTES: FuentesLista = {
  porRol: [
    persona("r1", "Álma"),
    persona("r2", "Berta"),
    persona("ad", "Carla", "admin"),
    persona("co", "Dora", "coordinador"),
    persona("r3", "Elsa", "revendedor", false),
  ],
  porBotellas: [persona("ap", "Fina", "admin")],
  stock: [stock("r1", 2), stock("r2", 0), stock("co", 1), stock("ap", 4), stock("r3", 3)],
  resumenes: [
    { vendedor_id: "r1", debe_centavos: -500 },
    { vendedor_id: "r2", debe_centavos: 90000 },
    { vendedor_id: "ad", debe_centavos: 0 },
    { vendedor_id: "r3", debe_centavos: 100000 },
  ],
  porConfirmar: new Map([["r2", 1000]]),
  encargados: [{ encargado_id: "co" }, { encargado_id: "co" }, { encargado_id: null }],
  entregas: [
    { vendedor_id: "r1", tipo: "entrega", fecha: "2026-03-05", automatica: false },
    { vendedor_id: "r1", tipo: "entrega", fecha: "2026-04-05", automatica: true },
    { vendedor_id: "r1", tipo: "devolucion", fecha: "2026-05-05", automatica: false },
  ],
};

const de = (id: string, f: FuentesLista = FUENTES) => armarFilasRevendedoras(f).find((x) => x.id === id)!;

describe("armarFilasRevendedoras", () => {
  it("una fila por persona, mayor deuda primero y las dadas de baja al final", () => {
    expect(armarFilasRevendedoras(FUENTES).map((f) => f.id)).toEqual(["r2", "r1", "ad", "co", "ap", "r3"]);
  });

  it("quien tiene botellas sin ser fila por su rol se busca por id", () => {
    expect(idsConBotellas(FUENTES.stock, new Set(["r1", "r2", "co"]))).toEqual(["ap", "r3"]);
  });

  it("el Total sale del stock y un saldo a favor no resta deuda", () => {
    const t = totalesDeLista(armarFilasRevendedoras(FUENTES), true, true);
    expect(t.total).toBe(10);
    expect(t.debeCentavos).toBe(190000);
  });

  it("coordinadora y admin sin resumen no tienen deuda; admin con espacio y sin botellas figura", () => {
    expect(de("co")).toMatchObject({ debeCentavos: null, aCargo: 2, total: 1 });
    expect(de("ap").debeCentavos).toBeNull();
    expect(de("ad")).toMatchObject({ total: 0, debeCentavos: 0 });
  });

  it("última entrega: solo entregas manuales", () => {
    expect(de("r1").ultimaEntrega).toBe("2026-03-05");
    expect(de("r2").ultimaEntrega).toBeNull();
  });

  it("lo que no se leyó es null, no cero", () => {
    const f: FuentesLista = { ...FUENTES, stock: null, resumenes: null, porConfirmar: null, encargados: null, entregas: null };
    expect(de("r1", f)).toMatchObject({
      botellas: null,
      total: null,
      debeCentavos: null,
      porConfirmarCentavos: null,
      ultimaEntrega: null,
    });
    expect(de("co", f).aCargo).toBeNull();
  });
});

const props = {
  filas: armarFilasRevendedoras(FUENTES),
  tamanos: [{ id: "p", etiqueta: "500 ml" }],
  anioActual: "2026",
  incompleta: false,
  stockLeido: true,
  resumenLeido: true,
};

describe("ListaRevendedores", () => {
  it("columnas, links, sublíneas y sin columna de valor", () => {
    const html = renderToStaticMarkup(<ListaRevendedores {...props} />);
    for (const t of ["500 ml", "Total", "Debe", "Última entrega"]) expect(html).toContain(`>${t}</th>`);
    expect(html).not.toContain(">Valor<");
    expect(html).toContain('href="/revendedores/co?rol=coordinador"');
    expect(html).toContain('href="/revendedores/r1"');
    expect(html).toContain("Coordinadora · 2 a cargo");
    expect(html).toContain("Dada de baja");
    expect(html).toContain("por confirmar");
    expect(html).toContain("Al día");
  });

  it("sin encargados leídos no dice 'a cargo'", () => {
    const html = renderToStaticMarkup(
      <ListaRevendedores {...props} filas={armarFilasRevendedoras({ ...FUENTES, encargados: null })} />,
    );
    expect(html).toContain("Coordinadora");
    expect(html).not.toContain("a cargo");
  });

  it("lista incompleta: sin fila Total y sin decir que no hay nadie", () => {
    const html = renderToStaticMarkup(<ListaRevendedores {...props} filas={[]} incompleta />);
    expect(html).not.toContain("Todavía no hay");
    expect(renderToStaticMarkup(<ListaRevendedores {...props} incompleta />)).not.toContain("<tfoot");
  });

  it("sin stock ni resumen el pie muestra '—' y no hay $ 0", () => {
    const filas = armarFilasRevendedoras({ ...FUENTES, stock: null, resumenes: null });
    const html = renderToStaticMarkup(
      <ListaRevendedores {...props} filas={filas} stockLeido={false} resumenLeido={false} />,
    );
    const pie = html.slice(html.indexOf("<tfoot"));
    expect(pie).toContain("—");
    expect(pie).not.toContain("$");
    expect(html).not.toContain("Al día");
  });

  it("sin nadie dice 'Todavía no hay ninguna revendedora.'", () => {
    expect(renderToStaticMarkup(<ListaRevendedores {...props} filas={[]} />)).toContain(
      "Todavía no hay ninguna revendedora.",
    );
  });

  describe("búsqueda", () => {
    let caja: HTMLDivElement;
    let root: Root;
    beforeEach(() => {
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      caja = document.createElement("div");
      document.body.append(caja);
      root = createRoot(caja);
      act(() => root.render(<ListaRevendedores {...props} />));
    });
    afterEach(() => {
      act(() => root.unmount());
      caja.remove();
    });

    const escribir = (texto: string) => {
      const input = caja.querySelector("input")!;
      const poner = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      act(() => {
        poner.call(input, texto);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };

    it("ignora acentos y esconde el Total", () => {
      escribir("alma");
      expect([...caja.querySelectorAll("tbody tr")].map((t) => t.getAttribute("data-persona"))).toEqual(["r1"]);
      expect(caja.querySelector("tfoot")).toBeNull();
      escribir("zzz");
      expect(caja.textContent).toContain("No hay nadie con ese nombre.");
    });
  });
});

describe("sumarPendientesPorVendedor", () => {
  it("si falla devuelve data null y el texto del error, no un Map vacío", async () => {
    const supabase = {
      from: () => ({ select: () => ({ eq: async () => ({ data: null, error: { message: "boom" } }) }) }),
    } as unknown as SupabaseClient<Database>;
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await sumarPendientesPorVendedor(supabase)).toEqual({
      data: null,
      error: "No se pudieron cargar los pagos por confirmar.",
    });
  });
});
