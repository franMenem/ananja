-- El error de falta nombra todos los pedidos y tamaños (0103): venta, edición,
-- entrega y carga unificada. Cada rechazo compara el `detail` entero y que no
-- quede nada escrito.

select t.lote('L1', 10, 10, 10);
select t.lote('L2', 9, 10, 10);
update public.productos set umbral_minimo = 1000;

-- ── Lo esperado ──────────────────────────────────────────────────────────
create function t.nombre(p_producto text) returns text language sql stable as
$$ select nombre from public.productos where id = t.id(p_producto) $$;
create function t.fl(p_producto text, p_lote text, p_disponible int) returns jsonb language sql stable as $$
  select jsonb_build_object('tipo', 'lote', 'producto_id', t.id(p_producto), 'producto', t.nombre(p_producto),
    'lote_id', t.id(p_lote), 'disponible', p_disponible)
$$;
create function t.ft(p_producto text, p_disponible int) returns jsonb language sql stable as $$
  select jsonb_build_object('tipo', 'total', 'producto_id', t.id(p_producto), 'producto', t.nombre(p_producto),
    'lote_id', null, 'disponible', p_disponible)
$$;
-- El detalle de antes (el de la primera falta) más la lista.
create function t.det(variadic p jsonb[]) returns jsonb language sql stable as $$
  select case when p[1]->>'tipo' = 'lote'
    then jsonb_build_object('lote_id', p[1]->'lote_id', 'producto_id', p[1]->'producto_id', 'disponible', p[1]->'disponible')
    else jsonb_build_object('producto', p[1]->'producto', 'producto_id', p[1]->'producto_id', 'disponible', p[1]->'disponible')
  end || jsonb_build_object('faltantes', to_jsonb(p))
$$;

create function t.it(variadic p jsonb[]) returns jsonb language sql as $$ select to_jsonb(p) $$;

-- Las tres operaciones con los mismos renglones.
create function t.q_venta(p_items jsonb) returns text language sql as $$
  select format($q$select public.crear_comprobante(1000, 'banco', null, t.hoy(), p_items := %L)$q$, p_items)
$$;
create function t.q_edicion(p_items jsonb) returns text language sql as $$
  select format($q$select public.actualizar_comprobante(%L, 1000, 'banco', null, t.hoy(),
    p_items := %L)$q$, t.id('venta'), p_items)
$$;
create function t.q_entrega(p_items jsonb) returns text language sql as $$
  select format($q$select t.entrega('rev', %L::jsonb)$q$, p_items)
$$;
-- Ventas y notificaciones tampoco quedan.
create function t.resto() returns jsonb language sql as $$
  select jsonb_build_object(
    'ventas', (select coalesce(jsonb_agg(to_jsonb(c) order by c.id), '[]') from public.comprobantes c),
    'items', (select coalesce(jsonb_agg(to_jsonb(c) order by c.id), '[]') from public.comprobante_items c),
    'avisos', (select count(*) from public.notificaciones))
$$;

select t.como('admin');
create temp table limpio as select t.resto() as f;

-- ── Una sola falta: el detalle de siempre, intacto ───────────────────────
-- Pide más que su único pedido (y más que todo el depósito): una sola falta.
select t.error(t.q_venta(t.it(t.r('b250','L1',25))), 'STOCK_LOTE_INSUFICIENTE',
  jsonb_build_object('lote_id', t.id('L1'), 'producto_id', t.id('b250'), 'disponible', 10,
    'faltantes', jsonb_build_array(t.fl('b250','L1',10))));
select t.error(t.q_entrega(t.it(t.r('b250','L1',25))), 'STOCK_LOTE_INSUFICIENTE', t.det(t.fl('b250','L1',10)));
select t.error(t.q_venta(t.it(t.r('b250', null, 25))), 'STOCK_INSUFICIENTE',
  jsonb_build_object('producto', t.nombre('b250'), 'producto_id', t.id('b250'), 'disponible', 20,
    'faltantes', jsonb_build_array(t.ft('b250', 20))));
