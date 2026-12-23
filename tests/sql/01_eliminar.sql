-- eliminar_entrega_revendedor: entregas y devoluciones.

-- ── Sin ventas ni devoluciones: queda todo como antes de cargarla ─────────
begin;
select t.lote('L1', 10, 20, 20);
create temp table f as select t.foto() as foto;
create temp table e as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5), t.r('b500','L1',4))) as id;
select t.ok(t.stock('L1','b250') = 15 and t.en_poder('rev','b250') = 5, 'foto antes de eliminar');
select t.igual(t.eliminar(id), jsonb_build_object('entrega_id', id, 'ya_estaba', false), 'respuesta') from e;
select t.igual(t.foto(), (select foto from f), 'crear y eliminar deja todo igual');
select t.ok(not exists (select 1 from entregas_revendedor) and not exists (select 1 from entrega_items)
  and not exists (select 1 from movimientos_stock where entrega_id is not null), 'sin filas');
select t.ok(count(*) = 1 and bool_and(accion = 'eliminada' and tipo = 'entrega' and items_despues is null
  and jsonb_array_length(items) = 2 and borrada_por = t.id('admin')
  and items->0 ?& array['item_id','producto_id','lote_id','cantidad','costo_ananja_unitario_centavos',
    'precio_sugerido_centavos','costo_lote_unitario_centavos','costo_produccion_unitario_centavos']), 'archivo')
  from entregas_borradas;
select t.ok(count(*) = 2 and bool_and(borrado_por = t.id('admin') and tipo = 'egreso'), 'movimientos archivados')
  from movimientos_stock_borrados;
-- Reintento (doble toque).
select t.igual(t.eliminar(id), jsonb_build_object('entrega_id', id, 'ya_estaba', true), 'segunda vez') from e;
select t.ok((select count(*) from entregas_borradas) = 1, 'el reintento no escribe');
select t.error(t.q_eliminar(gen_random_uuid()), 'ENTREGA_NO_ENCONTRADA');
rollback;

-- ── Renglón sin pedido ────────────────────────────────────────────────────
begin;
select t.lote('L1', 10, 20, 0);
create temp table f as select t.foto() as foto;
create temp table e as select t.entrega('rev', jsonb_build_array(t.r('b250', null, 3))) as id;
select t.eliminar(id) from e;
select t.igual(t.foto(), (select foto from f), 'sin pedido: todo igual');
rollback;

-- ── Con ventas ────────────────────────────────────────────────────────────
begin;
select t.lote('L1', 10, 20, 20);
create temp table e as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5), t.r('b500','L1',4)), 3) as id;
select t.venta('rev','b250',2,'L1');
select t.error(t.q_eliminar(id), 'ENTREGA_CON_VENTAS',
  jsonb_build_object('cantidad', 2, 'producto', 'Botella 250 ml', 'producto_id', t.id('b250'))) from e;
rollback;

-- ── Ventas que salieron del cierre de una feria ──────────────────────────
begin;
select t.lote('L1', 10, 20, 0);
create temp table e as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',3)), 5) as id;
select t.feria('F1');
create temp table ef as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',3)), 1, 'entrega', t.id('F1')) as id;
-- El cierre vende 3. Desde la 0104 salen de la entrega de la feria; antes salían
-- de la más vieja (la común), y ese dato viejo es el que se prueba acá.
select t.cerrar_parte('F1','rev','b250', 0);
update ventas_revendedor set entrega_item_id = t.item((select id from e),'b250','L1');
select t.ok((select count(*) from ventas_revendedor v join entrega_items i on i.id = v.entrega_item_id, e
  where i.entrega_id = e.id and v.feria_id is not null) = 1, 'venta de feria en la entrega común');
select t.error(t.q_eliminar(id), 'ENTREGA_CON_VENTAS_DE_FERIA',
  jsonb_build_object('cantidad', 3, 'producto', 'Botella 250 ml', 'producto_id', t.id('b250'))) from e;
select t.error(t.q_corregir(id, jsonb_build_array(t.r('b250','L1',2, t.item(id,'b250','L1')))),
  'ENTREGA_CON_VENTAS_DE_FERIA',
  jsonb_build_object('item_id', t.item(id,'b250','L1'), 'cantidad', 3, 'producto', 'Botella 250 ml', 'producto_id', t.id('b250'))) from e;
-- La entrega de la feria, con su parte ya cerrada.
select t.error(t.q_eliminar(id), 'PARTICIPACION_CERRADA') from ef;
select t.error(t.q_corregir(id, jsonb_build_array(t.r('b250','L1',2, t.item(id,'b250','L1')))), 'PARTICIPACION_CERRADA') from ef;
rollback;

