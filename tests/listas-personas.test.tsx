import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/link", async () => {
  const React = await import("react");
  return {
    default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) =>
      React.createElement("a", { href, ...rest }, children),
    useLinkStatus: () => ({ pending: false }),
  };
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {} }),
}));

import { ClientesList } from "@/components/clientes-list";
import { ListaFerias } from "@/components/ferias/lista-ferias";
import { MaterialLista } from "@/components/material/material-lista";
import { listarComprobantesConCliente } from "@/lib/data/clientes";
import { listarFeriasConTotales, type FeriaConTotales } from "@/lib/data/ferias-admin";
import type { Material } from "@/lib/data/material";
import { armarFilasClientes, totalesClientes } from "@/lib/dominio/clientes";
import { fechaDeTabla } from "@/lib/fechas";

const HOY = "2030-06-15";

/** Texto de cada celda de las filas de una sección (`tbody` o `tfoot`). */
function filas(html: string, seccion: "thead" | "tbody" | "tfoot"): string[][] {
  const cuerpo = html.match(new RegExp(`<${seccion}>(.*?)</${seccion}>`))?.[1] ?? "";
  return [...cuerpo.matchAll(/<tr[^>]*>(.*?)<\/tr>/g)].map(([, fila]) =>
    [...fila.matchAll(/<(t[hd])\b[^>]*?(?:\/>|>(.*?)<\/\1>)/g)].map((c) =>
      (c[2] ?? "").replace(/<!-- -->/g, "").replace(/<[^>]+>/g, "|").split("|").filter(Boolean).join("|"),
    ),
  );
}

const feria = (o: Partial<FeriaConTotales>): FeriaConTotales => ({
  id: "f1",
  nombre: "Feria inventada",
  fecha: "2030-05-02",
  lugar: null,
  nota: null,
  estado: "cerrada",
  admin_id: null,
  created_at: "",
  participantes: 2,
  llevaron: 30,
  vendieron: 21,
  volvieron: 7,
  ...o,
});

describe("tabla de ferias", () => {
  it("tiene las columnas del boceto y el link en el nombre", () => {
    const html = renderToStaticMarkup(<ListaFerias hoy={HOY} ferias={[feria({})]} />);
    expect(filas(html, "thead")[0]).toEqual([
      "Feria",
      "Fecha",
      "Lugar",
      "Revendedoras",
      "Llevaron",
      "Vendieron",
      "Volvieron",
      "Estado",
    ]);
    expect(filas(html, "tbody")[0].slice(1)).toEqual(["2 may", "—", "2", "30", "21", "7", "Cerrada"]);
    expect(html).toContain('href="/ferias/f1"');
  });

  it("abierta: Vendieron y Volvieron en —", () => {
    const html = renderToStaticMarkup(
      <ListaFerias hoy={HOY} ferias={[feria({ estado: "abierta", lugar: "Galpón", fecha: "2029-12-03" })]} />,
    );
    expect(filas(html, "tbody")[0].slice(1)).toEqual(["3 dic 2029", "Galpón", "2", "30", "—", "—", "Abierta"]);
  });
});

/** Cliente de Supabase simulado: cada tabla devuelve sus filas o un error. */
function supabaseSimulado(tablas: Record<string, unknown[] | "error">) {
  return {
    from(tabla: string) {
      const filasDeTabla = tablas[tabla] ?? [];
      const respuesta =
        filasDeTabla === "error" ? { data: null, error: { message: "x" } } : { data: filasDeTabla, error: null };
      const consulta = {
        select: () => consulta,
        order: () => consulta,
        not: () => consulta,
        range: (desde: number, hasta: number) =>
          Promise.resolve(
            respuesta.error ? respuesta : { data: respuesta.data!.slice(desde, hasta + 1), error: null },
          ),
        then: (ok: (r: unknown) => unknown) => Promise.resolve(respuesta).then(ok),
      };
      return consulta;
    },
  } as never;
}

describe("lecturas de las listas", () => {
  it("suma las participantes de cada feria", async () => {
    const participante = { entregadas: 10, vendidas: 6, devueltas: 3, estado: "cerrada" };
    const { data } = await listarFeriasConTotales(
      supabaseSimulado({
        feria_revendedoras: [{ id: "a" }, { id: "b" }],
        v_feria_participantes: [
          { ...participante, feria_id: "a" },
          { ...participante, feria_id: "a" },
        ],
      }),
    );
    expect(data[0]).toMatchObject({ participantes: 2, llevaron: 20, vendieron: 12, volvieron: 6 });
    expect(data[1]).toMatchObject({ participantes: 0, llevaron: 0, vendieron: 0, volvieron: 0 });
  });

  it("si falla una lectura de ferias, devuelve error y nada", async () => {
    const res = await listarFeriasConTotales(supabaseSimulado({ v_feria_participantes: "error" }));
    expect(res.data).toEqual([]);
    expect(res.error).toBeTruthy();
  });

  it("trae los comprobantes pasando el corte de 1000 filas", async () => {
    const comprobantes = Array.from({ length: 1003 }, () => ({ cliente_id: "c", monto_centavos: 1, fecha: HOY }));
    const { data, error } = await listarComprobantesConCliente(supabaseSimulado({ comprobantes }));
    expect(error).toBeNull();
    expect(data).toHaveLength(1003);
  });
});

