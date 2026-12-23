-- 0104: eliminar una feria abierta (`feria_eliminar`).

-- `p_antes` como lo arma la pantalla.
create function t.antes_feria(p_feria text) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'vendedor_id', q.v,
    'entregadas', coalesce((select sum(i.cantidad) from entregas_revendedor e join entrega_items i on i.entrega_id = e.id
      where e.feria_id = t.id(p_feria) and e.vendedor_id = q.v and e.tipo = 'entrega'), 0),
    'vendidas', coalesce((select sum(vr.cantidad) from entregas_revendedor e join entrega_items i on i.entrega_id = e.id
      join ventas_revendedor vr on vr.entrega_item_id = i.id
      where e.feria_id = t.id(p_feria) and e.vendedor_id = q.v and e.tipo = 'entrega'), 0),
    'degustadas_carga', coalesce((select sum(cantidad) from feria_degustaciones d
      where d.feria_id = t.id(p_feria) and d.vendedor_id = q.v and d.origen = 'carga'), 0)
  )), '[]')
  from (select vendedor_id v from feria_participantes where feria_id = t.id(p_feria)
        union select vendedor_id from entregas_revendedor where feria_id = t.id(p_feria)) q
$$;

create function t.eliminar_feria(p_feria text, p_antes jsonb default null, p_como text default 'admin')
returns jsonb language plpgsql as $$
declare v_antes jsonb := coalesce(p_antes, t.antes_feria(p_feria));
begin
  perform t.como(p_como);
  return feria_eliminar(t.id(p_feria), v_antes)::jsonb;
end $$;

create function t.q_eliminar_feria(p_feria text, p_antes jsonb default null, p_como text default 'admin')
returns text language sql as
$$ select format('select t.eliminar_feria(%L, %L::jsonb, %L)', p_feria, p_antes, p_como) $$;

create function t.degustar(p_feria text, p_persona text, p_producto text, p_cantidad int, p_lote text)
returns void language plpgsql as $$
begin
  perform t.como('admin');
  perform feria_cargar_degustacion(t.id(p_feria), t.id(p_persona),
    jsonb_build_array(jsonb_build_object('producto_id', t.id(p_producto), 'cantidad', p_cantidad, 'lote_id', t.id(p_lote))),
    t.hoy(), null);
end $$;

-- Las tablas de la feria, que `t.tablas` no mira.
create function t.ferias() returns jsonb language sql as $$
  select jsonb_build_object(
    'f', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]') from feria_revendedoras x),
    'p', (select coalesce(jsonb_agg(to_jsonb(x) order by x.feria_id, x.vendedor_id), '[]') from feria_participantes x),
    'd', (select coalesce(jsonb_agg(to_jsonb(x) order by x.feria_id, x.vendedor_id, x.producto_id), '[]') from feria_degustaciones x),
    'b', (select count(*) from ferias_borradas))
$$;

-- ── Vacía ────────────────────────────────────────────────────────────────
begin;
select t.feria('F1');
select t.igual(t.eliminar_feria('F1'), jsonb_build_object('feria_id', t.id('F1'), 'ya_estaba', false), 'elimina');
select t.ok((select count(*) = 0 from feria_revendedoras) and (select count(*) = 0 from feria_precios), 'no queda nada');
select t.ok((select nombre = 'Feria F1' and borrada_por = t.id('admin')
  and jsonb_array_length(datos->'precios') = 2 from ferias_borradas), 'archivada');
-- Repetir, aunque `p_antes` ya no diga nada.
select t.igual(t.eliminar_feria('F1', '[]'), jsonb_build_object('feria_id', t.id('F1'), 'ya_estaba', true), 'repetir');
rollback;

-- ── Sin ventas: todo vuelve a como estaba ────────────────────────────────
begin;
select t.lote('L1', 10, 20, 10);
select t.lote('L2', 5, 20, 0);
select t.entrega('rev', jsonb_build_array(t.r('b250','L1',3)), 3);
create temp table f as select t.foto() as x;
select t.feria('F1');
select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5), t.r('b500','L1',2)), 1, 'entrega', t.id('F1'));
select t.entrega('rev', jsonb_build_array(t.r('b250','L2',4)), 0, 'entrega', t.id('F1'));
select t.degustar('F1','rev','b250',2,'L1');
select t.eliminar_feria('F1');
select t.igual(t.foto(), (select x from f), 'stock, deuda y plata como antes de la feria');
select t.ok((select count(*) = 1 from entregas_revendedor), 'queda solo la entrega común');
select t.ok((select count(*) = 2 from entregas_borradas where accion = 'eliminada'), 'entregas archivadas');
select t.ok((select count(*) = 4 from movimientos_stock_borrados), 'movimientos archivados');
rollback;

