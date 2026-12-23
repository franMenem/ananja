-- 0104: cambiar lo que se le cobra por lo que llevó a una feria
-- (`feria_cambiar_precio`) y que el cierre use las botellas de esa feria.

create function t.antes_precio(p_feria text, p_persona text) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'item_id', i.id, 'costo_centavos', i.costo_ananja_unitario_centavos, 'cantidad', i.cantidad,
    'vendidas', coalesce((select sum(cantidad) from ventas_revendedor v where v.entrega_item_id = i.id), 0))), '[]')
  from entregas_revendedor e join entrega_items i on i.entrega_id = e.id
  where e.feria_id = t.id(p_feria) and e.vendedor_id = t.id(p_persona) and e.tipo = 'entrega'
$$;

create function t.p(p_producto text, p_precio bigint) returns jsonb language sql stable as
$$ select jsonb_build_object('producto_id', t.id(p_producto), 'precio_centavos', p_precio) $$;

create function t.precio(p_feria text, p_persona text, p_precios jsonb, p_antes jsonb default null,
  p_como text default 'admin') returns jsonb language plpgsql as $$
declare v_antes jsonb := coalesce(p_antes, t.antes_precio(p_feria, p_persona));
begin
  perform t.como(p_como);
  return feria_cambiar_precio(t.id(p_feria), t.id(p_persona), p_precios, v_antes)::jsonb;
end $$;

create function t.q_precio(p_feria text, p_persona text, p_precios jsonb, p_antes jsonb default null,
  p_como text default 'admin') returns text language sql as
$$ select format('select t.precio(%L, %L, %L::jsonb, %L::jsonb, %L)', p_feria, p_persona, p_precios, p_antes, p_como) $$;

create function t.saldo(p_persona text) returns bigint language plpgsql as $$
begin
  perform t.como('admin');
  return (select saldo_centavos from v_deuda_vendedor where vendedor_id = t.id(p_persona));
end $$;

-- Cada venta del cierre: atada a un ítem de esa feria y a su precio.
create function t.cierre_ok(p_feria text, p_cantidad int, p_precio bigint) returns void language plpgsql as $$
begin
  perform t.ok((
    select sum(vr.cantidad) = p_cantidad
      and bool_and(e.feria_id is not distinct from vr.feria_id)
      and bool_and(vr.precio_costo_centavos = p_precio)
    from ventas_revendedor vr
    join entrega_items i on i.id = vr.entrega_item_id
    join entregas_revendedor e on e.id = i.entrega_id
    where vr.feria_id = t.id(p_feria)), 'cierre de ' || p_feria);
end $$;

create function t.pago(p_persona text, p_monto bigint) returns void language plpgsql as $$
begin
  perform t.como('admin');
  insert into rendiciones (vendedor_id, monto_centavos, medio_pago, fecha, admin_id, via, tenedor_id)
  values (t.id(p_persona), p_monto, 'efectivo', t.hoy(), t.id('admin'), 'encargado', t.id('coord'));
end $$;

-- ── Sin ventas; repetir; otro tamaño y otra feria sin tocar ──────────────
begin;
select t.lote('L1', 10, 40, 20);
select t.lote('L2', 5, 40, 0);
select t.feria('F1');
select t.feria('F2');
create temp table e1 as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5), t.r('b500','L1',2)), 2, 'entrega', t.id('F1')) as id;
create temp table e2 as select t.entrega('rev', jsonb_build_array(t.r('b250','L2',4)), 1, 'entrega', t.id('F1')) as id;
create temp table e3 as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',3)), 1, 'entrega', t.id('F2')) as id;
create temp table otros as select jsonb_agg(to_jsonb(i) order by i.id) x from entrega_items i
  where i.producto_id = t.id('b500') or i.entrega_id = (select id from e3);
create temp table a as select t.antes_precio('F1','rev') as x;
select t.igual(t.precio('F1','rev', jsonb_build_array(t.p('b250', 777700))), '{"sin_cambios": false}', 'cambia');
select t.ok((select count(*) = 2 from entrega_items where costo_ananja_unitario_centavos = 777700), 'los dos pedidos');
select t.igual((select jsonb_agg(to_jsonb(i) order by i.id) from entrega_items i
  where i.producto_id = t.id('b500') or i.entrega_id = (select id from e3)), (select x from otros), 'lo demás igual');
