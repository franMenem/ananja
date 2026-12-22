# Ocho sesiones a la vez haciendo de todo al azar durante un rato (lo corre
# scripts/sql/probar.sh). Todo sin "Guardar igual": al final no puede haber
# deadlocks, errores que no sean de negocio, stock negativo, ítems distintos de
# sus movimientos ni ventas cobradas de más.
# Variables: CARGA_SEGUNDOS (60) y CARGA_SESIONES (8).
set -uo pipefail

psql_() { "$PSQL" -X -q -At -v ON_ERROR_STOP=1 "$@"; }
segundos="${CARGA_SEGUNDOS:-60}"
sesiones="${CARGA_SESIONES:-8}"

psql_ >/dev/null <<'SQL' || exit 1
select t.lote('A', 9, 30, 20);
select t.lote('B', 8, 30, 20);
select t.lote('C', 7, 30, 20);
insert into clientes (nombre) values ('Cliente Prueba');
update vendedores set toma_directo = true where id = t.id('rev2');
select t.feria('F');

-- Antes de 0098 la salida manual no tenía `p_permitir_negativo`.
create table t.cfg as select pronargs from pg_proc where proname = 'registrar_egreso_manual';
create table t.log (op text, estado text, mensaje text);

create function t.n(p int) returns int language sql as $$ select 1 + floor(random() * p)::int $$;
create function t.uno(p text[]) returns text language sql as $$ select p[t.n(cardinality(p))] $$;
create function t.items_azar() returns jsonb language sql as $$
  select jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
    'producto_id', t.id(t.uno(array['b250','b500'])), 'cantidad', t.n(12),
    'lote_id', t.id(t.uno(array['A','B','C', null])))))
$$;

create function t.azar() returns void language plpgsql as $$
declare
  v_op text := t.uno(array['entrega','entrega','devolucion','venta','venta','editar','editar',
    'eliminar_venta','salida','salida','eliminar_salida','cobro','cobro','eliminar_cobro',
    'corregir','eliminar_entrega','directo','eliminar_directo','carga','feria_entrega',
    'degustacion','quitar_degustacion','cerrar','reabrir']);
  v_persona text := t.uno(array['rev','rev2']);
  v_monto bigint := 1000 * t.n(3);
  v_cliente uuid;
  v_id uuid;
  v_lote uuid;
  v_items jsonb;
begin
  perform t.como(t.uno(array['admin','admin2']));
  select id into v_cliente from clientes limit 1;
  begin
    case v_op
    when 'entrega' then
      perform public.registrar_entrega_revendedor(t.id(v_persona), 'entrega', t.hoy(), null, t.items_azar());
    when 'devolucion' then
      perform public.registrar_entrega_revendedor(t.id(v_persona), 'devolucion', t.hoy(), null, t.items_azar());
    when 'venta' then
      perform public.crear_comprobante(v_monto, 'efectivo', null, t.hoy(), null, 'no_intentado', null,
        t.items_azar(), false, v_cliente, (t.n(3) - 1) * (v_monto / 2));
    when 'editar' then
      select id into v_id from comprobantes order by random() limit 1;
      perform public.actualizar_comprobante(v_id, v_monto, 'efectivo', null, t.hoy(), null, 'no_intentado', null,
        t.items_azar(), false, v_cliente, case when random() < 0.7 then (t.n(3) - 1) * (v_monto / 2) end);
    when 'eliminar_venta' then
      select id into v_id from comprobantes order by random() limit 1;
      perform public.eliminar_comprobante(v_id);
    when 'salida' then
      v_items := jsonb_build_array(jsonb_build_object('cantidad', t.n(10),
        'lote_id', t.id(t.uno(array['A','B','C', null]))));
      if (select pronargs from t.cfg) = 5 then
        execute 'select public.registrar_egreso_manual($1, ''rotura'', $2, null, false)'
          using t.id(t.uno(array['b250','b500'])), v_items;
      else
        perform public.registrar_egreso_manual(t.id(t.uno(array['b250','b500'])), 'rotura', v_items);
      end if;
    when 'eliminar_salida' then
      select id into v_id from movimientos_stock
      where tipo = 'egreso' and comprobante_id is null and entrega_id is null order by random() limit 1;
      perform public.eliminar_movimiento_stock(v_id);
    when 'cobro' then
      select id into v_id from comprobantes order by random() limit 1;
      perform public.registrar_cobro(v_id, 500 * t.n(4), 'efectivo', t.hoy());
    when 'eliminar_cobro' then
      select id into v_id from cobros order by random() limit 1;
      perform public.eliminar_cobro(v_id);
    when 'corregir' then
      select id into v_id from entregas_revendedor where tipo = 'entrega' and not automatica order by random() limit 1;
      select jsonb_agg(jsonb_build_object('item_id', id, 'producto_id', producto_id, 'lote_id', lote_id,
        'cantidad', t.n(12))) into v_items from entrega_items where entrega_id = v_id;
      perform public.corregir_entrega_revendedor(v_id, t.hoy(), v_items, t.antes(v_id));
    when 'eliminar_entrega' then
      select id into v_id from entregas_revendedor where not automatica order by random() limit 1;
      perform public.eliminar_entrega_revendedor(v_id);
    when 'directo' then
      perform public.registrar_venta_revendedor_admin(t.id('rev2'), t.id('b250'), t.n(8), t.hoy(), 1000, 'efectivo');
    when 'eliminar_directo' then
      select id into v_id from ventas_revendedor order by random() limit 1;
      perform public.eliminar_venta_revendedor(v_id);
    when 'carga' then
      select id into v_lote from lotes_produccion order by random() limit 1;
      v_items := jsonb_build_array(jsonb_build_object('producto_id', t.id('b250'), 'lote_id', v_lote,
        'cantidad', t.n(6), 'costo_ananja_unitario_centavos', 1000));
      perform public.registrar_carga_revendedor(t.id(v_persona),
        jsonb_build_object('fecha', t.hoy(), 'items', v_items),
        jsonb_build_object('fecha', t.hoy(), 'medio_pago', 'efectivo', 'items', jsonb_build_array(
          jsonb_build_object('producto_id', t.id('b250'), 'cantidad', t.n(4), 'precio_venta_centavos', 1000))),
        null, gen_random_uuid());
    when 'feria_entrega' then
      -- Con pedido: sin él, la parte casi nunca se puede cerrar.
      perform public.registrar_entrega_revendedor(t.id('rev'), 'entrega', t.hoy(), null,
        jsonb_build_array(jsonb_build_object('producto_id', t.id('b250'), 'cantidad', t.n(6),
          'lote_id', t.id(t.uno(array['A','B','C'])))), false, t.id('F'));
    when 'degustacion' then
      perform public.feria_cargar_degustacion(t.id('F'), t.id('rev'),
        jsonb_build_array(jsonb_build_object('producto_id', t.id('b250'), 'cantidad', t.n(2))), t.hoy(), null);
    when 'quitar_degustacion' then
      perform public.feria_quitar_degustacion(t.id('F'), t.id('rev'), t.id('b250'));
    when 'cerrar' then
      perform public.feria_cerrar_participacion(t.id('F'), t.id('rev'), t.hoy(),
        jsonb_build_array(jsonb_build_object('producto_id', t.id('b250'), 'cantidad', t.n(3))),
        jsonb_build_array(jsonb_build_object('producto_id', t.id('b250'), 'cantidad', t.n(2) - 1)),
        '[]', 0, 0, 0, null);
    when 'reabrir' then
      perform public.feria_reabrir_participacion(t.id('F'), t.id('rev'));
    end case;
    insert into t.log values (v_op, 'ok', null);
    -- Sostiene los bloqueos un momento para que se crucen más.
    perform pg_sleep(random() * 0.01);
  exception when others then
    insert into t.log values (v_op, sqlstate, sqlerrm);
  end;
