-- Con salidas sin pedido en la base, lo que se pide de más a un pedido no las
-- corre al siguiente (0103): solo se nombra el que de verdad no alcanza.

select t.lote('L1', 10, 10, 0);
select t.lote('L2', 9, 10, 0);
-- 4 rotas sin pedido: salen del más viejo. Quedan 6 en L1 y 10 en L2.
insert into public.movimientos_stock (producto_id, tipo, cantidad, vendedor_id, motivo)
values (t.id('b250'), 'egreso', 4, t.id('admin'), 'rotura');
select t.ok(t.stock('L1','b250') = 6 and t.stock('L2','b250') = 10, 'punto de partida');

create function t.nombre() returns text language sql stable as
$$ select nombre from public.productos where id = t.id('b250') $$;
create function t.fl(p_lote text, p_disponible int) returns jsonb language sql stable as $$
  select jsonb_build_object('tipo', 'lote', 'producto_id', t.id('b250'), 'producto', t.nombre(),
    'lote_id', t.id(p_lote), 'disponible', p_disponible)
$$;
create function t.ft(p_disponible int) returns jsonb language sql stable as $$
  select jsonb_build_object('tipo', 'total', 'producto_id', t.id('b250'), 'producto', t.nombre(),
    'lote_id', null, 'disponible', p_disponible)
$$;
-- El detalle de un pedido que falta, más la lista.
create function t.det(variadic p jsonb[]) returns jsonb language sql stable as $$
  select jsonb_build_object('lote_id', p[1]->'lote_id', 'producto_id', p[1]->'producto_id',
    'disponible', p[1]->'disponible', 'faltantes', to_jsonb(p))
$$;
create function t.it(variadic p jsonb[]) returns jsonb language sql as $$ select to_jsonb(p) $$;
create function t.q_venta(p_items jsonb) returns text language sql as $$
  select format($q$select public.crear_comprobante(1000, 'banco', null, t.hoy(), p_items := %L)$q$, p_items)
$$;
create function t.q_edicion(p_items jsonb) returns text language sql as $$
  select format($q$select public.actualizar_comprobante(%L, 1000, 'banco', null, t.hoy(), p_items := %L)$q$,
    t.id('venta'), p_items)
$$;
create function t.q_entrega(p_items jsonb) returns text language sql as $$
  select format($q$select t.entrega('rev', %L::jsonb)$q$, p_items)
$$;

select t.como('admin');

-- ── Se piden 12 de L1 (hay 6) y 8 de L2 (hay 10): falta solo L1 ──────────
select t.error(t.q_venta(t.it(t.r('b250','L1',12), t.r('b250','L2',8))), 'STOCK_LOTE_INSUFICIENTE', t.det(t.fl('L1',6)));
select t.error(t.q_venta(t.it(t.r('b250','L2',8), t.r('b250','L1',12))), 'STOCK_LOTE_INSUFICIENTE', t.det(t.fl('L1',6)));
select t.error(t.q_entrega(t.it(t.r('b250','L1',12), t.r('b250','L2',8))), 'STOCK_LOTE_INSUFICIENTE', t.det(t.fl('L1',6)));
select t.error(t.q_entrega(t.it(t.r('b250','L2',8), t.r('b250','L1',12))), 'STOCK_LOTE_INSUFICIENTE', t.det(t.fl('L1',6)));

-- Con un renglón sin pedido el total también se nombra, con los mismos números
-- que si se hubiera movido todo.
select t.error(t.q_venta(t.it(t.r('b250','L1',12), t.r('b250','L2',8), t.r('b250', null, 1))),
  'STOCK_LOTE_INSUFICIENTE', t.det(t.fl('L1',6), t.ft(4)));
select t.error(t.q_venta(t.it(t.r('b250','L2',8), t.r('b250','L1',12), t.r('b250', null, 1))),
  'STOCK_LOTE_INSUFICIENTE', t.det(t.fl('L1',6), t.ft(8)));
select t.error(t.q_entrega(t.it(t.r('b250','L1',12), t.r('b250','L2',8), t.r('b250', null, 1))),
  'STOCK_LOTE_INSUFICIENTE', t.det(t.fl('L1',6), t.ft(4)));
select t.error(t.q_entrega(t.it(t.r('b250','L2',8), t.r('b250','L1',12), t.r('b250', null, 1))),
  'STOCK_LOTE_INSUFICIENTE', t.det(t.fl('L1',6), t.ft(8)));

-- ── Edición ──────────────────────────────────────────────────────────────
do $$
begin
  perform t.como('admin');
  insert into t.ids (alias, id) select 'venta', (public.crear_comprobante(1000, 'banco', null, t.hoy(),
    p_items := t.it(t.r('b250','L1',2)))->>'comprobante_id')::uuid;
end $$;
select t.error(t.q_edicion(t.it(t.r('b250','L1',12), t.r('b250','L2',8))), 'STOCK_LOTE_INSUFICIENTE', t.det(t.fl('L1',6)));
select t.error(t.q_edicion(t.it(t.r('b250','L2',8), t.r('b250','L1',12))), 'STOCK_LOTE_INSUFICIENTE', t.det(t.fl('L1',6)));
select t.error(t.q_edicion(t.it(t.r('b250','L1',12), t.r('b250','L2',8), t.r('b250', null, 1))),
  'STOCK_LOTE_INSUFICIENTE', t.det(t.fl('L1',6), t.ft(4)));
select t.como('admin');
select public.eliminar_comprobante(t.id('venta'));

-- ── "Guardar igual" mueve la cantidad completa ───────────────────────────
begin;
select public.crear_comprobante(1000, 'banco', null, t.hoy(),
  p_items := t.it(t.r('b250','L1',12), t.r('b250','L2',8)), p_permitir_negativo := true);
select t.ok((select sum(cantidad) = 20 from public.movimientos_stock where comprobante_id is not null), 'venta entera');
select t.ok(t.entrega('rev', t.it(t.r('b250','L1',12)), p_forzar := true) is not null, 'entrega forzada');
select t.ok((select sum(cantidad) = 12 from public.movimientos_stock where entrega_id is not null), 'entrega entera');
rollback;

-- ── Un pedido sin nada: no se mueve nada de él ───────────────────────────
insert into public.movimientos_stock (producto_id, tipo, cantidad, vendedor_id, motivo)
values (t.id('b250'), 'egreso', 10, t.id('admin'), 'rotura');
select t.ok(t.stock('L1','b250') = 0 and t.stock('L2','b250') = 6, 'L1 vacío');
select t.como('admin');
select t.error(t.q_venta(t.it(t.r('b250','L1',5), t.r('b250','L2',6))), 'STOCK_LOTE_INSUFICIENTE', t.det(t.fl('L1',0)));
select t.error(t.q_entrega(t.it(t.r('b250','L1',5), t.r('b250','L2',6))), 'STOCK_LOTE_INSUFICIENTE', t.det(t.fl('L1',0)));
do $$
begin
  perform t.como('admin');
  insert into t.ids (alias, id) select 'venta2', (public.crear_comprobante(1000, 'banco', null, t.hoy(),
    p_items := t.it(t.r('b250','L2',1)))->>'comprobante_id')::uuid;
end $$;
update t.ids set id = (select id from t.ids where alias = 'venta2') where alias = 'venta';
select t.error(t.q_edicion(t.it(t.r('b250','L2',6), t.r('b250','L1',5))), 'STOCK_LOTE_INSUFICIENTE', t.det(t.fl('L1',0)));