-- Rastro: una fila por entrega, con el precio de antes y el de después.
select t.ok((select count(*) = 2 and bool_and(accion = 'corregida' and feria_id = t.id('F1') and fecha_despues = fecha
  and jsonb_array_length(items) = jsonb_array_length(items_despues)) from entregas_borradas), 'rastro');
select t.ok((select x->>'costo_ananja_unitario_centavos' <> '777700' and x->'ventas' = '[]'
  from entregas_borradas b, jsonb_array_elements(b.items) x
  where b.entrega_id = (select id from e2)), 'precio de antes');
select t.ok((select x->>'costo_ananja_unitario_centavos' = '777700'
  from entregas_borradas b, jsonb_array_elements(b.items_despues) x
  where b.entrega_id = (select id from e2)), 'precio de después');
-- Repetir con lo que se había visto al principio.
select t.igual(t.precio('F1','rev', jsonb_build_array(t.p('b250', 777700)), (select x from a)),
  '{"sin_cambios": true}', 'repetir');
select t.ok((select count(*) = 2 from entregas_borradas), 'sin más rastro');
select t.error(t.q_precio('F1','rev', jsonb_build_array(t.p('b250', 777800)), (select x from a)), 'FERIA_CAMBIO');
rollback;

-- ── Con ventas: la deuda cambia la diferencia × cantidad ─────────────────
begin;
select t.lote('L1', 10, 40, 0);
select t.feria('F1');
select t.entrega('rev', jsonb_build_array(t.r('b250','L1',10)), 1, 'entrega', t.id('F1'));
select t.precio('F1','rev', jsonb_build_array(t.p('b250', 540000)));
select t.venta('rev','b250',7,'L1');
create temp table s as select t.saldo('rev') as x;
select t.precio('F1','rev', jsonb_build_array(t.p('b250', 600000)));
select t.ok(t.saldo('rev') - (select x from s) = 7 * 60000, 'sube 7 × 600');
select t.ok((select x->'ventas'->0->>'precio_costo_centavos' = '540000'
  from entregas_borradas b, jsonb_array_elements(b.items) x
  where x->'ventas' <> '[]'), 'el rastro guarda el precio de la venta');
-- Baja y ya había pagado: queda saldo a favor.
select t.pago('rev', 7 * 600000);
select t.ok(t.saldo('rev') = 0, 'al día');
select t.precio('F1','rev', jsonb_build_array(t.p('b250', 500000)));
select t.ok(t.saldo('rev') = -7 * 100000, 'saldo a favor');
rollback;

-- ── Ítem viejo sin precio ────────────────────────────────────────────────
begin;
select t.lote('L1', 10, 40, 0);
select t.feria('F1');
select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5)), 1, 'entrega', t.id('F1'));
update entrega_items set costo_ananja_unitario_centavos = null;
select t.precio('F1','rev', jsonb_build_array(t.p('b250', 540000)));
select t.ok((select costo_ananja_unitario_centavos = 540000 from entrega_items), 'toma el precio');
rollback;

-- ── Cerrar después usa el precio de la feria ─────────────────────────────
-- Con una entrega común anterior del mismo pedido.
begin;
select t.lote('L1', 10, 60, 0);
select t.feria('F1');
select t.entrega('rev', jsonb_build_array(t.r('b250','L1',10)), 5);
select t.entrega('rev', jsonb_build_array(t.r('b250','L1',10)), 1, 'entrega', t.id('F1'));
select t.precio('F1','rev', jsonb_build_array(t.p('b250', 654300)));
select t.cerrar_parte('F1','rev','b250',4);
select t.cierre_ok('F1', 6, 654300);
select t.ok(t.en_poder('rev','b250') = 10, 'le quedan las comunes');
rollback;

