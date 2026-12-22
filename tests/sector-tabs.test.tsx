// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SectorTabs } from "@/components/sector-tabs";

const estado = { pathname: "/", tareas: 0 };

vi.mock("next/navigation", () => ({ usePathname: () => estado.pathname }));
vi.mock("@/components/tareas-badge", () => ({ useTareasPendientes: () => estado.tareas }));

function montar(pathname: string, tareas = 0): HTMLElement {
  estado.pathname = pathname;
  estado.tareas = tareas;
  const div = document.createElement("div");
  div.innerHTML = renderToStaticMarkup(<SectorTabs />);
  return div;
}

function activa(html: HTMLElement) {
  const links = html.querySelectorAll("a[aria-current]");
  expect(links).toHaveLength(1);
  return [links[0].textContent, links[0].getAttribute("aria-current")];
}

describe("SectorTabs", () => {
  beforeEach(() => {
    estado.tareas = 0;
  });

  it("muestra las secciones del sector como links, sin role=tab", () => {
    const html = montar("/revendedores");
    expect(html.querySelector("nav")?.getAttribute("aria-label")).toBe("Pestañas de Personas");
    expect([...html.querySelectorAll("a")].map((a) => a.textContent)).toEqual([
      "Revendedoras",
      "Ferias",
      "Clientes",
      "Material",
    ]);
    expect(html.querySelector("[role=tab]")).toBeNull();
  });

  it("aria-current=page en la URL exacta y true en una subpantalla", () => {
    expect(activa(montar("/revendedores"))).toEqual(["Revendedoras", "page"]);
    expect(activa(montar("/revendedores/abc"))).toEqual(["Revendedoras", "true"]);
    expect(activa(montar("/plata/deudas"))).toEqual(["Cuenta", "true"]);
    expect(activa(montar("/stock/movimientos"))).toEqual(["Movimientos", "page"]);
  });

  it("no se muestra en formularios ni fuera de las secciones", () => {
    for (const ruta of ["/stock/nuevo", "/gastos/abc", "/tareas/pagos/abc", "/cambiar-password"]) {
      expect(montar(ruta).querySelector("nav")).toBeNull();
    }
  });

  it("el número va en Para hacer, y con 0 no se muestra", () => {
    const con = montar("/", 4);
    expect(con.querySelector('a[href="/tareas"]')?.textContent).toBe("Para hacer(4)");
    expect(con.querySelector('[aria-label="4 para hacer"]')).not.toBeNull();
    expect(montar("/", 0).querySelector('a[href="/tareas"]')?.textContent).toBe("Para hacer");
  });
});