-- ── Con ventas comunes: no se toca nada suyo ─────────────────────────────
begin;
select t.lote('L1', 10, 30, 0);
select t.feria('F1');
create temp table e as select t.entrega('rev', jsonb_build_array(t.r('b250','L1',10)), 1, 'entrega', t.id('F1')) as id;
-- Otra carga sin ventas: también queda.
select t.entrega('rev', jsonb_build_array(t.r('b250','L1',4)), 0, 'entrega', t.id('F1'));
select t.degustar('F1','rev','b250',1,'L1');
select t.venta('rev','b250',10,'L1');
create temp table f as select t.foto() as x, (select jsonb_agg(to_jsonb(v) order by v.id) from ventas_revendedor v) as v;
select t.ok((select bool_and(feria_id is null) from ventas_revendedor), 'las ventas son comunes');
select t.eliminar_feria('F1');
select t.igual(t.foto(), (select x from f), 'nada cambia en stock, deuda ni plata');
select t.igual((select jsonb_agg(to_jsonb(v) order by v.id) from ventas_revendedor v), (select v from f), 'mismas ventas');
select t.ok((select count(*) = 2 and bool_and(feria_id is null) from entregas_revendedor), 'entregas comunes');
select t.ok((select jsonb_array_length(datos->'entregas_desatadas') = 2
  and jsonb_array_length(datos->'degustaciones') = 1 from ferias_borradas), 'foto completa');
select t.ok((select count(*) = 1 from movimientos_stock where motivo = 'degustacion'), 'la degustación sigue como salida');
rollback;

-- ── Mixta, y otra feria de la misma persona con el mismo pedido ──────────
begin;
select t.lote('L1', 10, 40, 0);
select t.feria('F1');
select t.feria('F2');
select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5)), 2, 'entrega', t.id('F1'));
select t.entrega('rev2', jsonb_build_array(t.r('b250','L1',6)), 2, 'entrega', t.id('F1'));
select t.entrega('rev', jsonb_build_array(t.r('b250','L1',7)), 1, 'entrega', t.id('F2'));
select t.venta('rev','b250',2,'L1');
create temp table e2 as select t.antes_feria('F2') as x;
select t.eliminar_feria('F1');
select t.ok(t.en_poder('rev','b250') = 10 and t.en_poder('rev2','b250') = 0, 'una conserva, la otra devuelve');
select t.ok(t.stock('L1','b250') = 28, 'depósito');
select t.igual(t.antes_feria('F2'), (select x from e2), 'la otra feria queda igual');
rollback;

-- ── Cerradas ─────────────────────────────────────────────────────────────
begin;
select t.lote('L1', 10, 40, 0);
select t.feria('F1');
select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5)), 1, 'entrega', t.id('F1'));
select t.entrega('rev2', jsonb_build_array(t.r('b250','L1',5)), 1, 'entrega', t.id('F1'));
select t.cerrar_parte('F1','rev','b250',2);
create temp table x as select t.ferias() as x;
select t.error(t.q_eliminar_feria('F1'), 'PARTES_CERRADAS', '{"personas": ["Revendedora Prueba"]}');
select t.cerrar_parte('F1','rev2','b250',5);
select t.como('admin'), feria_cerrar(t.id('F1'));
select t.error(t.q_eliminar_feria('F1'), 'FERIA_CERRADA');
-- Reabierta por completo sí se puede.
select t.como('admin'), feria_reabrir(t.id('F1'));
select feria_reabrir_participacion(t.id('F1'), t.id('rev'));
select feria_reabrir_participacion(t.id('F1'), t.id('rev2'));
select t.eliminar_feria('F1');
select t.ok(t.stock('L1','b250') = 40, 'todo volvió');
rollback;