-- Con ventas y devolución previas de esa entrega común.
begin;
select t.lote('L1', 10, 60, 0);
select t.feria('F1');
select t.entrega('rev', jsonb_build_array(t.r('b250','L1',10)), 5);
select t.venta('rev','b250',3,'L1',4);
select t.devolucion('rev', jsonb_build_array(t.r('b250','L1',5)), 3);
select t.entrega('rev', jsonb_build_array(t.r('b250','L1',10)), 1, 'entrega', t.id('F1'));
select t.precio('F1','rev', jsonb_build_array(t.p('b250', 654300)));
select t.cerrar_parte('F1','rev','b250',0);
select t.cierre_ok('F1', 10, 654300);
select t.ok(t.en_poder('rev','b250') = 2, 'le quedan 2');
rollback;

-- Con una feria anterior cerrada con devolución.
begin;
select t.lote('L1', 10, 60, 0);
select t.feria('F1');
select t.feria('F2');
select t.entrega('rev', jsonb_build_array(t.r('b250','L1',10)), 5, 'entrega', t.id('F1'));
select t.cerrar_parte('F1','rev','b250',6);
select t.entrega('rev', jsonb_build_array(t.r('b250','L1',10)), 0, 'entrega', t.id('F2'));
select t.precio('F2','rev', jsonb_build_array(t.p('b250', 654300)));
select t.cerrar_parte('F2','rev','b250',2);
select t.cierre_ok('F2', 8, 654300);
select t.ok(t.en_poder('rev','b250') = 0, 'no le queda nada');
rollback;

-- Dos ferias abiertas a la vez, cerrando primero la más nueva.
begin;
select t.lote('L1', 10, 60, 0);
select t.feria('F1');
select t.feria('F2');
select t.entrega('rev', jsonb_build_array(t.r('b250','L1',10)), 5, 'entrega', t.id('F1'));
select t.entrega('rev', jsonb_build_array(t.r('b250','L1',10)), 1, 'entrega', t.id('F2'));
select t.precio('F1','rev', jsonb_build_array(t.p('b250', 111100)));
select t.precio('F2','rev', jsonb_build_array(t.p('b250', 222200)));
select t.cerrar_parte('F2','rev','b250',3);
select t.cerrar_parte('F1','rev','b250',1);
select t.cierre_ok('F2', 7, 222200);
select t.cierre_ok('F1', 9, 111100);
rollback;

-- Una venta común sigue el orden de siempre: de la entrega más vieja.
begin;
select t.lote('L1', 10, 60, 0);
select t.feria('F1');
create temp table e as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',10)), 5) as id;
select t.entrega('rev', jsonb_build_array(t.r('b250','L1',10)), 1, 'entrega', t.id('F1'));
select t.venta('rev','b250',10,'L1');
select t.ok((select count(*) = 1 and bool_and(entrega_item_id = t.item((select id from e),'b250','L1'))
  from ventas_revendedor), 'sale de la vieja');
rollback;

-- ── Plata que ya se movió ────────────────────────────────────────────────
-- Vendió 10 a 5.400 (el costo del pedido), le pagó a la coordinadora y ella ya
-- depositó todo.
begin;
select t.lote('L1', 10, 40, 0);
update vendedores set encargado_id = t.id('coord') where id = t.id('rev');
select t.feria('F1');
select t.entrega('rev', jsonb_build_array(t.r('b250','L1',10)), 1, 'entrega', t.id('F1'));
create temp table c as select costo_ananja_unitario_centavos as costo from entrega_items;
select t.venta('rev','b250',10,'L1');
select t.pago('rev', (select costo * 10 from c));
select t.como('admin');
insert into depositos_cuenta (monto_centavos, fecha, tenedor_id, vendedor_id, medio_pago)
select total_centavos, t.hoy(), t.id('coord'), t.id('admin'), 'mercado_pago' from v_plata_en_manos where tenedor_id = t.id('coord');
select t.ok((select total_centavos = 0 from v_plata_en_manos where tenedor_id = t.id('coord')), 'depositó todo');
select t.error(t.q_precio('F1','rev', jsonb_build_array(t.p('b250', (select costo + 60000 from c)))), 'PLATA_YA_DEPOSITADA');
-- Se carga el pago de la diferencia y entonces pasa.
select t.pago('rev', 10 * 60000);
select t.precio('F1','rev', jsonb_build_array(t.p('b250', (select costo + 60000 from c))));
select t.ok(t.saldo('rev') = 0, 'al día');
rollback;