-- ── Devoluciones que sin la entrega no cierran: los tres orígenes ────────
begin;
select t.lote('L1', 10, 20, 0);
create temp table e as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5)), 3) as id;
select t.devolucion('rev', jsonb_build_array(t.r('b250','L1',2)));
select t.error(t.q_eliminar(id), 'ENTREGA_CON_DEVOLUCIONES',
  jsonb_build_object('origen', 'manual', 'producto', 'Botella 250 ml', 'producto_id', t.id('b250'), 'lote_id', t.id('L1'))) from e;
rollback;

begin;
select t.lote('L1', 10, 20, 0);
select t.feria('F1');
create temp table ef as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5)), 1, 'entrega', t.id('F1')) as id;
create temp table e as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',1)), 0) as id;
-- El cierre devuelve 5 y vende 0 de la feria; reabre la carga de una entrega común.
select t.cerrar_parte('F1','rev','b250', 5);
select t.devolucion('rev', jsonb_build_array(t.r('b250','L1',1)));
-- Hay una manual y una de feria: manda la de feria.
select t.error(t.q_eliminar(id), 'ENTREGA_CON_DEVOLUCIONES',
  jsonb_build_object('origen', 'feria', 'producto', 'Botella 250 ml', 'producto_id', t.id('b250'), 'lote_id', t.id('L1'))) from e;
rollback;

-- ── Con dos entregas de 3 y una devolución de 3, sale cualquiera ─────────
begin;
select t.lote('L1', 10, 20, 0);
create temp table e1 as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',3)), 3) as id;
create temp table e2 as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',3)), 2) as id;
select t.devolucion('rev', jsonb_build_array(t.r('b250','L1',3)));
savepoint s;
select t.eliminar(id) from e1;
select t.ok(t.en_poder('rev','b250') = 0, 'saldo en cero sin la primera');
rollback to s;
select t.eliminar(id) from e2;
select t.ok(t.en_poder('rev','b250') = 0, 'saldo en cero sin la segunda');
rollback;

-- ── Regla de saldo con ventas y devolución en el mismo pedido ────────────
begin;
select t.lote('L1', 10, 20, 0);
create temp table e1 as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',3)), 3) as id;
create temp table e2 as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',3)), 2) as id;
select t.venta('rev','b250',2,'L1');        -- atada a e1
select t.devolucion('rev', jsonb_build_array(t.r('b250','L1',2)));
select t.error(t.q_eliminar(id), 'ENTREGA_CON_VENTAS') from e1;
-- e2 (3): saldo 6-2-2 = 2; sin e2 queda -1.
select t.error(t.q_eliminar(id), 'ENTREGA_CON_DEVOLUCIONES') from e2;
rollback;

-- ── Devolución a mano, con las botellas todavía en el depósito ───────────
begin;
select t.lote('L1', 10, 20, 0);
select t.entrega('rev', jsonb_build_array(t.r('b250','L1',8)), 3);
create temp table f as select t.foto() as foto;
create temp table d as select t.devolucion('rev', jsonb_build_array(t.r('b250','L1',5))) as id;
select t.ok(t.stock('L1','b250') = 17 and t.en_poder('rev','b250') = 3, 'con la devolución');
select t.eliminar(id) from d;
select t.igual(t.foto(), (select foto from f), 'devolver y eliminar deja todo igual');
select t.ok((select tipo from entregas_borradas) = 'devolucion'
  and (select tipo from movimientos_stock_borrados) = 'ingreso', 'archivo de la devolución');
rollback;

-- ── Devolución cuyas botellas ya salieron del depósito ───────────────────
begin;
select t.lote('L1', 10, 10, 0);
select t.entrega('rev', jsonb_build_array(t.r('b250','L1',8)), 3);
create temp table d as select t.devolucion('rev', jsonb_build_array(t.r('b250','L1',5))) as id;
select t.entrega('rev2', jsonb_build_array(t.r('b250','L1',4)));
select t.error(t.q_eliminar(id), 'DEPOSITO_SIN_BOTELLAS',
  jsonb_build_object('disponible', 3, 'producto', 'Botella 250 ml', 'producto_id', t.id('b250'), 'lote_id', t.id('L1'))) from d;
rollback;

-- ── Devolución de dos pedidos: el chequeo por pedido ─────────────────────
-- El total del depósito alcanza de sobra; lo que falta es en L1.
begin;
select t.lote('L1', 10, 10, 0);
select t.lote('L2', 9, 20, 0);
select t.entrega('rev', jsonb_build_array(t.r('b250','L1',8), t.r('b250','L2',4)), 3);
create temp table d as select t.devolucion('rev', jsonb_build_array(t.r('b250','L1',5), t.r('b250','L2',2))) as id;
select t.entrega('rev2', jsonb_build_array(t.r('b250','L1',4)));
select t.ok(t.stock('L1','b250') = 3 and t.stock('L2','b250') = 18, 'falta solo en L1');
select t.error(t.q_eliminar(id), 'DEPOSITO_SIN_BOTELLAS',
  jsonb_build_object('disponible', 3, 'producto', 'Botella 250 ml', 'producto_id', t.id('b250'), 'lote_id', t.id('L1'))) from d;
