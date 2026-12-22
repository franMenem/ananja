import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { MedioPagoChips } from "@/components/medio-pago-chips";

function html(props: Partial<Parameters<typeof MedioPagoChips>[0]> = {}) {
  return renderToStaticMarkup(
    <MedioPagoChips value={null} onChange={() => {}} {...props} />,
  );
}

describe("MedioPagoChips", () => {
  it("con tres opciones, cada botón lleva whitespace-nowrap (no parte 'Mercado Pago')", () => {
    const botones = html().match(/<button[^>]*>/g) ?? [];
    expect(botones).toHaveLength(3);
    for (const b of botones) expect(b).toContain("whitespace-nowrap");
  });

  it("marca como presionada solo la elegida", () => {
    const out = html({ value: "mercado_pago" });
    expect(out.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(out).toMatch(/aria-pressed="true"[^>]*>Mercado Pago</);
  });

  it("con `opciones` restringidas muestra solo esas", () => {
    const out = html({ opciones: ["banco", "mercado_pago"] });
    expect(out).toContain("Banco");
    expect(out).toContain("Mercado Pago");
    expect(out).not.toContain("Efectivo");
  });

  it("apila por container query y no usa overflow-hidden", () => {
    const out = html();
    expect(out).toContain("@container");
    expect(out).toContain("flex-col");
    expect(out).not.toContain("overflow-hidden");
  });

  it("muestra el rótulo salvo con ocultarRotulo", () => {
    expect(html()).toContain("Medio de pago</span>");
    expect(html({ ocultarRotulo: true })).not.toContain("Medio de pago</span>");
  });
});
