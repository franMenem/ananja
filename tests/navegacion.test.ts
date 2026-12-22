import { readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { SECTORES, ariaActual, destinoDeSector, resolverNavegacion, rutaSinPestanas } from "@/lib/navegacion";

/** [ruta, sector, sección] esperados. */
const CASOS: [string, string, string][] = [
  ["/", "hoy", "resumen"],
  ["/tareas", "hoy", "para-hacer"],
  ["/tareas/transferir", "hoy", "para-hacer"],
  ["/stock", "botellas", "deposito"],
  ["/stock/nuevo", "botellas", "deposito"],
  ["/stock/lotes", "botellas", "pedidos"],
  ["/stock/movimientos", "botellas", "movimientos"],
  ["/stock/lotes/abc", "botellas", "pedidos"],
  ["/stock/lotes/abc/pago", "botellas", "pedidos"],
  ["/stock/insumos", "botellas", "insumos"],
  ["/stock/insumos/factura", "botellas", "insumos"],
  ["/revendedores", "personas", "revendedores"],
  ["/revendedores/x/carga", "personas", "revendedores"],
  ["/ferias", "personas", "ferias"],
  ["/ferias/x/entregar/y", "personas", "ferias"],
  ["/clientes", "personas", "clientes"],
  ["/clientes/x", "personas", "clientes"],
  ["/clientes/x/editar", "personas", "clientes"],
  ["/material", "personas", "material"],
  ["/plata", "plata", "cuenta"],
  ["/plata/deudas", "plata", "cuenta"],
  ["/plata/deudas/nueva", "plata", "cuenta"],
  ["/plata/cuenta/mercado_pago", "plata", "cuenta"],
  ["/plata/en-manos/123", "plata", "cuenta"],
  ["/comprobantes", "plata", "ventas"],
  ["/comprobantes/nuevo", "plata", "ventas"],
  ["/gastos", "plata", "gastos"],
  ["/gastos/x", "plata", "gastos"],
  ["/ganancia", "plata", "ganancia"],
];

describe("resolverNavegacion", () => {
  it.each(CASOS)("%s resuelve a %s › %s", (ruta, sector, seccion) => {
    const ubicacion = resolverNavegacion(ruta);
    expect(ubicacion?.sector.id).toBe(sector);
    expect(ubicacion?.seccion.id).toBe(seccion);
  });

  it("\"/\" solo matchea exacto: no es prefijo de cualquier ruta", () => {
    expect(resolverNavegacion("/comprobantes")?.sector.id).not.toBe("hoy");
  });

  it("gana el prefijo más específico (/stock/lotes sobre /stock)", () => {
    expect(resolverNavegacion("/stock/lotes/1")?.seccion.id).toBe("pedidos");
    expect(resolverNavegacion("/stock/proveedor")?.seccion.id).toBe("deposito");
  });

  it("rutas fuera de cualquier sector devuelven null", () => {
    expect(resolverNavegacion("/cambiar-password")).toBeNull();
    expect(resolverNavegacion("/login")).toBeNull();
    expect(resolverNavegacion("/mi/ventas")).toBeNull();
  });

  it("hay cuatro lugares, en orden, y la sección /plata se llama Cuenta", () => {
    expect(SECTORES.map((s) => s.label)).toEqual(["Inicio", "Botellas", "Personas", "Plata"]);
    expect(SECTORES.map((s) => s.secciones.map((x) => x.label))).toEqual([
      ["Resumen", "Para hacer"],
      ["Stock", "Pedidos", "Movimientos", "Insumos"],
      ["Revendedoras", "Ferias", "Clientes", "Material"],
      ["Cuenta", "Ventas", "Gastos", "Ganancia"],
    ]);
    const plata = SECTORES.find((s) => s.id === "plata")!;
    expect(plata.secciones.map((s) => s.label)).toEqual(["Cuenta", "Ventas", "Gastos", "Ganancia"]);
  });

  it("cada id de sección es único, y no hay dos secciones con el mismo href", () => {
    const ids = new Set<string>();
    const hrefs = new Set<string>();
    for (const sector of SECTORES) {
      for (const seccion of sector.secciones) {
        expect(ids.has(seccion.id)).toBe(false);
        expect(hrefs.has(seccion.href)).toBe(false);
        ids.add(seccion.id);
        hrefs.add(seccion.href);
      }
    }
  });
});

describe("destinoDeSector", () => {
  it("cada sector lleva a su primera sección", () => {
    const destinos = Object.fromEntries(SECTORES.map((s) => [s.id, destinoDeSector(s)]));
    expect(destinos).toEqual({
      hoy: "/",
      botellas: "/stock",
      personas: "/revendedores",
      plata: "/plata",
    });
  });
});

/** Mapa completo de `app/(app)`: [ruta, sección, ¿lleva pestañas?]. */
const MAPA: [string, string, boolean][] = [
  ["/", "resumen", true],
  ["/tareas", "para-hacer", true],
  ["/tareas/transferir", "para-hacer", false],
  ["/tareas/pagos/[id]", "para-hacer", false],
  ["/stock", "deposito", true],
  ["/stock/nuevo", "deposito", false],
  ["/stock/proveedor", "deposito", false],
  ["/stock/lotes", "pedidos", true],
  ["/stock/lotes/[id]", "pedidos", true],
  ["/stock/lotes/nuevo", "pedidos", false],
  ["/stock/lotes/[id]/costos", "pedidos", false],
  ["/stock/lotes/[id]/actualizar-costos", "pedidos", false],
  ["/stock/lotes/[id]/pago", "pedidos", false],
  ["/stock/movimientos", "movimientos", true],
  ["/stock/insumos", "insumos", true],
  ["/stock/insumos/[id]", "insumos", true],
  ["/stock/insumos/nuevo", "insumos", false],
  ["/stock/insumos/ajuste", "insumos", false],
  ["/stock/insumos/factura", "insumos", false],
  ["/revendedores", "revendedores", true],
  ["/revendedores/[id]", "revendedores", true],
  ["/revendedores/invitar", "revendedores", false],
  ["/revendedores/[id]/carga", "revendedores", false],
  ["/revendedores/[id]/devolucion", "revendedores", false],
  ["/revendedores/[id]/entregas/[entregaId]/corregir", "revendedores", false],
  ["/revendedores/[id]/ventas/[ventaId]/editar", "revendedores", false],
  ["/ferias", "ferias", true],
  ["/ferias/[id]", "ferias", true],
  ["/ferias/nueva", "ferias", false],
  ["/ferias/[id]/editar", "ferias", false],
  ["/ferias/[id]/entregar/[vendedorId]", "ferias", false],
  ["/ferias/[id]/cerrar/[vendedorId]", "ferias", false],
  ["/clientes", "clientes", true],
  ["/clientes/[id]", "clientes", true],
  ["/clientes/nuevo", "clientes", false],
  ["/clientes/[id]/editar", "clientes", false],
  ["/material", "material", true],
  ["/material/nuevo", "material", false],
  ["/material/[id]", "material", false],
  ["/plata", "cuenta", true],
  ["/plata/deudas", "cuenta", true],
  ["/plata/cuenta/[medio]", "cuenta", false],
  ["/plata/depositar", "cuenta", false],
  ["/plata/deudas/nueva", "cuenta", false],
  ["/plata/deudas/[id]/pago", "cuenta", false],
  ["/plata/en-manos/[id]", "cuenta", false],
  ["/comprobantes", "ventas", true],
  ["/comprobantes/[id]", "ventas", true],
  ["/comprobantes/nuevo", "ventas", false],
  ["/comprobantes/[id]/cobro", "ventas", false],
  ["/comprobantes/[id]/editar", "ventas", false],
  ["/gastos", "gastos", true],
  ["/gastos/nuevo", "gastos", false],
  ["/gastos/[id]", "gastos", false],
  ["/ganancia", "ganancia", true],
];

/** Ruta del mapa con los segmentos dinámicos reemplazados por un id. */
const conIds = (ruta: string) => ruta.replace(/\[[^\]]+\]/g, "abc-123");

describe("mapa de rutas", () => {
  it.each(MAPA)("%s: sección %s, pestañas %s", (ruta, seccion, conPestanas) => {
    expect(resolverNavegacion(conIds(ruta))?.seccion.id).toBe(seccion);
    expect(rutaSinPestanas(conIds(ruta))).toBe(!conPestanas);
  });

  it("toda página de app/(app) está en el mapa", () => {
    const paginas = readdirSync(join(process.cwd(), "app/(app)"), { recursive: true })
      .map(String)
      .filter((archivo) => /(^|\/)page\.tsx$/.test(archivo) && !archivo.startsWith("tmp-audit"))
      .map((archivo) => `/${archivo.replace(/\/?page\.tsx$/, "")}`);
    expect(paginas.sort()).toEqual(MAPA.map(([ruta]) => ruta).sort());
  });
});

describe("ariaActual", () => {
  it("\"page\" en la URL exacta, \"true\" en una subpantalla", () => {
    expect(ariaActual("/revendedores", "/revendedores")).toBe("page");
    expect(ariaActual("/revendedores/abc", "/revendedores")).toBe("true");
  });
});
