-- corregir_entrega_revendedor.

-- ── Subir y bajar: ida y vuelta deja todo igual; precios y hora quedan ───
begin;
select t.lote('L1', 10, 20, 20);
create temp table e as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5), t.r('b500','L1',4)), 3) as id;
update movimientos_stock set created_at = now() - interval '3 days' where entrega_id is not null;
create temp table f as select t.foto() as foto;
create temp table i0 as select * from entrega_items;
create temp table m0 as select * from movimientos_stock where entrega_id is not null;
create temp table c as select t.item(id,'b250','L1') as i250, t.item(id,'b500','L1') as i500 from e;

select t.igual(t.corregir(id, jsonb_build_array(t.r('b250','L1',9, i250), t.r('b500','L1',4, i500)), null, null, 'admin2'),
  jsonb_build_object('entrega_id', id, 'sin_cambios', false), 'respuesta') from e, c;
select t.ok(t.stock('L1','b250') = 11 and t.en_poder('rev','b250') = 9, 'subió');
select t.ok((select count(*) from (select id, costo_ananja_unitario_centavos, precio_sugerido_centavos, costo_lote_unitario_centavos, costo_produccion_unitario_centavos from entrega_items
  except select id, costo_ananja_unitario_centavos, precio_sugerido_centavos, costo_lote_unitario_centavos, costo_produccion_unitario_centavos from i0) x) = 0, 'mismos ítems y precios');
select t.ok((select count(*) from (select id, vendedor_id, created_at, motivo from movimientos_stock where entrega_id is not null
  except select id, vendedor_id, created_at, motivo from m0) x) = 0, 'mismos movimientos, hora y autor');
select t.ok((select accion = 'corregida' and jsonb_array_length(items) = 2 and jsonb_array_length(items_despues) = 2
  and fecha_despues = fecha and borrada_por = t.id('admin2') from entregas_borradas), 'rastro');

select t.corregir(id, jsonb_build_array(t.r('b250','L1',5, i250), t.r('b500','L1',4, i500))) from e, c;
select t.igual(t.foto(), (select foto from f), 'ida y vuelta');
select t.ok((select count(*) from entregas_borradas) = 2, 'dos rastros');
rollback;

-- ── Subir sin botellas en el pedido ──────────────────────────────────────
begin;
select t.lote('L1', 10, 8, 0);
create temp table e as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5))) as id;
select t.error(t.q_corregir(id, jsonb_build_array(t.r('b250','L1',9, t.item(id,'b250','L1')))),
  'STOCK_LOTE_INSUFICIENTE',
  jsonb_build_object('lote_id', t.id('L1'), 'producto_id', t.id('b250'), 'disponible', 3)) from e;
rollback;

-- ── El pedido tiene pero el total no (otro pedido sobregirado) ───────────
begin;
select t.lote('L1', 10, 10, 0);
select t.lote('L2', 9, 2, 0);
create temp table e as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5))) as id;
select t.entrega('rev2', jsonb_build_array(t.r('b250','L2',5)), 0, 'entrega', null, true);
select t.error(t.q_corregir(id, jsonb_build_array(t.r('b250','L1',9, t.item(id,'b250','L1')))),
  'STOCK_INSUFICIENTE',
  jsonb_build_object('producto', 'Botella 250 ml', 'producto_id', t.id('b250'), 'disponible', 2)) from e;
-- Un renglón ya sobregirado que no sube no bloquea.
select t.como('admin');
create temp table e2 as select id from entregas_revendedor where vendedor_id = t.id('rev2');
select t.corregir(id, jsonb_build_array(t.r('b250','L2',4, t.item(id,'b250','L2')))) from e2;
rollback;

