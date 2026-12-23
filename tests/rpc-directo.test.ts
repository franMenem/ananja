// Las operaciones de `guardar_una_vez` no se llaman directo con `.rpc(`: sin la
// clave, repetir tras un corte carga dos veces.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { OPERACIONES_UNA_VEZ } from "@/lib/guardar-una-vez";

/**
 * Llamadas directas que todavía no migraron, "archivo operación". Al migrar una
 * se borra su renglón (el test falla si sobra); no se agregan nuevas.
 */
const PENDIENTES = [
  // -- Botellas --------------------------------------------------------------
  "components/comprobante-form/use-guardar-comprobante.ts crear_comprobante",
  "components/revendedores/entrega/use-entrega-form.ts registrar_entrega_revendedor",
  "components/stock/movimiento-form.tsx registrar_egreso_manual",
  "lib/coordinador.ts registrar_entrega_revendedor",
  "lib/coordinador.ts registrar_venta_coordinador",
  "lib/ferias.ts feria_cargar_degustacion",
  "lib/ferias.ts feria_crear",
  "lib/insumos.ts ajustar_insumo",
  "lib/insumos.ts registrar_compra_insumos_factura",
  "lib/lotes.ts crear_lote",
  "lib/revendedores.ts registrar_entrega_revendedor",
  "lib/revendedores.ts registrar_venta_revendedor",

  // -- Plata -----------------------------------------------------------------
  "components/caja/ajustar-saldo-button.tsx crear_ajuste_caja",
  "components/gasto-form.tsx crear_gasto",
  "components/mi/informar-deposito-coordinador.tsx informar_deposito_cuenta",
  "components/plata/depositar-form.tsx registrar_deposito_cuenta",
  "components/tareas/depositar-rapido.tsx registrar_deposito_cuenta",
  "lib/cobros.ts registrar_cobro",
  "lib/deudas.ts registrar_pago_deuda",
  "lib/lotes.ts actualizar_costo_lote_vigente",
  "lib/lotes.ts registrar_pago_lote",
  "lib/precios.ts crear_deuda",
  "lib/revendedores.ts informar_pago_revendedor",

  // -- Altas -----------------------------------------------------------------
  "app/(app)/gastos/categoria-select.tsx crear_categoria_gasto",
  "components/cliente-form.tsx crear_cliente",
  "components/cliente-select.tsx crear_cliente",
  "lib/insumos.ts crear_insumo",
  "lib/material.ts crear_material",
];

const RAIZ = process.cwd();
const LLAMADA = new RegExp(
  `\\brpc\\s*(?:<[^()]*>)?\\s*\\(\\s*["'\`](${OPERACIONES_UNA_VEZ.join("|")})["'\`]`,
  "g",
);

function archivos(carpeta: string): string[] {
  return readdirSync(join(RAIZ, carpeta), { withFileTypes: true }).flatMap((entrada) => {
    const ruta = `${carpeta}/${entrada.name}`;
    if (entrada.isDirectory()) return archivos(ruta);
    return /\.(ts|tsx)$/.test(entrada.name) ? [ruta] : [];
  });
}

const llamadas = (texto: string) => [...texto.matchAll(LLAMADA)].map((m) => m[1]);

describe("rpc directo de las operaciones con clave", () => {
  it("la búsqueda ve el nombre en otra línea", () => {
    expect(llamadas('supabase.rpc(\n  "crear_gasto",\n  datos)')).toEqual(["crear_gasto"]);
  });

  it("solo quedan las pendientes de migrar", () => {
    const encontradas = ["app", "components", "lib"]
      .flatMap(archivos)
      .flatMap((ruta) => llamadas(readFileSync(join(RAIZ, ruta), "utf8")).map((op) => `${ruta} ${op}`));
    expect([...new Set(encontradas)].sort()).toEqual([...PENDIENTES].sort());
  });
});
