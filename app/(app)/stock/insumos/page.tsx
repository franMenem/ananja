import Link from "next/link";

import { TablaInsumos, type FilaTablaInsumo } from "@/components/stock/insumos/tabla-insumos";
import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";
import { EncabezadoPantalla } from "@/components/ui/encabezado-pantalla";
import { LinkBoton } from "@/components/ui/link-boton";
import { envasesConMovimientos, listarStockInsumos, obtenerUltimasComprasInsumos } from "@/lib/data/insumos";
import { obtenerRecetasYPresentaciones } from "@/lib/data/stock";
import { agruparPorTipo, alcanceDeInsumo, esInsumoVisible } from "@/lib/dominio/insumos";
import { createClient } from "@/lib/supabase/server";

// Datos en vivo: nunca cachear el stock de insumos (debe reflejar el
// último movimiento), mismo criterio que /stock.
export const dynamic = "force-dynamic";

/**
 * "Insumos": responde "¿qué tengo para producir?". Una tabla con una fila por
 * insumo (agrupada por tipo: materia prima, envases, etiquetas): lo que
 * queda, para cuántas botellas alcanza con ESE insumo según su receta, el
 * mínimo, el estado y la última compra (solo compras: un ajuste no cuenta).
 * Los envases los pone el proveedor: solo aparecen si tienen stock o algún
 * movimiento (`esInsumoVisible`).
 */
export default async function InsumosPage() {
  const supabase = await createClient();
  const [{ data: stock, error }, { recetas, productos }] = await Promise.all([
    listarStockInsumos(supabase),
    obtenerRecetasYPresentaciones(supabase),
  ]);
  const conMovimientos = await envasesConMovimientos(
    supabase,
    stock.flatMap((s) => (s.tipo === "envase" && s.stock === 0 && s.insumo_id ? [s.insumo_id] : [])),
  );
  const visibles = stock.filter((s) =>
    esInsumoVisible({ tipo: s.tipo, stock: s.stock, tieneMovimientos: conMovimientos.has(s.insumo_id ?? "") }),
  );
  const grupos = agruparPorTipo(visibles);
  const ids = visibles.flatMap((s) => (s.insumo_id ? [s.insumo_id] : []));
  const ultimasCompras = await obtenerUltimasComprasInsumos(supabase, ids);

  const filas: FilaTablaInsumo[] = grupos.flatMap((grupo) =>
    grupo.insumos.map((insumo) => {
      const id = insumo.insumo_id ?? "";
      const stockActual = insumo.stock ?? 0;
      const compra = ultimasCompras[id];
      return {
        id,
        nombre: insumo.nombre ?? "",
        tipoNombre: grupo.nombre,
        stock: stockActual,
        unidad: insumo.unidad ?? "unidad",
        umbralMinimo: insumo.umbral_minimo ?? 0,
        bajoUmbral: insumo.bajo_umbral ?? false,
        alcance: alcanceDeInsumo({ insumoId: id, stock: stockActual, recetas, productos }),
        ultimaCompra: compra ? { fecha: compra.fecha, cantidad: compra.cantidad } : null,
      };
    }),
  );

  return (
    <div className="flex w-full min-w-0 flex-col gap-6 pb-8">
      <EncabezadoPantalla
        titulo="Insumos"
        pregunta="¿Qué tengo para producir?"
        acciones={
          <div className="grid w-full grid-cols-1 gap-2 min-[400px]:grid-cols-2 md:w-auto">
            <LinkBoton prefetch={false} href="/stock/insumos/factura" className={`${BOTON_PRIMARIO} flex px-4`}>
              Cargar compra
            </LinkBoton>
            <LinkBoton prefetch={false} href="/stock/insumos/ajuste" className={`${BOTON_SECUNDARIO} flex px-4`}>
              Ajustar
            </LinkBoton>
          </div>
        }
      />

      {error && (
        <p role="alert" className="text-[16px] text-accent">
          {error}
        </p>
      )}

      {!error && filas.length === 0 && (
        <p className="text-[16px] text-text-muted">Todavía no cargaste ningún insumo.</p>
      )}

      {filas.length > 0 && <TablaInsumos filas={filas} />}

      <Link
        prefetch={false}
        href="/stock/insumos/nuevo"
        className="inline-flex min-h-11 w-fit items-center text-[15px] font-semibold text-text-muted underline decoration-[#d0cec8] underline-offset-4"
      >
        Nuevo insumo
      </Link>
    </div>
  );
}