-- ── La diferencia ya se le pagó al encargado ─────────────────────────────
begin;
select t.lote('L1', 10, 40, 0);
update vendedores set encargado_id = t.id('admin2') where id = t.id('rev');
select t.feria('F1');
select t.entrega('rev', jsonb_build_array(t.r('b250','L1',10)), 1, 'entrega', t.id('F1'));
create temp table c as select costo_ananja_unitario_centavos as costo from entrega_items;
select t.precio('F1','rev', jsonb_build_array(t.p('b250', (select costo + 100000 from c))));
select t.venta('rev','b250',10,'L1');
select t.pago('rev', (select (costo + 100000) * 10 from c));
select t.como('admin');
insert into gastos (categoria_id, vendedor_id, medio_pago, monto_centavos, fecha, encargado_beneficiario_id)
select (select id from categorias_gasto where nombre ilike 'Diferencias%' limit 1), t.id('admin'), 'efectivo',
  saldo_centavos, t.hoy(), encargado_id from v_deuda_encargados where saldo_centavos > 0;
select t.error(t.q_precio('F1','rev', jsonb_build_array(t.p('b250', (select costo from c)))), 'DIFERENCIA_YA_PAGADA');
select t.ok((select bool_and(costo_ananja_unitario_centavos = (select costo + 100000 from c)) from entrega_items), 'sin cambios');
rollback;

-- ── Rechazos y permisos ──────────────────────────────────────────────────
begin;
select t.lote('L1', 10, 40, 10);
select t.feria('F1');
select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5)), 1, 'entrega', t.id('F1'));
select t.error(t.q_precio('F1','rev','[]'), 'PRECIO_INVALIDO');
select t.error(t.q_precio('F1','rev', jsonb_build_array(t.p('b250',0))), 'PRECIO_INVALIDO');
select t.error(t.q_precio('F1','rev', jsonb_build_array(t.p('b250',-5))), 'PRECIO_INVALIDO');
select t.error(t.q_precio('F1','rev', jsonb_build_array(t.p('b250',null))), 'PRECIO_INVALIDO');
select t.error(t.q_precio('F1','rev', jsonb_build_array(t.p('b250',5), t.p('b250',6))), 'PRECIO_INVALIDO');
select t.error(t.q_precio('F1','rev', jsonb_build_array(t.p('b500',5))), 'PRODUCTO_INVALIDO');
select t.error(t.q_precio('F1','rev2', jsonb_build_array(t.p('b250',5))), 'PARTICIPANTE_NO_ENCONTRADO');
select t.error(t.q_precio('F1','rev', jsonb_build_array(t.p('b250',5)), '[]'), 'FERIA_CAMBIO');
select t.error(t.q_precio('F1','rev', jsonb_build_array(t.p('b250',5)), null, 'rev'), 'NO_AUTORIZADO');
select t.error(t.q_precio('F1','rev', jsonb_build_array(t.p('b250',5)), null, 'coord'), 'NO_AUTORIZADO');
select t.ok(not has_function_privilege('anon', 'public.feria_cambiar_precio(uuid, uuid, jsonb, jsonb)', 'execute'), 'anon no');
select t.ok(not has_function_privilege('authenticated',
  'public.insertar_venta_revendedor(uuid, uuid, int, bigint, medio_pago, date, text, uuid, uuid, uuid, uuid)', 'execute'), 'interna');
select t.cerrar_parte('F1','rev','b250',2);
select t.error(t.q_precio('F1','rev', jsonb_build_array(t.p('b250',5))), 'PARTICIPACION_CERRADA');
select t.como('admin'), feria_cerrar(t.id('F1'));
select t.error(t.q_precio('F1','rev', jsonb_build_array(t.p('b250',5))), 'FERIA_CERRADA');
rollback;
