// `/comprobantes/[id]/cobro`: una lectura caída no es un 404 ni un formulario. Datos inventados.
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const datos = vi.hoisted(() => ({
  respuesta: { data: null as unknown, error: null as unknown },
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const q = {
      select: () => q,
      eq: () => q,
      maybeSingle: async () => datos.respuesta,
    };
    return { from: () => q };
  },
}));
vi.mock("@/components/app/form-page", () => ({
  FormPage: ({ title, backHref, children }: { title: string; backHref: string; children: React.ReactNode }) => (
    <div>
      <h1>{title}</h1>
      <a href={backHref}>Volver</a>
      {children}
    </div>
  ),
}));
vi.mock("@/components/cobros/cobro-form", () => ({
  CobroForm: ({ deudaCentavos }: { deudaCentavos: number }) => <form data-deuda={deudaCentavos} />,
}));

import CobroComprobantePage from "@/app/(app)/comprobantes/[id]/cobro/page";

const ID = "00000000-0000-4000-8000-000000000001";
const pagina = async (id = ID) =>
  renderToStaticMarkup(await CobroComprobantePage({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) }));

beforeEach(() => {
  datos.respuesta = { data: null, error: null };
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("/comprobantes/[id]/cobro", () => {
  it("lectura caída: aviso y Reintentar, sin formulario", async () => {
    datos.respuesta = { data: null, error: { message: "falló" } };
    const html = await pagina();
    expect(html).toContain('role="alert"');
    expect(html).toContain("No se pudo cargar lo que falta cobrar.");
    expect(html).toContain("Reintentar");
    expect(html).toContain("Registrar cobro");
    expect(html).toContain(`href="/comprobantes/${ID}"`);
    expect(html).not.toContain("<form");
  });

  it("con deuda: el formulario", async () => {
    datos.respuesta = { data: { deuda_centavos: 5000 }, error: null };
    expect(await pagina()).toContain('data-deuda="5000"');
  });

  it.each([
    ["sin fila", null],
    ["sin deuda", { deuda_centavos: null }],
    ["deuda 0", { deuda_centavos: 0 }],
  ])("%s: 404", async (_nombre, data) => {
    datos.respuesta = { data, error: null };
    await expect(pagina()).rejects.toThrow("NOT_FOUND");
  });

  it("un id que no es uuid es 404 aunque la lectura fuera a fallar", async () => {
    datos.respuesta = { data: null, error: { message: "falló" } };
    await expect(pagina("no-es-un-id")).rejects.toThrow("NOT_FOUND");
  });
});