-- ── Bajar: lo vendido y lo devuelto ──────────────────────────────────────
begin;
select t.lote('L1', 10, 20, 0);
create temp table e as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',10)), 3) as id;
select t.venta('rev','b250',4,'L1');
select t.devolucion('rev', jsonb_build_array(t.r('b250','L1',3)));
select t.error(t.q_corregir(id, jsonb_build_array(t.r('b250','L1',3, t.item(id,'b250','L1')))),
  'CANTIDAD_MENOR_A_VENDIDA',
  jsonb_build_object('item_id', t.item(id,'b250','L1'), 'cantidad', 4, 'producto', 'Botella 250 ml', 'producto_id', t.id('b250'))) from e;
select t.error(t.q_corregir(id, jsonb_build_array(t.r('b250','L1',6, t.item(id,'b250','L1')))),
  'CANTIDAD_MENOR_A_COMPROMETIDA',
  jsonb_build_object('minimo', 7, 'item_id', t.item(id,'b250','L1'), 'producto', 'Botella 250 ml', 'producto_id', t.id('b250'), 'lote_id', t.id('L1'))) from e;
select t.corregir(id, jsonb_build_array(t.r('b250','L1',7, t.item(id,'b250','L1')))) from e;
select t.ok(t.en_poder('rev','b250') = 0 and t.stock('L1','b250') = 16, 'en el mínimo');
rollback;

-- ── Con ventas: no cambia tamaño ni pedido, ni se quita ──────────────────
begin;
select t.lote('L1', 10, 20, 20);
select t.lote('L2', 8, 20, 20, 2000);
create temp table e as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5), t.r('b500','L1',4)), 3) as id;
select t.venta('rev','b250',2,'L1');
create temp table c as select t.item(id,'b250','L1') as i250, t.item(id,'b500','L1') as i500 from e;
create temp table d as select jsonb_build_object('item_id', i250, 'cantidad', 2, 'producto', 'Botella 250 ml', 'producto_id', t.id('b250')) as det from c;
select t.error(t.q_corregir(id, jsonb_build_array(t.r('b250','L2',5, i250), t.r('b500','L1',4, i500))), 'ITEM_CON_VENTAS', det) from e, c, d;
select t.error(t.q_corregir(id, jsonb_build_array(t.r('b500','L2',5, i250), t.r('b500','L1',4, i500))), 'ITEM_CON_VENTAS', det) from e, c, d;
select t.error(t.q_corregir(id, jsonb_build_array(t.r('b500','L1',4, i500))), 'ITEM_CON_VENTAS', det) from e, c, d;
-- El otro renglón sí.
select t.corregir(id, jsonb_build_array(t.r('b250','L1',5, i250), t.r('b500','L2',4, i500))) from e, c;
rollback;

-- ── Cambiar pedido y tamaño sin ventas: precios del nuevo ────────────────
begin;
select t.lote('L1', 10, 20, 20);
select t.lote('L2', 8, 20, 20, 2000);
select t.lote('SIN', 6, 20, 0, 0);
create temp table e as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5)), 3) as id;
update movimientos_stock set created_at = now() - interval '3 days' where entrega_id is not null;
create temp table m0 as select * from movimientos_stock where entrega_id is not null;
create temp table f as select t.foto() as foto;
create temp table c as select t.item(id,'b250','L1') as i from e;

select t.error(t.q_corregir(id, jsonb_build_array(t.r('b250','SIN',5, i))), 'COSTO_FALTANTE',
  jsonb_build_object('lote_id', t.id('SIN'), 'producto_id', t.id('b250'))) from e, c;
select t.error(t.q_corregir(id, jsonb_build_array(t.r('b500','SIN',5, i))), 'LOTE_INVALIDO') from e, c;
select t.error(t.q_corregir(id, jsonb_build_array(t.r('b250', null,5, i))), 'LOTE_INVALIDO') from e, c;
select t.error(t.q_corregir(id, jsonb_build_array(t.r('b250','L2',25, i))), 'STOCK_LOTE_INSUFICIENTE',
  jsonb_build_object('lote_id', t.id('L2'), 'producto_id', t.id('b250'), 'disponible', 20)) from e, c;

