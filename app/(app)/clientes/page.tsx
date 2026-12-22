
import { ClientesList } from "@/components/clientes-list";
import { BOTON_SECUNDARIO } from "@/components/ui/boton";
import { EncabezadoPantalla } from "@/components/ui/encabezado-pantalla";
import { armarFilasClientes } from "@/lib/dominio/clientes";
import {
  listarClientesActivos,
  listarComprobantesConCliente,
  listarDeudaClientes,
} from "@/lib/data/clientes";
import { hoyISO } from "@/lib/fechas";
import { createClient } from "@/lib/supabase/server";
import { LinkBoton } from "@/components/ui/link-boton";

export const dynamic = "force-dynamic";

/**
 * Listado de clientes activos (US7). El total comprado histórico y la
 * fecha de última compra se calculan acá agregando `comprobantes` por
 * `cliente_id`, igual que antes de la venta a crédito. La deuda por
 * cliente sale de `v_deuda_cliente` (vista, sin N+1 — Task 3): deudores
 * primero (deuda descendente), después alfabético (US Ventas a crédito,
 * decisión 4 del spec). El historial completo de compras sigue disponible
 * en el detalle del cliente.
 */
export default async function ClientesPage() {
  const supabase = await createClient();

  const [clientes, comprobantes, deudas] = await Promise.all([
    listarClientesActivos(supabase),
    listarComprobantesConCliente(supabase),
    listarDeudaClientes(supabase),
  ]);

  const rows = armarFilasClientes(
    clientes.data,
    comprobantes.error ? null : comprobantes.data,
    deudas.error ? null : deudas.data,
  );
  const avisos = [clientes.error, comprobantes.error, deudas.error].filter(Boolean);

  return (
    <div className="flex flex-col gap-6 pb-8">
      <EncabezadoPantalla
        titulo="Clientes"
        pregunta="¿Quién nos compra y quién debe?"
        acciones={
          <LinkBoton prefetch={false} href="/clientes/nuevo" className={`${BOTON_SECUNDARIO} flex px-4`}>
            + Nuevo cliente
          </LinkBoton>
        }
      />

      {avisos.length > 0 && (
        <div role="alert" className="flex flex-col gap-1 text-[16px] text-accent">
          {avisos.map((aviso) => (
            <p key={aviso}>{aviso}</p>
          ))}
        </div>
      )}

      {!clientes.error && <ClientesList clientes={rows} hoy={hoyISO()} />}
    </div>
  );
}
