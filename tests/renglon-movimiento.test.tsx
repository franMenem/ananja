import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ListaRenglones, RenglonMovimiento } from "@/components/ui/renglon-movimiento";

const base = {
  icono: { glifo: "↓", tono: "info" as const },
  fecha: "2026-11-03",
  frase: "Entrega de 6 botellas",
};

function summaryDe(html: string) {
  return /<summary[^>]*>([\s\S]*?)<\/summary>/.exec(html)?.[1] ?? "";
}

describe("RenglonMovimiento", () => {
  it("con detalle es un <details> y el summary no tiene links ni botones", () => {
    const html = renderToStaticMarkup(
      <RenglonMovimiento {...base} id="ancla" cantidad="+6" monto="$ 1.200,00">
        <a href="/x">Ver</a>
        <button type="button">Eliminar</button>
      </RenglonMovimiento>,
    );
    expect(html).toContain('<details id="ancla"');
    const summary = summaryDe(html);
    expect(summary).toContain("Entrega de 6 botellas");
    expect(summary).not.toMatch(/<a[\s>]/);
    expect(summary).not.toMatch(/<button[\s>]/);
    expect(html).toMatch(/<\/summary><div[^>]*>.*<a href="\/x">Ver<\/a>/);
    expect(html).toContain("group/renglon");
    expect(html).not.toContain("-mx-");
  });

  it("sin detalle no es <details> ni tiene ⋯", () => {
    const html = renderToStaticMarkup(<RenglonMovimiento {...base} />);
    expect(html).not.toContain("<details");
    expect(html).not.toContain("<summary");
    expect(html).not.toContain("⋯");
  });

  it("el monto angosto reemplaza al ancho (sin ,00) y por defecto es el mismo", () => {
    const html = renderToStaticMarkup(
      <RenglonMovimiento {...base} monto="$ 1.200,00" montoAngosto="$ 1.200">
        <p>x</p>
      </RenglonMovimiento>,
    );
    expect(html).toContain(">$ 1.200<");
    expect(html).toContain(">$ 1.200,00<");
    const igual = renderToStaticMarkup(
      <RenglonMovimiento {...base} monto="$ 5,00">
        <p>x</p>
      </RenglonMovimiento>,
    );
    expect(igual.match(/\$ 5,00/g)).toHaveLength(2);
  });

  it("estado: punto angosto con texto solo para lectores, y pastilla en el ancho", () => {
    const html = renderToStaticMarkup(
      <RenglonMovimiento
        {...base}
        estado={{ variante: "ok", texto: "Confirmado" }}
        estadoAngosto={{ tipo: "punto", texto: "Confirmado", clase: "bg-secondary" }}
      >
        <p>x</p>
      </RenglonMovimiento>,
    );
    expect(html).toContain('<span class="sr-only">Confirmado</span>');
    expect(html).toContain("rounded-full px-2.5");
    expect(html).toContain("bg-success-tint");
  });

  it("estado angosto por defecto es la palabra del estado; null lo oculta", () => {
    const palabra = renderToStaticMarkup(
      <RenglonMovimiento {...base} estado={{ variante: "aviso", texto: "Sin precio" }}>
        <p>x</p>
      </RenglonMovimiento>,
    );
    expect(palabra).toMatch(/<span class="font-semibold [^"]*">Sin precio<\/span>/);
    const oculto = renderToStaticMarkup(
      <RenglonMovimiento {...base} estado={{ variante: "aviso", texto: "Sin precio" }} estadoAngosto={null}>
        <p>x</p>
      </RenglonMovimiento>,
    );
    expect(oculto).not.toMatch(/<span class="font-semibold [^"]*">Sin precio<\/span>/);
  });

  it("fecha D/M, sufijo solo en el ancho y frase angosta propia", () => {
    const html = renderToStaticMarkup(
      <RenglonMovimiento {...base} fraseAngosta="Entrega 6" sufijo="Pedido del 3/11">
        <p>x</p>
      </RenglonMovimiento>,
    );
    expect(html).toContain(">03/11<");
    expect(html).toContain("Entrega 6");
    // Una en el renglón ancho y otra en la frase completa del detalle (solo angosto).
    expect(html.match(/Pedido del 3\/11/g)).toHaveLength(2);
  });

  it("ListaRenglones pone el @container", () => {
    const html = renderToStaticMarkup(
      <ListaRenglones>
        <RenglonMovimiento {...base} />
      </ListaRenglones>,
    );
    expect(html).toContain("@container");
  });
});