select t.error(t.q_entrega(t.it(t.r('b250', null, 25))), 'STOCK_INSUFICIENTE', t.det(t.ft('b250', 20)));

-- ── Dos pedidos: en los dos órdenes se nombran los mismos ────────────────
select t.error(t.q_venta(t.it(t.r('b250','L1',15), t.r('b250','L2',12))), 'STOCK_LOTE_INSUFICIENTE',
  t.det(t.fl('b250','L1',10), t.fl('b250','L2',10)));
select t.error(t.q_venta(t.it(t.r('b250','L2',12), t.r('b250','L1',15))), 'STOCK_LOTE_INSUFICIENTE',
  t.det(t.fl('b250','L2',10), t.fl('b250','L1',10)));
select t.error(t.q_entrega(t.it(t.r('b250','L1',15), t.r('b250','L2',12))), 'STOCK_LOTE_INSUFICIENTE',
  t.det(t.fl('b250','L1',10), t.fl('b250','L2',10)));
select t.error(t.q_entrega(t.it(t.r('b250','L2',12), t.r('b250','L1',15))), 'STOCK_LOTE_INSUFICIENTE',
  t.det(t.fl('b250','L2',10), t.fl('b250','L1',10)));

-- ── Dos tamaños, mezcla de pedido y total ────────────────────────────────
select t.error(t.q_venta(t.it(t.r('b250','L1',11), t.r('b500', null, 25))), 'STOCK_LOTE_INSUFICIENTE',
  t.det(t.fl('b250','L1',10), t.ft('b500', 20)));
select t.error(t.q_venta(t.it(t.r('b500', null, 25), t.r('b250','L1',11))), 'STOCK_INSUFICIENTE',
  t.det(t.ft('b500', 20), t.fl('b250','L1',10)));
-- El renglón sin pedido ya se llevó (de viejo a nuevo) lo que había en L2.
select t.error(t.q_entrega(t.it(t.r('b500', null, 25), t.r('b250','L1',11), t.r('b500','L2',3))), 'STOCK_INSUFICIENTE',
  t.det(t.ft('b500', 20), t.fl('b250','L1',10), t.fl('b500','L2',0)));

-- Con un renglón sin pedido, el total del mismo tamaño no se descarta.
select t.error(t.q_venta(t.it(t.r('b250','L1',25), t.r('b250', null, 1))), 'STOCK_LOTE_INSUFICIENTE',
  t.det(t.fl('b250','L1',10), t.ft('b250', 20)));
-- El sin pedido consume de viejo a nuevo: después, en L1 no queda nada.
select t.error(t.q_entrega(t.it(t.r('b250', null, 21), t.r('b250','L1',25))), 'STOCK_INSUFICIENTE',
  t.det(t.ft('b250', 20), t.fl('b250','L1',0)));

-- ── Carga unificada: reenvía el detalle entero ───────────────────────────
create function t.carga(p_items jsonb) returns jsonb language plpgsql as $$
declare v_msg text; v_det text;
begin
  perform t.como('admin');
  begin
    perform public.registrar_carga_revendedor(t.id('rev'),
      jsonb_build_object('fecha', t.hoy(), 'items', (select jsonb_agg(i || '{"costo_ananja_unitario_centavos": 1000}')
        from jsonb_array_elements(p_items) i)), null, null, gen_random_uuid());
  exception when others then
    get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail;
    return jsonb_build_object('message', v_msg, 'detalle', (v_det::jsonb->>'detalle')::jsonb);
  end;
  return null;
end $$;
select t.igual(t.carga(t.it(t.r('b250','L1',15), t.r('b500','L2',12))),
  jsonb_build_object('message', 'entrega:STOCK_LOTE_INSUFICIENTE',
    'detalle', t.det(t.fl('b250','L1',10), t.fl('b500','L2',10))), 'carga unificada');

select t.igual(t.resto(), (select f from limpio), 'los rechazos no dejan ventas ni avisos');