select t.corregir(id, jsonb_build_array(t.r('b500','L2',3, i))) from e, c;
select t.ok(t.stock('L1','b250') = 20 and t.stock('L2','b500') = 17
  and t.en_poder('rev','b250') = 0 and t.en_poder('rev','b500') = 3, 'volvió lo viejo, salió lo nuevo');
select t.ok((select i.costo_ananja_unitario_centavos = d.costo_ananja_centavos
    and i.precio_sugerido_centavos = d.precio_minorista_sugerido_centavos
    and i.costo_lote_unitario_centavos = d.costo_ananja_centavos
    and i.costo_produccion_unitario_centavos = d.costo_unitario_centavos
  from entrega_items i join v_costo_lote_vigente d using (lote_id, producto_id)), 'precios y costos del pedido nuevo');
select t.ok((select count(*) = 1 and bool_and(m.id = m0.id and m.created_at = m0.created_at
    and m.vendedor_id = m0.vendedor_id and m.producto_id = t.id('b500') and m.lote_id = t.id('L2') and m.cantidad = 3)
  from movimientos_stock m, m0 where m.entrega_id is not null), 'el movimiento se actualiza');
select t.ok((select count(*) from movimientos_stock_borrados) = 0, 'nada archivado');

select t.corregir(id, jsonb_build_array(t.r('b250','L1',5, t.item(id,'b500','L2')))) from e;
select t.igual(t.foto(), (select foto from f), 'ida y vuelta cambiando de pedido');
rollback;

-- ── Intercambiar dos renglones (índice único) ────────────────────────────
begin;
select t.lote('L1', 10, 20, 0);
select t.lote('L2', 8, 20, 0, 2000);
create temp table e as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5), t.r('b250','L2',2))) as id;
create temp table c as select t.item(id,'b250','L1') as a, t.item(id,'b250','L2') as b from e;
select t.corregir(id, jsonb_build_array(t.r('b250','L2',5, a), t.r('b250','L1',2, b))) from e, c;
select t.ok(t.stock('L1','b250') = 18 and t.stock('L2','b250') = 15, 'intercambiados');
rollback;

-- ── Quitar un renglón ────────────────────────────────────────────────────
begin;
select t.lote('L1', 10, 20, 20);
create temp table e as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5), t.r('b500','L1',4))) as id;
select t.corregir(id, jsonb_build_array(t.r('b250','L1',5, t.item(id,'b250','L1')))) from e;
select t.ok(t.stock('L1','b500') = 20 and t.en_poder('rev','b500') = 0, 'volvió al depósito');
select t.ok((select count(*) = 1 and bool_and(producto_id = t.id('b500') and cantidad = 4) from movimientos_stock_borrados), 'movimiento archivado');
select t.error(t.q_corregir(id, '[]'::jsonb), 'SIN_ITEMS') from e;
rollback;

-- ── Quitar o cambiar un renglón que sin él no cierra por lo devuelto ─────
begin;
select t.lote('L1', 10, 20, 20);
select t.lote('L2', 8, 20, 20, 2000);
create temp table e as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5), t.r('b500','L1',4)), 3) as id;
select t.devolucion('rev', jsonb_build_array(t.r('b250','L1',2)));
create temp table c as select t.item(id,'b250','L1') as i250, t.item(id,'b500','L1') as i500 from e;
create temp table d as select jsonb_build_object('origen', 'manual', 'producto', 'Botella 250 ml', 'producto_id', t.id('b250'), 'lote_id', t.id('L1')) as det;
select t.error(t.q_corregir(id, jsonb_build_array(t.r('b500','L1',4, i500))), 'ENTREGA_CON_DEVOLUCIONES', det) from e, c, d;
select t.error(t.q_corregir(id, jsonb_build_array(t.r('b250','L2',5, i250), t.r('b500','L1',4, i500))), 'ENTREGA_CON_DEVOLUCIONES', det) from e, c, d;
rollback;