-- ── Cambió mientras se miraba ────────────────────────────────────────────
begin;
select t.lote('L1', 10, 40, 0);
select t.feria('F1');
select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5)), 1, 'entrega', t.id('F1'));
create temp table a as select t.antes_feria('F1') as x;
select t.degustar('F1','rev','b250',1,'L1');
create temp table x as select t.ferias() as x;
select t.error(t.q_eliminar_feria('F1', (select x from a)), 'FERIA_CAMBIO');
select t.error(t.q_eliminar_feria('F1', '[]'), 'FERIA_CAMBIO');
select t.error(t.q_eliminar_feria('F1', '{}'), 'FERIA_CAMBIO');
select t.error(t.q_eliminar_feria('F1', t.antes_feria('F1') || t.antes_feria('F1')), 'FERIA_CAMBIO');
select t.igual(t.ferias(), (select x from x), 'la feria sigue igual');
rollback;

-- ── Devoluciones que no dejan deshacer: nada cambia ──────────────────────
begin;
select t.lote('L1', 10, 40, 0);
select t.feria('F1');
select t.entrega('rev2', jsonb_build_array(t.r('b250','L1',4)), 2, 'entrega', t.id('F1'));
select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5)), 2, 'entrega', t.id('F1'));
create temp table d as select t.devolucion('rev', jsonb_build_array(t.r('b250','L1',2)), 1) as id;
create temp table x as select t.ferias() as x;
select t.error(t.q_eliminar_feria('F1'), 'ENTREGA_CON_DEVOLUCIONES', jsonb_build_object(
  'origen', 'manual', 'persona', 'Revendedora Prueba', 'lote_id', t.id('L1'), 'producto_id', t.id('b250'),
  'producto', (select nombre from productos where id = t.id('b250'))));
select t.igual(t.ferias(), (select x from x), 'la feria sigue igual');
-- Sin esa devolución, sí.
select t.eliminar(id) from d;
select t.eliminar_feria('F1');
select t.ok(t.stock('L1','b250') = 40, 'todo volvió');
rollback;

-- La devolución es del cierre de otra feria. F1 llevó 5 y cerró devolviendo 3
-- (vendió 2); F2 llevó 5 y vendió, con ventas comunes, lo que ya no es de F2.
begin;
select t.lote('L1', 10, 40, 0);
select t.feria('F1');
select t.feria('F2');
select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5)), 3, 'entrega', t.id('F1'));
select t.cerrar_parte('F1','rev','b250',3);
select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5)), 0, 'entrega', t.id('F2'));
select t.venta('rev','b250',3,'L1');
create temp table x as select t.ferias() as x;
select t.ok((select (x->>'vendidas')::int = 0 from jsonb_array_elements(t.antes_feria('F2')) x), 'figura sin ventas');
select t.error(t.q_eliminar_feria('F2'), 'ENTREGA_CON_DEVOLUCIONES', jsonb_build_object(
  'origen', 'feria', 'persona', 'Revendedora Prueba', 'lote_id', t.id('L1'), 'producto_id', t.id('b250'),
  'producto', (select nombre from productos where id = t.id('b250'))));
select t.igual(t.ferias(), (select x from x), 'la feria sigue igual');
rollback;

-- ── Permisos ─────────────────────────────────────────────────────────────
begin;
select t.feria('F1');
select t.error(t.q_eliminar_feria('F1', null, 'rev'), 'NO_AUTORIZADO');
select t.error(t.q_eliminar_feria('F1', null, 'coord'), 'NO_AUTORIZADO');
select t.error($$select t.como('admin'), feria_eliminar(gen_random_uuid(), '[]')$$, 'FERIA_NO_ENCONTRADA');
select t.ok(not has_function_privilege('anon', 'public.feria_eliminar(uuid, jsonb)', 'execute'), 'anon no');
select t.ok(has_function_privilege('authenticated', 'public.feria_eliminar(uuid, jsonb)', 'execute'), 'authenticated sí');
select t.ok(not has_table_privilege('anon', 'public.ferias_borradas', 'select')
  and not has_table_privilege('authenticated', 'public.ferias_borradas', 'insert, update, delete'), 'archivo de solo lectura');
select t.eliminar_feria('F1');
set local role authenticated;
select t.como('rev');
select t.ok((select count(*) = 0 from public.ferias_borradas), 'la revendedora no lo ve');
select t.como('admin');
select t.ok((select count(*) = 1 from public.ferias_borradas), 'el admin sí');
rollback;
