import Link from "next/link";

import { ParaProducir } from "@/components/stock/deposito/para-producir";
import { TablaBotellasPorPedido } from "@/components/stock/tabla-botellas-por-pedido";
import { BOTON_PRIMARIO, BOTON_SECUNDARIO } from "@/components/ui/boton";
import { EncabezadoPantalla } from "@/components/ui/encabezado-pantalla";
import { LinkBoton } from "@/components/ui/link-boton";
import { listarEnManosConNombres } from "@/lib/data/botellas-por-pedido";
import { obtenerDeposito } from "@/lib/data/stock";
import { alcancePorPresentacion, repartoPorTamano, totalBotellas } from "@/lib/dominio/botellas";
import { armarTablaPorPedido } from "@/lib/dominio/botellas-por-pedido";
import { leerFormasProveedor } from "@/lib/proveedor-servidor";
import { createClient } from "@/lib/supabase/server";

// Datos en vivo: nunca cachear el stock (debe reflejar el último movimiento).
export const dynamic = "force-dynamic";

/**
 * "Botellas": responde "¿cuántas tengo y dónde están?". El centro es una
 * tabla por tamaño × pedido (`lib/dominio/botellas-por-pedido.ts`): lo que
 * queda en el depósito de lo que llegó en cada pedido, y lo que tienen las
 * revendedoras (`v_stock_revendedor`, la misma suma que `/revendedores`), con
 * el detalle de quién tiene qué al tocar una celda. "Para producir" resume el
 * aceite y las etiquetas que quedan en el proveedor. Los costos y la plata
 * viven en Pedidos (`/stock/lotes`) y en Plata.
 */
export default async function StockPage() {
  const supabase = await createClient();

  const [{ stockRows, recetasRows, tanqueRows, stockPorLote, stockInsumos, enManos }, proveedor, quienTiene] =
    await Promise.all([obtenerDeposito(supabase), leerFormasProveedor(), listarEnManosConNombres(supabase)]);

  const totales = totalBotellas(stockRows, enManos ?? []);
  const presentaciones = repartoPorTamano(stockRows, enManos ?? []);

  // La tabla: los totales por tamaño son los de las vistas; el reparto por
  // pedido solo los abre en columnas (lo que no explica va a "Anteriores").
  const tabla = armarTablaPorPedido({
    presentaciones,
    porLote: stockPorLote.flatMap((f) =>
      f.lote_id && f.producto_id
        ? [{ loteId: f.lote_id, productoId: f.producto_id, fecha: f.fecha ?? "", quedan: f.quedan ?? 0, producido: f.producido ?? 0 }]
        : [],
    ),
    enManos: quienTiene.enManos,
    nombres: quienTiene.nombres,
  });
  const detalleRevendedoras = enManos !== null && quienTiene.error === null;

  // Cuánto aceite/etiquetas quedan en el proveedor y para cuántas botellas
  // alcanzan — un insumo en 0/desconocido significa que nunca se cargó una
  // compra, no que el stock realmente sea 0.
  const stockPorInsumo = new Map(stockInsumos.map((s) => [s.insumo_id ?? "", s.stock ?? 0]));
  const productos = stockRows.map((s) => ({ id: s.producto_id ?? "", presentacion_ml: s.presentacion_ml ?? 0 }));
  const recetas = recetasRows.map((r) => ({
    producto_id: r.producto_id,
    insumo_id: r.insumo_id,
    cantidad: r.cantidad,
    tipoInsumo: r.insumos?.tipo ?? null,
  }));
  const alcanceAceite = alcancePorPresentacion({ productos, recetas, stockPorInsumo, tipo: "materia_prima" });
  const alcanceEtiqueta = alcancePorPresentacion({ productos, recetas, stockPorInsumo, tipo: "etiqueta" });

  const etiquetasRestantes = stockInsumos
    .filter((s) => s.tipo === "etiqueta")
    .reduce((acc, s) => acc + (s.stock ?? 0), 0);

  // Tanque de aceite (v_tanque_aceite): litros restantes y su valor al costo
  // promedio de las compras. Sin tanque, se suma el stock de materia prima.
  const tanque = tanqueRows[0] ?? null;
  const aceiteLitros =
    tanque?.litros_restantes ??
    stockInsumos.filter((s) => s.tipo === "materia_prima").reduce((acc, s) => acc + (s.stock ?? 0), 0);
  const aceiteValorCentavos = tanque?.valor_restante_centavos ?? null;

  const resumen =
    enManos === null
      ? `${totales.deposito} en el depósito`
      : `${totales.total} en total · ${totales.deposito} en el depósito · ${totales.revendedoras} en revendedoras`;

  return (
    <div className="flex w-full min-w-0 flex-col gap-6 pb-8">
      <EncabezadoPantalla
        titulo="Botellas"
        pregunta={resumen}
        acciones={
          <div className="flex flex-wrap gap-2">
            <LinkBoton prefetch={false} href="/stock/lotes/nuevo" className={`${BOTON_PRIMARIO} flex px-4`}>
              + Nuevo pedido
            </LinkBoton>
            <LinkBoton prefetch={false} href="/stock/nuevo?tipo=egreso" className={`${BOTON_SECUNDARIO} flex px-4`}>
              − Sacar botellas
            </LinkBoton>
            <LinkBoton prefetch={false} href="/stock/movimientos" className={`${BOTON_SECUNDARIO} flex px-4`}>
              Movimientos
            </LinkBoton>
          </div>
        }
      />

      {quienTiene.error && <p className="text-[14px] text-text-muted">{quienTiene.error}</p>}
      <TablaBotellasPorPedido tabla={tabla} hayDetalleRevendedoras={detalleRevendedoras} />

      <ParaProducir
        proveedorEn={proveedor.en}
        aceiteLitros={aceiteLitros}
        alcanceAceite={alcanceAceite}
        aceiteValorCentavos={aceiteValorCentavos}
        etiquetasRestantes={etiquetasRestantes}
        alcanceEtiqueta={alcanceEtiqueta}
      />

      <Link
        prefetch={false}
        href="/stock/proveedor"
        className="inline-flex min-h-11 w-fit items-center text-[14px] text-text-muted underline decoration-[#d0cec8] underline-offset-4"
      >
        Cambiar nombre del proveedor
      </Link>
    </div>
  );
}