-- ── Edición ──────────────────────────────────────────────────────────────
do $$
begin
  perform t.como('admin');
  insert into t.ids (alias, id) select 'venta', (public.crear_comprobante(1000, 'banco', null, t.hoy(),
    p_items := t.it(t.r('b250','L1',4)))->>'comprobante_id')::uuid;
end $$;
create temp table editada as select t.resto() as f;
-- Lo que ya tenía la venta vuelve a estar disponible.
select t.error(t.q_edicion(t.it(t.r('b250','L1',15), t.r('b250','L2',12))), 'STOCK_LOTE_INSUFICIENTE',
  t.det(t.fl('b250','L1',10), t.fl('b250','L2',10)));
select t.error(t.q_edicion(t.it(t.r('b500', null, 25), t.r('b250','L1',11))), 'STOCK_INSUFICIENTE',
  t.det(t.ft('b500', 20), t.fl('b250','L1',10)));
select t.error(t.q_edicion(t.it(t.r('b250','L1',25))), 'STOCK_LOTE_INSUFICIENTE', t.det(t.fl('b250','L1',10)));
select t.igual(t.resto(), (select f from editada), 'la edición rechazada no cambia la venta');

-- ── El total falla y los pedidos alcanzan ────────────────────────────────
-- Un pedido sobregirado queda en 0 (no en negativo), así que el total es menor
-- que la suma de los pedidos.
select public.eliminar_comprobante(t.id('venta'));
select t.lote('L3', 8, 1, 0);
insert into public.movimientos_stock (producto_id, tipo, cantidad, vendedor_id, lote_id, motivo)
values (t.id('b250'), 'egreso', 6, t.id('admin'), t.id('L3'), 'rotura');

-- Dos renglones que dejan el total negativo: una sola línea de total.
select t.error(t.q_venta(t.it(t.r('b250','L1',10), t.r('b250','L2',9), t.r('b250', null, 3))), 'STOCK_INSUFICIENTE',
  t.det(t.ft('b250', 5)));
select t.error(t.q_venta(t.it(t.r('b250','L1',10), t.r('b250','L2',9))), 'STOCK_INSUFICIENTE', t.det(t.ft('b250', 5)));
select t.error(t.q_entrega(t.it(t.r('b250','L1',10), t.r('b250','L2',9))), 'STOCK_INSUFICIENTE', t.det(t.ft('b250', 5)));

-- El total falta antes que el pedido: se descarta y sale el pedido primero.
select t.error(t.q_venta(t.it(t.r('b250','L1',10), t.r('b250','L2',6), t.r('b500','L1',11))), 'STOCK_INSUFICIENTE',
  t.det(t.ft('b250', 5), t.fl('b500','L1',10)));
insert into public.movimientos_stock (producto_id, tipo, cantidad, vendedor_id, lote_id, motivo)
values (t.id('b250'), 'egreso', 10, t.id('admin'), t.id('L3'), 'rotura');
select t.error(t.q_venta(t.it(t.r('b250','L1',8), t.r('b250','L2',12))), 'STOCK_LOTE_INSUFICIENTE',
  t.det(t.fl('b250','L2',10)));
select t.error(t.q_entrega(t.it(t.r('b250','L1',8), t.r('b250','L2',12))), 'STOCK_LOTE_INSUFICIENTE',
  t.det(t.fl('b250','L2',10)));

-- ── "Guardar igual" y lo demás, como antes ───────────────────────────────
-- Un dato inválido en un renglón posterior gana sobre la falta.
select t.error(t.q_venta(t.it(t.r('b250','L1',25), t.r('b500', null, 0))), 'SIN_ITEMS');

select t.como('admin');
select public.crear_comprobante(1000, 'banco', null, t.hoy(),
  p_items := t.it(t.r('b250','L1',25), t.r('b500', null, 25)), p_permitir_negativo := true);
select t.ok((select count(*) = 1 from public.comprobantes), '"Guardar igual" carga la venta');
select t.ok(t.entrega('rev', t.it(t.r('b250','L2',25)), p_forzar := true) is not null, '"Guardar igual" carga la entrega');