const clientes = [
  { id: "c1", nombre: "Kiosco Inventado", telefono: "000-111" },
  { id: "c2", nombre: "Dietética Ficticia", telefono: null },
];
const compras = [
  { cliente_id: "c1", monto_centavos: 300000, fecha: "2030-03-04" },
  { cliente_id: "c1", monto_centavos: 200000, fecha: "2030-04-09" },
  { cliente_id: "c2", monto_centavos: 100000, fecha: "2029-02-01" },
];
const deudas = [
  { cliente_id: "c1", deuda_centavos: 70000 },
  { cliente_id: "c2", deuda_centavos: -5000 },
];

describe("tabla de clientes", () => {
  const dibujar = (...args: Parameters<typeof armarFilasClientes>) =>
    renderToStaticMarkup(<ClientesList hoy={HOY} clientes={armarFilasClientes(...args)} />);

  it("columnas, filas y Total (el saldo a favor no resta)", () => {
    const html = dibujar(clientes, compras, deudas);
    expect(filas(html, "thead")[0]).toEqual([
      "Cliente",
      "Teléfono",
      "Compras",
      "Última compra",
      "Total|Total comprado",
      "Debe",
    ]);
    const cuerpo = filas(html, "tbody");
    expect(cuerpo[0].slice(1, 4)).toEqual(["000-111", "2", "9 abr"]);
    expect(cuerpo[0][4]).toContain("5.000");
    expect(cuerpo[0][5]).toContain("700");
    expect(cuerpo[1].slice(1, 4)).toEqual(["—", "1", "1 feb 2029"]);
    expect(cuerpo[1][5]).toBe("Al día");
    const pie = filas(html, "tfoot")[0];
    expect(pie[2]).toBe("3");
    expect(pie[4]).toContain("6.000");
    expect(pie[5]).toContain("700");
  });

  it("si fallan las compras: Compras, Última y Total en —", () => {
    const html = dibujar(clientes, null, deudas);
    const fila = filas(html, "tbody")[0];
    expect(fila.slice(2, 5)).toEqual(["—", "—", "—"]);
    const pie = filas(html, "tfoot")[0];
    expect(pie[2]).toBe("—");
    expect(pie[4]).toBe("—");
    expect(pie[5]).toContain("700");
    expect(html).not.toContain("Sin compras");
  });

  it("si falla la deuda: Debe en —, nunca Al día", () => {
    const html = dibujar(clientes, compras, null);
    expect(filas(html, "tbody").map((f) => f[5])).toEqual(["—", "—"]);
    expect(filas(html, "tfoot")[0][5]).toBe("—");
    expect(html).not.toContain("Al día");
  });

  it("total desconocido si alguna fila no se sabe", () => {
    expect(totalesClientes(armarFilasClientes(clientes, null, null))).toEqual({
      compras: null,
      totalCentavos: null,
      deudaCentavos: null,
    });
  });

  it("vacío", () => {
    expect(renderToStaticMarkup(<ClientesList clientes={[]} />)).toContain("Todavía no cargaste ningún cliente.");
  });

  it("el año solo si no es el actual", () => {
    expect(fechaDeTabla("2030-01-05", HOY)).toBe("5 ene");
    expect(fechaDeTabla("2028-01-05", HOY)).toBe("5 ene 2028");
    expect(fechaDeTabla("2030-01-05", "2030")).toBe("5 ene");
    expect(fechaDeTabla("2028-01-05", "2030")).toBe("5 ene 2028");
  });
});

describe("tabla de material", () => {
  const material = (id: string, publicado: boolean): Material =>
    ({ id, titulo: `Pieza ${id}`, publicado, orden: 9, created_at: "", cuerpo: "" }) as Material;
  const html = renderToStaticMarkup(
    <MaterialLista materiales={[material("a", true), material("b", false), material("c", true)]} />,
  );

  it("orden por posición, título con link y estado", () => {
    expect(filas(html, "thead")[0]).toEqual(["Orden", "Título", "Estado", "Mover"]);
    expect(filas(html, "tbody").map((f) => f.slice(0, 3))).toEqual([
      ["1", "Pieza a", "Publicado"],
      ["2", "Pieza b", "Borrador"],
      ["3", "Pieza c", "Publicado"],
    ]);
    expect(html).toContain('href="/material/b"');
  });

  it("subir y bajar deshabilitados en los extremos", () => {
    const botones = [...html.matchAll(/<button[^>]*>/g)].map(([b]) => / disabled=""/.test(b));
    expect(botones).toEqual([true, false, false, false, false, true]);
  });
});
