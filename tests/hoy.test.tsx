// Inicio: cuánto queda, por acabarse, para hacer y la plata; filas de tarea, y
// que las cifras salgan de las mismas funciones que las pantallas de origen.
// Datos inventados.
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
}));
vi.mock("next/link", () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { TablaTareas } from "@/components/tareas/tabla-tareas";
import {
  EsqueletoGananciaInicio,
  InicioVista,
  TarjetaGananciaInicio,
} from "@/components/inicio/inicio-vista";
import type { GananciaInicio, InicioDatos } from "@/lib/data/inicio";
import {
  cuantoQueda,
  insumosPorAcabarse,
  periodoMesAnterior,
  resumirPlataEnManos,
  totalLeDeben,
  variacionPorcentual,
} from "@/lib/dominio/inicio";
import {
  filtrarGastosOperativos,
  gananciaAnanjaDelPeriodo,
  mapearFilasMargenVentas,
} from "@/lib/dominio/margen";
import type { Tarea } from "@/lib/dominio/tareas";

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

/** Stock inventado: la de 500 ml está bajo su mínimo. */
function stockBase(enManos: boolean = true) {
  return cuantoQueda(
    [
      { producto_id: "a", nombre: "A", presentacion_ml: 250, stock: 40, umbral_minimo: 10, bajo_umbral: false },
      { producto_id: "b", nombre: "B", presentacion_ml: 500, stock: 3, umbral_minimo: 8, bajo_umbral: true },
    ],
    enManos ? [{ producto_id: "a", en_poder: 7 }, { producto_id: "b", en_poder: 2 }] : null,
  );
}

function datosBase(extra: Partial<InicioDatos> = {}): InicioDatos {
  return {
    fechaLarga: "Sábado 25 de octubre",
    nombreMes: "octubre",
    stock: stockBase(),
    insumosBajos: [],
    aceite: { litros: 30, alcance: [{ presentacionMl: 250, unidades: 120 }, { presentacionMl: 500, unidades: 60 }] },
    tareasTop: [],
    totalTareasBadge: 0,
    totalTareas: 0,
    errorTareas: false,
    avisoTareas: null,
    medioDeposito: "mercado_pago",
    cuentaTotalCentavos: 123456789,
    enManosCentavos: 250000,
    leDebenCentavos: 1234500,
    ...extra,
  };
}

function gananciaBase(extra: Partial<GananciaInicio> = {}): GananciaInicio {
  return { centavos: 500000, algunCostoCargado: true, variacionPct: 12, nombreMesAnterior: "Septiembre", ...extra };
}

/** Inicio con la ganancia ya resuelta, como la arma la página. */
function vista(datos: InicioDatos, ganancia: GananciaInicio | null = gananciaBase()) {
  return <InicioVista datos={datos} ganancia={<TarjetaGananciaInicio ganancia={ganancia} nombreMes={datos.nombreMes} />} />;
}

/** El HTML como texto corrido, sin etiquetas. */
function texto(html: string): string {
  return html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
}

/** El bloque de una sección, por el id de su título. */
function seccion(html: string, id: string): string {
  const desde = html.indexOf(`<section aria-labelledby="${id}"`);
  const hasta = html.indexOf('<section aria-labelledby="inicio-', desde + 10);
  return html.slice(desde, hasta === -1 ? undefined : hasta);
}

describe("TablaTareas", () => {
  const render = (t: Tarea) => renderToStaticMarkup(<TablaTareas tareas={[t]} medioDeposito="banco" />);

  it("columnas Qué, Tipo y Acción; el detalle entero, sin cortar", () => {
    const html = render(tarea());
    expect(texto(html)).toContain("Qué Tipo Acción");
    expect(html).toContain("Falta el precio de unas ventas");
    expect(html).toContain("Ana vendió 3 botellas sin precio cargado");
    expect(html).toContain(">Revendedora<");
    expect(html).not.toContain("truncate");
    expect(html).not.toContain("Urgente");
    expect(html).not.toContain("Total");
    expect(html).toContain(">Ver<");
  });

  it("urgente muestra la pastilla 'Urgente'", () => {
    const html = render(tarea({ urgencia: "urgente" }));
    expect(html).toContain("Urgente");
    expect(html).toContain("bg-accent-tint");
  });

  it("la acción rápida es un botón secundario de 44px", () => {
    const html = render(
      tarea({ accion: { tipo: "depositar", tenedorId: "p1", montoCentavos: 10000, tenedorNombre: null } }),
    );
    expect(html).toContain("Pasar a la cuenta");
    expect(html).toContain("min-h-11");
    expect(html).toContain("rounded-xl");
  });
});

describe("InicioVista", () => {
  it("título 'Inicio' con la fecha y las botellas del depósito, sin saludo", () => {
    const t = texto(renderToStaticMarkup(vista(datosBase())));
    expect(t).toContain("Sábado 25 de octubre · quedan 43 botellas en el depósito");
    expect(t).not.toContain("Buen");
  });

  it("'Cuánto queda' con estado por tamaño y fila Total; va antes que 'Para hacer'", () => {
    const html = renderToStaticMarkup(vista(datosBase()));
    const t = texto(seccion(html, "inicio-cuanto"));
    expect(t).toContain("Quedan pocas");
    expect(t).toContain("Bien");
    expect(t).toMatch(/Total 43 9 52/);
    expect(html.indexOf("inicio-cuanto")).toBeLessThan(html.indexOf("inicio-acabarse"));
    expect(html.indexOf("inicio-acabarse")).toBeLessThan(html.indexOf("inicio-para-hacer"));
  });

  it("'Por acabarse': botellas e insumos bajo mínimo, con su acción, y el aceite", () => {
    const insumosBajos = insumosPorAcabarse([
      { insumo_id: "e1", nombre: "Etiqueta de prueba", tipo: "etiqueta", unidad: "unidad", stock: 12, umbral_minimo: 50, bajo_umbral: true },
      { insumo_id: "v1", nombre: "Frasco vacío", tipo: "envase", unidad: "unidad", stock: 0, umbral_minimo: 5, bajo_umbral: true },
      { insumo_id: "e2", nombre: "Tapa de prueba", tipo: "etiqueta", unidad: "unidad", stock: 90, umbral_minimo: 5, bajo_umbral: false },
    ]);
    const html = seccion(renderToStaticMarkup(vista(datosBase({ insumosBajos }))), "inicio-acabarse");
    const t = texto(html);
    expect(t).toContain("Botellas de 500 ml");
    expect(t).not.toContain("Botellas de 250 ml :");
    expect(t).toContain("Etiqueta de prueba");
    expect(t).not.toContain("Frasco vacío");
    expect(t).not.toContain("Tapa de prueba");
    expect(t).toContain("38");
    expect(html).toContain('href="/stock/lotes/nuevo"');
    expect(html).toContain('href="/stock/insumos/factura?insumo=e1"');
    expect(t).toContain("+ Nuevo pedido");
    expect(t).toContain("Cargar compra");
    expect(t).toContain("Aceite: 30 L, alcanza para 120 botellas de 250 ml o 60 de 500 ml.");
  });

  it("sin nada bajo mínimo: 'No hay nada por acabarse.'; sin aceite no hay línea", () => {
    const stock = cuantoQueda(
      [{ producto_id: "a", nombre: "A", presentacion_ml: 250, stock: 40, umbral_minimo: 10, bajo_umbral: false }],
      [],
    );
    const t = texto(renderToStaticMarkup(vista(datosBase({ stock, aceite: { litros: 0, alcance: [] } }))));
    expect(t).toContain("No hay nada por acabarse.");
    expect(t).not.toContain("Aceite");
  });

  it("sin tareas: 'No hay nada pendiente.' sin link a /tareas", () => {
    const html = renderToStaticMarkup(vista(datosBase()));
    expect(html).toContain("No hay nada pendiente.");
    expect(html).not.toContain('href="/tareas"');
  });

  it("con tareas: tabla con tipo, 'Urgente', la acción de siempre y 'Ver las N cosas'", () => {
    const tareasTop = [
      tarea({ urgencia: "urgente" }),
      tarea({ id: "t2", accion: { tipo: "depositar", tenedorId: "p1", montoCentavos: 10000, tenedorNombre: null } }),
    ];
    const html = seccion(
      renderToStaticMarkup(vista(datosBase({ tareasTop, totalTareas: 7, totalTareasBadge: 7 }))),
      "inicio-para-hacer",
    );
    const t = texto(html);
    expect(t).toContain("Urgente");
    expect(t).toContain("Revendedora");
    expect(t).toContain("Ana vendió 3 botellas sin precio cargado");
    expect(t).toContain("Pasar a la cuenta");
    expect(t).toContain("Ver las 7 cosas");
    expect(html).toContain('href="/tareas"');
  });

  it("plata en celular: solo la cuenta y lo que te deben", () => {
    const html = renderToStaticMarkup(vista(datosBase()));
    const linea = html.match(/<a[^>]*lg:hidden[^>]*>.*?<\/a>/)?.[0] ?? "";
    expect(texto(linea).trim()).toBe("Plata: $ 1.234.567,89 en la cuenta · te deben $ 12.345,00");
    expect(linea).toContain('href="/plata"');
  });

  it("plata en escritorio: las cuatro cifras y 'Ver plata'", () => {
    const html = renderToStaticMarkup(vista(datosBase()));
    const recuadro = html.slice(html.indexOf('<div class="hidden'));
    const t = texto(recuadro);
    expect(t).toContain("En la cuenta $ 1.234.567,89");
    expect(t).toContain("En mano $ 2.500,00");
    expect(t).toContain("Te deben $ 12.345,00");
    expect(t).toContain("Ganaste en octubre $ 5.000,00");
    expect(t).toContain("+12% vs. septiembre");
    expect(t).toContain("Ver plata");
    expect(recuadro.slice(0, 40)).toContain("hidden");
    expect(recuadro).toContain("lg:flex");
  });

  it("variación negativa usa el signo menos", () => {
    const html = renderToStaticMarkup(vista(datosBase(), gananciaBase({ centavos: 100000, variacionPct: -5 })));
    expect(html).toContain("−5% vs. septiembre");
  });

  it("sin costos cargados: el texto de hoy y nunca $0", () => {
    const g = gananciaBase({ centavos: 0, algunCostoCargado: false, variacionPct: null });
    const t = texto(renderToStaticMarkup(<TarjetaGananciaInicio ganancia={g} nombreMes="octubre" />));
    expect(t).toContain("Este mes todavía no hay ganancia con costos cargados");
    expect(t).not.toContain("$");
  });
});

// "Errores de Inicio": lo que no se pudo leer es "—" o un aviso, nunca 0.
describe("InicioVista — lecturas fallidas", () => {
  const render = (extra: Partial<InicioDatos>, ganancia: GananciaInicio | null = gananciaBase()) =>
    renderToStaticMarkup(vista(datosBase(extra), ganancia));

  it("stock: '—' y aviso, sin 'Bien' ni 'No hay nada por acabarse'", () => {
    const html = render({ stock: null });
    const t = texto(html);
    expect(t).toContain("quedan — botellas en el depósito");
    expect(t).toContain("No se pudo cargar el stock.");
    expect(t).toContain("No se pudieron revisar las botellas.");
    expect(t).toMatch(/Total — — —/);
    expect(t).not.toContain("Bien");
    expect(t).not.toContain("No hay nada por acabarse");
    expect(html).toContain('role="alert"');
  });

  it("lo que tienen las revendedoras: '—' en sus dos columnas; el depósito sigue", () => {
    const t = texto(render({ stock: stockBase(false) }));
    expect(t).toContain("No se pudo cargar lo que tienen las revendedoras.");
    expect(t).toMatch(/Total 43 — —/);
    expect(t).toMatch(/250 ml 40 — —/);
  });

  it("insumos: aviso; las botellas siguen y no dice que no hay nada", () => {
    const t = texto(render({ insumosBajos: null }));
    expect(t).toContain("No se pudieron revisar los insumos.");
    expect(t).toContain("Botellas de 500 ml");
    const sinBotellas = texto(render({ insumosBajos: null, stock: cuantoQueda([], []) }));
    expect(sinBotellas).not.toContain("No hay nada por acabarse");
  });

  it("aceite: la línea queda con '—' y aviso", () => {
    const t = texto(render({ aceite: null }));
    expect(t).toContain("Aceite: —");
    expect(t).toContain("No se pudo calcular cuánto aceite queda.");
  });

  it("tareas leídas en parte: aviso, sin 'No hay nada pendiente' ni cantidad", () => {
    const t = texto(render({ avisoTareas: "Aviso de prueba.", totalTareasBadge: null }));
    expect(t).toContain("Aviso de prueba.");
    expect(t).not.toContain("No hay nada pendiente");
  });

  it("tareas: aviso, nunca 'No hay nada pendiente.'", () => {
    const t = texto(render({ errorTareas: true }));
    expect(t).toContain("No se pudieron cargar las tareas.");
    expect(t).not.toContain("No hay nada pendiente");
  });

  it("plata: '—' en cada cifra, nunca $ 0", () => {
    const t = texto(
      render({ cuentaTotalCentavos: null, enManosCentavos: null, leDebenCentavos: null }, null),
    );
    expect(t).toContain("Plata: — en la cuenta · te deben —");
    expect(t).toContain("En la cuenta —");
    expect(t).toContain("En mano —");
    expect(t).toContain("Te deben —");
    expect(t).toContain("Ganaste en octubre —");
    expect(t).not.toContain("$");
  });
});

describe("EsqueletoGananciaInicio", () => {
  it("tiene el mismo alto que la cifra real y no se lee", () => {
    const real = renderToStaticMarkup(<TarjetaGananciaInicio ganancia={gananciaBase()} nombreMes="octubre" />);
    const esqueleto = renderToStaticMarkup(<EsqueletoGananciaInicio />);
    expect(real).toContain("min-h-6");
    expect(esqueleto).toContain("h-6");
    expect(esqueleto).toContain('aria-hidden="true"');
  });
});

describe("cifras de Hoy = pantallas de origen", () => {
  it("Hoy y /ganancia usan la misma función para la ganancia del mes", () => {
    const hoy = readFileSync("lib/data/inicio.ts", "utf8");
    const ganancia = readFileSync("app/(app)/ganancia/page.tsx", "utf8");
    expect(hoy).toContain("gananciaAnanjaDelPeriodo(");
    // /ganancia lo usa a través de `desgloseResultadoDelPeriodo`, que parte de
    // `gananciaAnanjaDelPeriodo` (ver tests/plata-fase4.test.tsx).
    expect(ganancia).toContain("desgloseResultadoDelPeriodo(");
  });

  it("Hoy y /plata usan las mismas funciones para 'Te deben' y 'en manos'", () => {
    const hoy = readFileSync("lib/data/inicio.ts", "utf8");
    const plata = readFileSync("app/(app)/plata/page.tsx", "utf8");
    for (const f of ["totalLeDeben(", "resumirPlataEnManos("]) {
      expect(hoy).toContain(f);
      expect(plata).toContain(f);
    }
  });

  it("ganancia del mes: margen − gastos operativos (caso numérico)", () => {
    const filas = mapearFilasMargenVentas([
      {
        origen: "comprobante",
        fecha: "2026-10-05",
        vendedor_id: "v1",
        cantidad: 10,
        margen_ananja_centavos: 800000,
        margen_vendedor_centavos: null,
        precio_unitario_venta_centavos: 1000,
        costo_estimado: false,
      },
      {
        origen: "revendedor",
        fecha: "2026-10-12",
        vendedor_id: "v2",
        cantidad: 4,
        margen_ananja_centavos: 200000,
        margen_vendedor_centavos: 50000,
        precio_unitario_venta_centavos: 1000,
        costo_estimado: false,
      },
      {
        origen: "comprobante",
        fecha: "2026-09-20",
        vendedor_id: "v1",
        cantidad: 5,
        margen_ananja_centavos: 400000,
        margen_vendedor_centavos: null,
        precio_unitario_venta_centavos: 1000,
        costo_estimado: false,
      },
    ]);
    const gastos = filtrarGastosOperativos([
      { fecha: "2026-10-07", monto_centavos: 100000, categorias_gasto: { es_costo_produccion: false } },
      // los de producción ya están dentro del margen: no se restan
      { fecha: "2026-10-08", monto_centavos: 999999, categorias_gasto: { es_costo_produccion: true } },
      { fecha: "2026-09-10", monto_centavos: 100000, categorias_gasto: { es_costo_produccion: false } },
    ]);
    const octubre = gananciaAnanjaDelPeriodo(filas, gastos, "mes", "2026-10");
    const septiembre = gananciaAnanjaDelPeriodo(filas, gastos, "mes", periodoMesAnterior(2026, 9));
    expect(octubre.gananciaAnanjaCentavos).toBe(900000); // 800000 + 200000 − 100000
    expect(septiembre.gananciaAnanjaCentavos).toBe(300000); // 400000 − 100000
    expect(variacionPorcentual(octubre.gananciaAnanjaCentavos, septiembre.gananciaAnanjaCentavos)).toBe(200);
  });

  it("variacionPorcentual: sin mes anterior positivo no hay comparación", () => {
    expect(variacionPorcentual(100, 0)).toBeNull();
    expect(variacionPorcentual(100, -50)).toBeNull();
    expect(variacionPorcentual(88, 100)).toBe(-12);
  });

  it("totalLeDeben: revendedoras con saldo > 0 más clientes", () => {
    const total = totalLeDeben(
      [
        { vendedor_id: "a", nombre: "Ana", saldo_centavos: 100000 },
        { vendedor_id: "b", nombre: "Bea", saldo_centavos: -5000 },
        { vendedor_id: "c", nombre: "Cora", saldo_centavos: 0 },
      ],
      [{ deuda_centavos: 25000 }, { deuda_centavos: 0 }, { deuda_centavos: null }],
    );
    expect(total).toBe(125000);
  });

  it("resumirPlataEnManos cuenta a quien tiene algo (≠ 0), como /plata", () => {
    expect(
      resumirPlataEnManos([
        { tenedor_id: "a", nombre: "Ana", total_centavos: 10000 },
        { tenedor_id: "b", nombre: "Bea", total_centavos: -2000 },
        { tenedor_id: "c", nombre: "Cora", total_centavos: 0 },
        { tenedor_id: null, nombre: null, total_centavos: 999 },
      ]),
    ).toEqual({ totalCentavos: 8000, cantidad: 2 });
  });
});