rollback;

-- ── Devolución de dos pedidos: el chequeo del total ──────────────────────
-- Cada pedido tiene lo suyo, pero otro sobregirado deja el total en 4 y la
-- devolución son 6.
begin;
select t.lote('L1', 10, 10, 0);
select t.lote('L2', 9, 10, 0);
select t.lote('L3', 8, 2, 0);
select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5), t.r('b250','L2',5)), 3);
create temp table d as select t.devolucion('rev', jsonb_build_array(t.r('b250','L1',3), t.r('b250','L2',3))) as id;
select t.entrega('rev2', jsonb_build_array(t.r('b250','L3',14)), 0, 'entrega', null, true);
select t.ok(t.stock('L1','b250') = 8 and t.stock('L2','b250') = 8, 'por pedido alcanza');
select t.error(t.q_eliminar(id), 'DEPOSITO_SIN_BOTELLAS') from d;
rollback;

-- ── Lo automático: se corrige desde la venta ─────────────────────────────
begin;
select t.lote('L1', 10, 20, 0);
select t.como('admin');
update vendedores set toma_directo = true where id = t.id('rev');
select t.venta('rev','b250',2,'L1');
create temp table a as select id from entregas_revendedor where automatica and tipo = 'entrega';
select t.error(t.q_eliminar(id), 'ENTREGA_AUTOMATICA') from a;
select t.error(t.q_corregir(id, jsonb_build_array(t.r('b250','L1',1, t.item(id,'b250','L1')))), 'ENTREGA_AUTOMATICA') from a;
select t.como('admin');
select public.eliminar_venta_revendedor(id) from ventas_revendedor;
select t.error(t.q_eliminar(id), 'ENTREGA_AUTOMATICA') from entregas_revendedor where tipo = 'devolucion';
rollback;

-- ── Agarra directo + entrega a mano del mismo pedido ─────────────────────
-- Borrar la venta y volver a cargarla: la venta nueva cae (FIFO) en la entrega
-- automática vieja o en la manual según las fechas; acá la manual es posterior.
begin;
select t.lote('L1', 10, 20, 0);
update vendedores set toma_directo = true where id = t.id('rev');
select t.venta('rev','b250',3,'L1', 5);                      -- toma 3 del depósito
create temp table m as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',3)), 2) as id;
select t.como('admin');
select public.eliminar_venta_revendedor(id) from ventas_revendedor;   -- devolución automática de 3
select t.venta('rev','b250',3,'L1', 0);                      -- ahora cae en la automática vieja
select t.ok((select count(*) from ventas_revendedor v join entrega_items i on i.id = v.entrega_item_id, m
  where i.entrega_id = m.id) = 0, 'la venta no quedó en la manual');
select t.error(t.q_eliminar(id), 'ENTREGA_CON_DEVOLUCIONES',
  jsonb_build_object('origen', 'automatica', 'producto', 'Botella 250 ml', 'producto_id', t.id('b250'), 'lote_id', t.id('L1'))) from m;
rollback;

-- ── Feria ────────────────────────────────────────────────────────────────
begin;
select t.lote('L1', 10, 20, 0);
select t.feria('F1');
create temp table f as select t.foto() as foto;
create temp table ef as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5)), 1, 'entrega', t.id('F1')) as id;
select t.eliminar(id) from ef;                                -- abierta y pendiente: sí
select t.igual(t.foto(), (select foto from f), 'feria abierta: todo igual');
rollback;

begin;
select t.lote('L1', 10, 20, 0);
select t.feria('F1');
create temp table ef as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5)), 1, 'entrega', t.id('F1')) as id;
select t.cerrar_parte('F1','rev','b250', 5);
create temp table d as select id from entregas_revendedor where tipo = 'devolucion';
select t.error(t.q_eliminar(id), 'DEVOLUCION_DE_FERIA') from d;
select t.error(t.q_corregir(id, jsonb_build_array(t.r('b250','L1',1, t.item(id,'b250','L1')))), 'DEVOLUCION_DE_FERIA') from d;
select t.como('admin');
select public.feria_cerrar(t.id('F1'));
select t.error(t.q_eliminar(id), 'FERIA_CERRADA') from ef;
select t.error(t.q_corregir(id, jsonb_build_array(t.r('b250','L1',1, t.item(id,'b250','L1')))), 'FERIA_CERRADA') from ef;
rollback;

-- ── Persona dada de baja: eliminar sigue permitido ───────────────────────
begin;
select t.lote('L1', 10, 20, 0);
create temp table e as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5))) as id;
update vendedores set activo = false where id = t.id('rev');
select t.eliminar(id) from e;
select t.ok(t.stock('L1','b250') = 20, 'volvieron al depósito');
rollback;
