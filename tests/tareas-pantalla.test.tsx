// `/tareas`: encabezado, tabla de tareas, tabla de avisos y lecturas fallidas.
// Datos inventados.
import type { SupabaseClient } from "@supabase/supabase-js";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Tarea } from "@/lib/dominio/tareas";
import type { Database } from "@/lib/types";

const datos = vi.hoisted(() => ({
  tareas: [] as Tarea[],
  fallanTareas: false,
  fuentes: { aviso: null as string | null, completas: true },
  avisos: { data: [] as unknown[] | null, error: null as unknown },
}));

/** Cada consulta devuelve `datos.avisos` si es de notificaciones; si no, vacío. */
function supabaseFalso() {
  return {
    from: (tabla: string) => {
      const respuesta = tabla === "notificaciones" ? datos.avisos : { data: [], error: null };
      const consulta: Record<string, unknown> = {
        then: (ok: (r: unknown) => unknown) => Promise.resolve(respuesta).then(ok),
      };
      for (const m of ["select", "in", "order", "limit"]) consulta[m] = () => consulta;
      return consulta;
    },
  };
}

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }), usePathname: () => "/tareas" }));
vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => supabaseFalso() }));
vi.mock("@/lib/sesion-actual", () => ({ sesionActual: async () => ({ vendedor: { id: "yo" } }) }));
vi.mock("@/lib/data/plata", () => ({ leerDestinoEfectivo: async () => ({ data: "banco", error: null }) }));
vi.mock("@/lib/data/tareas", () => ({
  cargarTareas: async () => {
    if (datos.fallanTareas) throw new Error("falla de prueba");
    return { tareas: datos.tareas, fuentes: datos.fuentes };
  },
  completarComprobantes: async (_: unknown, tareas: Tarea[]) => tareas,
}));

import TareasPage from "@/app/(app)/tareas/page";
import { cuandoAviso } from "@/lib/dominio/tareas-tabla";
import { leerAvisos } from "@/lib/notificaciones";

function tarea(extra: Partial<Tarea> = {}): Tarea {
  return {
    id: "t1",
    tipo: "ventas_sin_precio",
    etiqueta: "Revendedora",
    urgencia: "normal",
    titulo: "Falta el precio de unas ventas",
    detalle: "Ana vendió 3 botellas sin precio cargado",
    href: "/revendedores/r1",
    desde: "2026-10-01",
    ...extra,
  };
}

const aviso = (id: string, created_at: string) => ({
  id,
  created_at,
  tipo: "stock_bajo",
  titulo: `Stock bajo de prueba ${id}`,
  detalle: null,
  referencia_id: null,
});

const pagina = async () => renderToStaticMarkup(await TareasPage());
const texto = (html: string) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

beforeEach(() => {
  datos.tareas = [];
  datos.fallanTareas = false;
  datos.fuentes = { aviso: null, completas: true };
  datos.avisos = { data: [], error: null };
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("/tareas", () => {
  it("título, pregunta, contador y tabla sin Total", async () => {
    datos.tareas = [tarea({ urgencia: "urgente" }), tarea({ id: "t2" })];
    const html = await pagina();
    const t = texto(html);
    expect(t).toContain("Para hacer ¿Qué te toca resolver? 2 pendientes · 1 urgente");
    expect(t).toContain("Qué Tipo Acción");
    expect(t).not.toContain("Total");
    expect(html).toContain('aria-label="Para hacer"');
    expect(html).toContain('href="/cambiar-password"');
  });

  it("sin tareas y lectura correcta: 'No hay nada pendiente.'; sin avisos no hay tabla", async () => {
    const t = texto(await pagina());
    expect(t).toContain("No hay nada pendiente.");
    expect(t).not.toContain("pendientes");
    expect(t).not.toContain("Avisos");
  });

  it("tareas ilegibles: aviso, sin 'No hay nada pendiente' ni contador", async () => {
    datos.fallanTareas = true;
    const html = await pagina();
    expect(html).toContain('role="alert"');
    const t = texto(html);
    expect(t).toContain("No se pudieron cargar las tareas.");
    expect(t).not.toContain("No hay nada pendiente");
    expect(t).not.toContain("pendiente");
  });

  it("lectura parcial: aviso y las demás tareas, sin contador ni 'No hay nada pendiente'", async () => {
    datos.fuentes = { aviso: "No se pudieron leer los pagos por confirmar.", completas: false };
    datos.tareas = [tarea()];
    let html = await pagina();
    expect(html).toContain('role="alert"');
    expect(texto(html)).toContain("No se pudieron leer los pagos por confirmar.");
    expect(texto(html)).toContain("Falta el precio de unas ventas");
    expect(texto(html)).not.toContain("1 pendiente");

    datos.tareas = [];
    html = await pagina();
    expect(html).toContain('role="alert"');
    expect(texto(html)).not.toContain("No hay nada pendiente");
  });

  it("avisos en tabla Cuándo | Aviso", async () => {
    datos.avisos = { data: [aviso("a1", new Date().toISOString()), aviso("a2", "2020-03-10T15:00:00Z")], error: null };
    const t = texto(await pagina());
    expect(t).toContain("Avisos Cuándo Aviso Hoy Stock bajo de prueba a1 10 mar 2020 Stock bajo de prueba a2");
  });

  it("avisos ilegibles: aviso de error; las tareas siguen", async () => {
    datos.tareas = [tarea()];
    datos.avisos = { data: null, error: { message: "falla" } };
    const t = texto(await pagina());
    expect(t).toContain("No se pudieron cargar los avisos.");
    expect(t).toContain("Falta el precio de unas ventas");
    expect(t).not.toContain("Cuándo");
  });
});

describe("leerAvisos", () => {
  const leer = () => leerAvisos(supabaseFalso() as unknown as SupabaseClient<Database>);

  it("distingue la falla de 'no hay avisos'", async () => {
    expect(await leer()).toEqual({ data: [], error: null });
    datos.avisos = { data: null, error: { message: "falla" } };
    expect(await leer()).toEqual({ data: null, error: "No se pudieron cargar los avisos." });
  });
});

describe("cuandoAviso", () => {
  it("'Hoy', 'Ayer' y la fecha, con el día de Argentina", () => {
    // 02:00 UTC del 11 todavía es el 10 en Argentina.
    expect(cuandoAviso("2026-10-11T02:00:00Z", "2026-10-10")).toBe("Hoy");
    expect(cuandoAviso("2026-10-09T15:00:00Z", "2026-10-10")).toBe("Ayer");
    expect(cuandoAviso("2026-10-01T15:00:00Z", "2026-10-10")).toBe("1 oct");
    expect(cuandoAviso("2025-12-31T15:00:00Z", "2026-10-10")).toBe("31 dic 2025");
  });
});