-- ── Quitar X y pasar Y a X con X en 0 en el depósito ─────────────────────
begin;
select t.lote('X', 10, 5, 0);
select t.lote('Y', 8, 20, 0, 2000);
create temp table e as select t.entrega('rev', jsonb_build_array(t.r('b250','X',5), t.r('b250','Y',3))) as id;
select t.ok(t.stock('X','b250') = 0, 'X en cero');
create temp table c as select t.item(id,'b250','Y') as y from e;
select t.corregir(id, jsonb_build_array(t.r('b250','X',5, y))) from e, c;
select t.ok(t.stock('X','b250') = 0 and t.stock('Y','b250') = 20, 'neto de X en cero: permitido');
rollback;

-- ── Fecha ────────────────────────────────────────────────────────────────
begin;
select t.lote('L1', 20, 20, 0);
create temp table e as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5)), 9) as id;
select t.venta('rev','b250',2,'L1', 4);
create temp table c as select jsonb_build_array(t.r('b250','L1',5, t.item(id,'b250','L1'))) as items from e;
create temp table v0 as select * from ventas_revendedor;
select t.error(t.q_corregir(id, items, t.hoy() - 3), 'FECHA_POSTERIOR_A_VENTA',
  jsonb_build_object('fecha', t.hoy() - 4)) from e, c;
select t.error(t.q_corregir(id, items, t.hoy() + 1), 'FECHA_FUTURA') from e, c;
select t.como('admin');
select t.error(format('select corregir_entrega_revendedor(%L, null, %L, %L)', id, items, t.antes(id)), 'FECHA_INVALIDA') from e, c;
select t.corregir(id, items, t.hoy() - 4) from e, c;          -- el mismo día que la venta: sí
select t.corregir(id, items, t.hoy() - 15) from e, c;
select t.ok((select fecha from entregas_revendedor) = t.hoy() - 15, 'fecha nueva');
select t.ok((select count(*) from (select * from ventas_revendedor except select * from v0) x) = 0, 'las ventas no se mueven');
rollback;

-- ── Fechas anteriores a 2020 ─────────────────────────────────────────────
begin;
select t.lote('L1', 10, 20, 0);
create temp table e as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5))) as id;
create temp table c as select jsonb_build_array(t.r('b250','L1',5, t.item(id,'b250','L1'))) as items from e;
select t.error(t.q_corregir(id, items, date '2019-12-31'), 'FECHA_INVALIDA') from e, c;
select t.error(t.q_corregir(id, items, date '0202-05-01'), 'FECHA_INVALIDA') from e, c;
select t.error(t.q_corregir(id, items, '-infinity'::date), 'FECHA_INVALIDA') from e, c;
select t.corregir(id, items, date '2020-01-01') from e, c;
select t.ok((select fecha from entregas_revendedor) = date '2020-01-01', 'el primer día aceptado');
-- Una entrega que ya tenía una fecha anterior: se corrige si no se la cambia.
update entregas_revendedor set fecha = date '2019-05-05';
create temp table c2 as select jsonb_build_array(t.r('b250','L1',6, t.item(id,'b250','L1'))) as items from e;
select t.error(t.q_corregir(id, items, date '2019-05-06'), 'FECHA_INVALIDA') from e, c2;
select t.corregir(id, items) from e, c2;
select t.ok((select fecha = date '2019-05-05' from entregas_revendedor) and t.en_poder('rev','b250') = 6,
  'corregida sin tocar la fecha vieja');
rollback;

-- ── Devolución, reintentos y cambios de otro admin ───────────────────────
begin;
select t.lote('L1', 10, 20, 0);
select t.lote('L2', 8, 20, 0, 2000);
create temp table e as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5))) as id;
create temp table d as select t.devolucion('rev', jsonb_build_array(t.r('b250','L1',1))) as id;
select t.error(t.q_corregir(id, jsonb_build_array(t.r('b250','L1',2, t.item(id,'b250','L1')))), 'SOLO_ENTREGAS') from d;
select t.eliminar(id) from d;

