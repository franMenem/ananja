# Dos sesiones a la vez sobre la misma entrega (lo corre scripts/sql/probar.sh,
# con PGDATABASE y PSQL ya puestos). La primera deja la transacción abierta; la
# segunda tiene que esperar y recién después decidir.
set -uo pipefail

psql_() { "$PSQL" -X -q -At -v ON_ERROR_STOP=1 "$@"; }

psql_ -c "select t.lote('L1', 10, 100, 0)" >/dev/null
fallas=0

# $1: nombre, $2: SQL de la primera, $3: SQL de la segunda, $4: esperado
carrera() {
  local nombre="$1" primera="$2" segunda="$3" esperado="$4" salida inicio demora
  psql_ -c "begin" -c "$primera" -c "select pg_sleep(3)" -c "commit" >/dev/null 2>&1 &
  local pid=$!
  sleep 1
  inicio=$(date +%s)
  salida="$(psql_ -c "$segunda" 2>&1 | tr '\n' ' ')"
  demora=$(($(date +%s) - inicio))
  wait "$pid" || { echo "$nombre: falló la primera"; fallas=$((fallas + 1)); }
  if [[ "$salida" != *"$esperado"* || "$demora" -lt 1 ]]; then
    echo "$nombre: esperado '$esperado' después de esperar; salió '$salida' en ${demora}s"
    fallas=$((fallas + 1))
  fi
}

nueva() { psql_ -c "select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5)))"; }
limpiar() {
  psql_ -c "delete from ventas_revendedor" -c "delete from movimientos_stock where entrega_id is not null" \
    -c "delete from entregas_revendedor"
}

e="$(nueva)"
carrera "vender y eliminar" "select t.venta('rev','b250',2,'L1')" \
  "select t.eliminar('$e')" "ENTREGA_CON_VENTAS"
limpiar

e="$(nueva)"
carrera "eliminar y vender" "select t.eliminar('$e')" \
  "select t.venta('rev','b250',2,'L1')" "STOCK_REVENDEDOR_INSUFICIENTE"
limpiar

e="$(nueva)"
carrera "dos eliminaciones" "select t.eliminar('$e')" \
  "select t.eliminar('$e')" '"ya_estaba": true'

e="$(nueva)"
items="$(psql_ -c "select jsonb_build_array(t.r('b250','L1',3, t.item('$e','b250','L1')))")"
antes="$(psql_ -c "select t.antes('$e')")"
carrera "dos correcciones iguales" "select t.corregir('$e', '$items', null, '$antes')" \
  "select t.corregir('$e', '$items', null, '$antes')" '"sin_cambios": true'
limpiar

# Corregir contra "agarra directo" de OTRA persona (así no las ordena el bloqueo
# de la fila): los dos quieren las últimas 3 botellas del pedido L2.
psql_ -c "select t.lote('L2', 9, 8, 0)" -c "update vendedores set toma_directo = true where id = t.id('rev2')" >/dev/null
subir() {
  e="$(psql_ -c "select t.entrega('rev', jsonb_build_array(t.r('b250','L2',5)))")"
  items="$(psql_ -c "select jsonb_build_array(t.r('b250','L2',8, t.item('$e','b250','L2')))")"
  antes="$(psql_ -c "select t.antes('$e')")"
}
sin_sobregiro() {
  local quedan
  quedan="$(psql_ -c "select 8 - coalesce(sum(case tipo when 'egreso' then cantidad else -cantidad end), 0) from movimientos_stock where lote_id = t.id('L2') and entrega_id is not null")"
  [[ "$quedan" == 0 ]] || { echo "$1: en L2 quedaron $quedan botellas (esperado 0)"; fallas=$((fallas + 1)); }
}

subir
carrera "corregir y agarrar directo" "select t.corregir('$e', '$items', null, '$antes')" \
  "select t.venta('rev2','b250',3,'L2')" "DEPOSITO_INSUFICIENTE"
sin_sobregiro "corregir y agarrar directo"
limpiar

subir
carrera "agarrar directo y corregir" "select t.venta('rev2','b250',3,'L2')" \
  "select t.corregir('$e', '$items', null, '$antes')" "STOCK_LOTE_INSUFICIENTE"
sin_sobregiro "agarrar directo y corregir"
limpiar

# Dos ediciones de la misma venta directa (0097): los ítems y los movimientos
# tienen que quedar iguales, sin repetidos.
item() { echo "jsonb_build_array(jsonb_build_object('producto_id', t.id('b250'), 'cantidad', $1, 'lote_id', t.id('L1')))"; }
c="$(psql_ -c "select t.como('admin')" -c "select crear_comprobante(1000000, 'efectivo', null, t.hoy(), null, 'no_intentado', null, $(item 2))->>'comprobante_id'" | tail -1)"
editar() {
  echo "select t.como('$1'); select actualizar_comprobante('$c', 1000000, 'efectivo', null, t.hoy(), null, 'no_intentado', null, $(item "$2"))"
}
carrera "dos ediciones de una venta" "$(editar admin 3)" "$(editar admin2 4)" '"comprobante_id"'
quedo="$(psql_ -c "select (select string_agg(cantidad::text, ',') from comprobante_items where comprobante_id = '$c')
  || ' / ' || (select string_agg(cantidad::text, ',') from movimientos_stock where comprobante_id = '$c')")"
[[ "$quedo" == "4 / 4" ]] || { echo "dos ediciones: ítems / movimientos = $quedo (esperado 4 / 4)"; fallas=$((fallas + 1)); }

# Cerrar la feria entera mientras se toca una entrega suya: hay que esperar el
# cierre y rechazar por la feria cerrada.
feria_con_entrega() {
  psql_ -c "select t.feria('$1')" >/dev/null
  e="$(psql_ -c "select t.entrega('rev', jsonb_build_array(t.r('b250','L1',5)), 0, 'entrega', t.id('$1'))")"
  psql_ -c "select t.cerrar_parte('$1','rev','b250', 5)" >/dev/null
}
cerrar() { echo "select t.como('admin'); select public.feria_cerrar(t.id('$1'))"; }

feria_con_entrega F1
carrera "cerrar la feria y eliminar" "$(cerrar F1)" "select t.eliminar('$e')" "FERIA_CERRADA"

feria_con_entrega F2
items="$(psql_ -c "select jsonb_build_array(t.r('b250','L1',3, t.item('$e','b250','L1')))")"
antes="$(psql_ -c "select t.antes('$e')")"
carrera "cerrar la feria y corregir" "$(cerrar F2)" "select t.corregir('$e', '$items', null, '$antes')" "FERIA_CERRADA"

exit $((fallas > 0))