end $$;

create procedure t.carga(p_segundos int) language plpgsql as $$
declare v_fin timestamptz := clock_timestamp() + make_interval(secs => p_segundos);
begin
  while clock_timestamp() < v_fin loop
    perform t.azar();
    commit;
  end loop;
end $$;
SQL

pids=()
for _ in $(seq "$sesiones"); do
  psql_ -c "call t.carga($segundos)" >/dev/null &
  pids+=($!)
done
fallas=0
for p in "${pids[@]}"; do wait "$p" || fallas=$((fallas + 1)); done

# $1: nombre, $2: consulta que devuelve cuántos casos malos hay
cero() {
  local n
  n="$(psql_ -c "$2")"
  [[ "$n" == 0 ]] || { echo "$1: $n"; fallas=$((fallas + 1)); }
}

echo "$(psql_ -c "select count(*) || ' operaciones, ' || count(*) filter (where estado = 'ok') || ' guardadas' from t.log")"
cero "deadlocks" "select count(*) from t.log where estado = '40P01'"
cero "errores que no son de negocio" "select count(*) from t.log where estado not in ('ok', 'P0001')"
psql_ -c "select distinct op || ' ' || estado || ' ' || left(mensaje, 150) from t.log where estado not in ('ok', 'P0001') limit 8"
cero "operaciones que nunca guardaron" "select count(*) from (select op from t.log group by op having count(*) filter (where estado = 'ok') = 0) x"
psql_ -c "select 'nunca guardó ' || op || ': ' || string_agg(distinct left(mensaje, 60), ' | ') from t.log group by op having count(*) filter (where estado = 'ok') = 0"
cero "tamaños con depósito negativo" "select count(*) from v_stock_actual where stock < 0"
cero "pedidos con más salidas que botellas" "
  select count(*) from lote_items li where li.cantidad < coalesce((
    select sum(case when m.tipo = 'egreso' then m.cantidad when m.entrega_id is not null then -m.cantidad else 0 end)
    from movimientos_stock m where m.lote_id = li.lote_id and m.producto_id = li.producto_id), 0)"
cero "ventas con ítems distintos de sus movimientos" "
  select count(*) from
    (select comprobante_id, producto_id, lote_id, sum(cantidad) n from comprobante_items group by 1, 2, 3) i
    full join (select comprobante_id, producto_id, lote_id, sum(cantidad) n from movimientos_stock
      where comprobante_id is not null group by 1, 2, 3) m
    on m.comprobante_id = i.comprobante_id and m.producto_id = i.producto_id
      and m.lote_id is not distinct from i.lote_id
  where i.n is distinct from m.n"
cero "entregas con ítems distintos de sus movimientos" "
  select count(*) from
    (select entrega_id, producto_id, lote_id, sum(cantidad) n from entrega_items group by 1, 2, 3) i
    full join (select entrega_id, producto_id, lote_id, sum(cantidad) n from movimientos_stock
      where entrega_id is not null group by 1, 2, 3) m
    on m.entrega_id = i.entrega_id and m.producto_id = i.producto_id
      and m.lote_id is not distinct from i.lote_id
  where i.n is distinct from m.n"
cero "ventas cobradas de más" "select count(*) from v_saldo_comprobante where cobrado_total_centavos > monto_centavos"

exit $((fallas > 0))