create temp table c as select t.item(id,'b250','L1') as i, t.antes(id) as antes from e;
create temp table p as select jsonb_build_array(t.r('b250','L2',5, i)) as items from c;
select t.corregir(id, items, null, antes) from e, p, c;
-- Mismo envío otra vez (con el `p_antes` viejo y el ítem que ya no existe).
select t.igual(t.corregir(id, items, null, antes), jsonb_build_object('entrega_id', id, 'sin_cambios', true), 'reintento') from e, p, c;
select t.ok((select count(*) from entregas_borradas where accion = 'corregida') = 1, 'el reintento no escribe');
-- Otro formulario abierto antes del cambio.
select t.error(t.q_corregir(id, jsonb_build_array(t.r('b250','L1',7, i)), null, antes), 'ENTREGA_CAMBIO') from e, c;
select t.error(t.q_corregir(id, jsonb_build_array(t.r('b250','L2',7, gen_random_uuid()))), 'ITEM_DESCONOCIDO') from e;
select t.error(t.q_corregir(id, jsonb_build_array(t.r('b250','L2',7))), 'ITEM_DESCONOCIDO') from e;
select t.error(t.q_corregir(id, jsonb_build_array(t.r('b250','L2',3, t.item(id,'b250','L2')), t.r('b250','L1',1, t.item(id,'b250','L2')))), 'ITEM_DUPLICADO') from e;
select t.error(t.q_corregir(id, jsonb_build_array(t.r('b250','L2',3, t.item(id,'b250','L2')), t.r('b250','L2',1, gen_random_uuid()))), 'ITEM_DUPLICADO') from e;
select t.error(t.q_corregir(id, jsonb_build_array(t.r('b250','L2',0, t.item(id,'b250','L2')))), 'SIN_ITEMS') from e;
select t.error(t.q_corregir(id, jsonb_build_array(t.r('b250','L2',3, t.item(id,'b250','L2')) || '{"cantidad": 1.5}')), 'SIN_ITEMS') from e;
select t.error(t.q_corregir(gen_random_uuid(), items), 'ENTREGA_NO_ENCONTRADA') from p;
select t.eliminar(id) from e;
select t.error(t.q_corregir(id, items), 'ENTREGA_NO_ENCONTRADA') from e, p;
rollback;

-- ── Ítems y movimientos que no coinciden ─────────────────────────────────
begin;
select t.lote('L1', 10, 20, 0);
create temp table e as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5))) as id;
update movimientos_stock set cantidad = 4 where entrega_id is not null;
select t.error(t.q_corregir(id, jsonb_build_array(t.r('b250','L1',6, t.item(id,'b250','L1')))), 'ENTREGA_INCONSISTENTE') from e;
rollback;

-- ── Persona dada de baja: bajar sí, subir no ─────────────────────────────
begin;
select t.lote('L1', 10, 20, 0);
create temp table e as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5))) as id;
update vendedores set activo = false where id = t.id('rev');
select t.error(t.q_corregir(id, jsonb_build_array(t.r('b250','L1',6, t.item(id,'b250','L1')))), 'REVENDEDOR_INVALIDO') from e;
select t.corregir(id, jsonb_build_array(t.r('b250','L1',4, t.item(id,'b250','L1')))) from e;
rollback;

-- ── Feria abierta y pendiente: se corrige como cualquiera ────────────────
begin;
select t.lote('L1', 10, 20, 0);
select t.feria('F1');
create temp table ef as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5)), 1, 'entrega', t.id('F1')) as id;
select t.corregir(id, jsonb_build_array(t.r('b250','L1',6, t.item(id,'b250','L1')))) from ef;
select t.ok((select feria_id = t.id('F1') from entregas_revendedor) and t.en_poder('rev','b250') = 6, 'sigue en la feria');
rollback;
