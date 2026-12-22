-- actualizar_comprobante (0097): editada por OTRO admin, la venta conserva
-- vendedor, hora y autor de los movimientos, plata en mano y foto de costo.
-- Contra las funciones viejas (HASTA=0096) falla: imprime qué se perdió.

begin;
select t.lote('L1', 10, 20, 20);
select t.lote('L2', 8, 20, 20, 2000);
select t.como('admin');
create temp table v as select (crear_comprobante(
  1000000, 'efectivo', null, t.hoy() - 3, null, 'no_intentado', null,
  jsonb_build_array(jsonb_build_object('producto_id', t.id('b250'), 'cantidad', 2, 'lote_id', t.id('L1')),
                    jsonb_build_object('producto_id', t.id('b500'), 'cantidad', 1, 'lote_id', t.id('L1')))
)->>'comprobante_id')::uuid as id;
update movimientos_stock set created_at = now() - interval '3 days' where comprobante_id is not null;
update comprobantes set created_at = now() - interval '3 days';
-- Cambia el costo del pedido después de la venta.
update lote_costos set total_centavos = total_centavos * 3 where lote_id = t.id('L1');

create temp table antes as select
  (select vendedor_id from comprobantes) as vendedor,
  (select jsonb_agg(distinct jsonb_build_array(vendedor_id, created_at)) from movimientos_stock where comprobante_id is not null) as movs,
  (select jsonb_agg(jsonb_build_array(producto_id, costo_lote_unitario_centavos, costo_produccion_unitario_centavos) order by producto_id) from comprobante_items) as fotos,
  t.foto() as foto;
select t.ok((select fotos->0->1 from antes) <> 'null'::jsonb, 'la venta tiene foto de costo');

-- Editar sin cambiar nada, como otro admin.
select t.como('admin2');
select actualizar_comprobante(id, 1000000, 'efectivo', null, t.hoy() - 3, null, 'no_intentado', null,
  jsonb_build_array(jsonb_build_object('producto_id', t.id('b250'), 'cantidad', 2, 'lote_id', t.id('L1')),
                    jsonb_build_object('producto_id', t.id('b500'), 'cantidad', 1, 'lote_id', t.id('L1')))) from v;

create temp table despues as select
  (select vendedor_id from comprobantes) as vendedor,
  (select jsonb_agg(distinct jsonb_build_array(vendedor_id, created_at)) from movimientos_stock where comprobante_id is not null) as movs,
  (select jsonb_agg(jsonb_build_array(producto_id, costo_lote_unitario_centavos, costo_produccion_unitario_centavos) order by producto_id) from comprobante_items) as fotos,
  t.foto() as foto;

\echo mismo_vendedor | mismos_movimientos | misma_foto_de_costo | misma_plata_en_mano | todo_igual
\o
\pset tuples_only on
select a.vendedor = d.vendedor, a.movs = d.movs, a.fotos = d.fotos,
  a.foto->'plata' = d.foto->'plata', a.foto = d.foto
from antes a, despues d;
\pset tuples_only off
\o /dev/null

select t.igual(to_jsonb(d.vendedor), to_jsonb(a.vendedor), 'vendedor') from antes a, despues d;
select t.igual(d.movs, a.movs, 'autor y hora de los movimientos') from antes a, despues d;
select t.igual(d.fotos, a.fotos, 'foto de costo') from antes a, despues d;
select t.igual(d.foto, a.foto, 'stock, ganancia y plata en mano') from antes a, despues d;

-- Cambiando cantidad y pedido, y agregando un producto.
select actualizar_comprobante(id, 1500000, 'efectivo', null, t.hoy() - 3, null, 'no_intentado', null,
  jsonb_build_array(jsonb_build_object('producto_id', t.id('b250'), 'cantidad', 5, 'lote_id', t.id('L1')),
                    jsonb_build_object('producto_id', t.id('b500'), 'cantidad', 1, 'lote_id', t.id('L2'))), false, null, 1500000) from v;
select t.ok((select vendedor_id = t.id('admin') and monto_centavos = 1500000 from comprobantes), 'sigue el vendedor');
select t.ok((select count(*) = 2 and bool_and(vendedor_id = t.id('admin') and created_at = now() - interval '3 days')
  from movimientos_stock where comprobante_id is not null), 'cambiar de pedido conserva hora y autor');
select t.ok((select costo_lote_unitario_centavos = (select (fotos->0->1)::bigint from antes where fotos->0->>0 = t.id('b250')::text
    union all select (fotos->1->1)::bigint from antes where fotos->1->>0 = t.id('b250')::text)
  from comprobante_items where producto_id = t.id('b250')), 'el ítem que sigue conserva su costo');
select t.ok((select i.costo_lote_unitario_centavos = d.costo_ananja_centavos
  from comprobante_items i join v_costo_lote_vigente d using (lote_id, producto_id)
  where i.producto_id = t.id('b500')), 'el pedido nuevo toma su costo');

-- Producto nuevo en la venta: vendedor y fecha de carga de la venta.
select actualizar_comprobante(id, 1500000, 'efectivo', null, t.hoy() - 3, null, 'no_intentado', null,
  jsonb_build_array(jsonb_build_object('producto_id', t.id('b250'), 'cantidad', 5, 'lote_id', t.id('L1')))) from v;
select actualizar_comprobante(id, 1500000, 'efectivo', null, t.hoy() - 3, null, 'no_intentado', null,
  jsonb_build_array(jsonb_build_object('producto_id', t.id('b250'), 'cantidad', 5, 'lote_id', t.id('L1')),
                    jsonb_build_object('producto_id', t.id('b500'), 'cantidad', 1, 'lote_id', t.id('L1')))) from v;
select t.ok((select count(*) = 2 and bool_and(m.vendedor_id = c.vendedor_id and m.created_at = c.created_at)
  from movimientos_stock m join comprobantes c on c.id = m.comprobante_id), 'producto agregado');

-- Los errores siguen iguales.
select t.error(format('select actualizar_comprobante(%L, 0, ''efectivo'', null, null)', id), 'MONTO_INVALIDO') from v;
select t.error(format('select actualizar_comprobante(%L, 1, ''efectivo'', null, null, null, ''no_intentado'', null, %L)',
  gen_random_uuid(), '[{"producto_id":"00000000-0000-0000-0000-000000000000","cantidad":1}]'), 'COMPROBANTE_NO_ENCONTRADO');
select t.como('rev');
select t.error(format('select actualizar_comprobante(%L, 1, ''efectivo'', null, null)', id), 'NO_AUTORIZADO') from v;
rollback;
