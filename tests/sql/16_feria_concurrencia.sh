# 0104: dos sesiones a la vez sobre la misma feria (lo corre scripts/sql/probar.sh,
# con PGDATABASE y PSQL ya puestos). La primera deja la transacción abierta; la
# segunda tiene que esperar y recién después decidir.
set -uo pipefail

psql_() { "$PSQL" -X -q -At -v ON_ERROR_STOP=1 "$@"; }
fallas=0

psql_ >/dev/null <<'SQL'
select t.lote('L1', 10, 1000, 0);
create function t.q_eliminar_feria(p_feria text) returns text language sql as $$
  select format('select t.como(''admin''); select feria_eliminar(%L, %L::jsonb)', t.id(p_feria),
    jsonb_build_array(jsonb_build_object('vendedor_id', t.id('rev'),
      'entregadas', (select sum(i.cantidad) from entregas_revendedor e join entrega_items i on i.entrega_id = e.id where e.feria_id = t.id(p_feria)),
      'vendidas', (select coalesce(sum(v.cantidad), 0) from entregas_revendedor e join entrega_items i on i.entrega_id = e.id
        join ventas_revendedor v on v.entrega_item_id = i.id where e.feria_id = t.id(p_feria)),
      'degustadas_carga', 0)))
$$;
create function t.q_precio(p_feria text, p_precio bigint) returns text language sql as $$
  select format('select t.como(''admin''); select feria_cambiar_precio(%L, %L, %L::jsonb, %L::jsonb)', t.id(p_feria), t.id('rev'),
    jsonb_build_array(jsonb_build_object('producto_id', t.id('b250'), 'precio_centavos', p_precio)),
    (select jsonb_agg(jsonb_build_object('item_id', i.id, 'costo_centavos', i.costo_ananja_unitario_centavos, 'cantidad', i.cantidad,
      'vendidas', coalesce((select sum(cantidad) from ventas_revendedor v where v.entrega_item_id = i.id), 0)))
     from entregas_revendedor e join entrega_items i on i.entrega_id = e.id where e.feria_id = t.id(p_feria)))
$$;
SQL

# $1: nombre, $2: SQL de la primera, $3: SQL de la segunda, $4: esperado
carrera() {
  local nombre="$1" primera="$2" segunda="$3" esperado="$4" salida inicio demora
  psql_ -c "begin" -c "$primera" -c "select pg_sleep(2)" -c "commit" >/dev/null 2>&1 &
  local pid=$!
  sleep 0.7
  inicio=$(date +%s%N 2>/dev/null | cut -c1-13)
  salida="$(psql_ -c "$segunda" 2>&1 | tr '\n' ' ')"
  demora=$(($(date +%s%N | cut -c1-13) - inicio))
  wait "$pid" || { echo "$nombre: falló la primera"; fallas=$((fallas + 1)); }
  if [[ "$salida" != *"$esperado"* || "$demora" -lt 700 ]]; then
    echo "$nombre: esperado '$esperado' después de esperar; salió '$salida' en ${demora} ms"
    fallas=$((fallas + 1))
  fi
}

limpiar() {
  psql_ -c "delete from ventas_revendedor" -c "delete from movimientos_stock where entrega_id is not null" \
    -c "delete from entregas_revendedor" -c "delete from feria_revendedoras" >/dev/null
}
n=0
# Feria nueva con 5 botellas de 'rev' y, si se pide, $1 vendidas.
feria() {
  limpiar
  n=$((n + 1)); f="F$n"
  psql_ -c "select t.feria('$f')" -c "select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5)), 1, 'entrega', t.id('$f'))" >/dev/null
  if [[ "${1:-0}" -gt 0 ]]; then psql_ -c "select t.venta('rev','b250',$1,'L1')" >/dev/null; fi
  eliminar="$(psql_ -c "select t.q_eliminar_feria('$f')")"
  precio="$(psql_ -c "select t.q_precio('$f', 654300)")"
}
vender="select t.venta('rev','b250',2,'L1')"
borrar_venta() { echo "select t.como('admin'); select eliminar_venta_revendedor((select id from ventas_revendedor limit 1))"; }
# Toda venta de un ítem de feria tiene el precio de su ítem.
precios_iguales() {
  local mal
  mal="$(psql_ -c "select count(*) from ventas_revendedor v join entrega_items i on i.id = v.entrega_item_id
    where v.precio_costo_centavos is distinct from i.costo_ananja_unitario_centavos")"
  [[ "$mal" == 0 ]] || { echo "$1: $mal venta(s) con otro precio"; fallas=$((fallas + 1)); }
}

feria
carrera "vender y eliminar" "$vender" "$eliminar" "FERIA_CAMBIO"
feria
carrera "eliminar y vender" "$eliminar" "$vender" "STOCK_REVENDEDOR_INSUFICIENTE"
feria
carrera "dos eliminaciones" "$eliminar" "$eliminar" '"ya_estaba" : true'
feria
carrera "cargar botellas y eliminar" "select t.entrega('rev', jsonb_build_array(t.r('b250','L1',3)), 0, 'entrega', t.id('$f'))" \
  "$eliminar" "FERIA_CAMBIO"
feria
carrera "eliminar y cargar botellas" "$eliminar" \
  "select t.entrega('rev', jsonb_build_array(t.r('b250','L1',3)), 0, 'entrega', t.id('$f'))" "FERIA_NO_ENCONTRADA"
feria 2
carrera "borrar una venta y eliminar" "$(borrar_venta)" "$eliminar" "FERIA_CAMBIO"
feria 2
carrera "eliminar y borrar una venta" "$eliminar" "$(borrar_venta)" ""

feria
carrera "vender y cambiar el precio" "$vender" "$precio" "FERIA_CAMBIO"
precios_iguales "vender y cambiar el precio"
feria
carrera "cambiar el precio y vender" "$precio" "$vender" ""
precios_iguales "cambiar el precio y vender"
feria 2
carrera "dos cambios de precio iguales" "$precio" "$precio" '"sin_cambios" : true'
precios_iguales "dos cambios de precio iguales"
feria 2
carrera "cambiar el precio y eliminar" "$precio" "$eliminar" '"ya_estaba" : false'
feria 2
carrera "borrar una venta y cambiar el precio" "$(borrar_venta)" "$precio" "FERIA_CAMBIO"

# Venta repartida en dos filas, sin orden acordado con quien la borra: como mucho
# una de las dos se corta por bloqueo mutuo, y al repetirla queda todo bien.
feria
psql_ -c "select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5)), 0, 'entrega', t.id('$f'))" -c "select t.venta('rev','b250',8,'L1')" >/dev/null
precio="$(psql_ -c "select t.q_precio('$f', 654300)")"
psql_ -c "$(borrar_venta)" >/tmp/feria-a.$$ 2>&1 &
pid=$!
psql_ -c "$precio" >/tmp/feria-b.$$ 2>&1
wait "$pid"
if grep -h "ERROR" /tmp/feria-a.$$ /tmp/feria-b.$$ | grep -qv "deadlock detected\|FERIA_CAMBIO"; then
  echo "venta de dos filas: error inesperado"; cat /tmp/feria-a.$$ /tmp/feria-b.$$; fallas=$((fallas + 1))
fi
rm -f /tmp/feria-a.$$ /tmp/feria-b.$$
precios_iguales "venta de dos filas"

exit $((fallas > 0))
