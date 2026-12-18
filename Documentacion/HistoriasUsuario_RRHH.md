# Historias de usuario — Recursos Humanos

Módulos nuevos de Recursos Humanos: Dashboard, Subcontratistas, Evaluaciones y Bonos e Incentivos. Cada criterio de
aceptación indica el caso que lo prueba, detallado en [tests/recursos-humanos.md](tests/recursos-humanos.md). "Sin caso"
significa que el criterio está implementado y todavía no tiene una prueba propia.

## Roles

| Rol | Permisos | Qué hace |
|---|---|---|
| **Registra** | `ver_rrhh_subcontratistas`, `ver_rrhh_evaluaciones`, `ver_rrhh_bonos` | Registra y corrige. No aprueba ni paga |
| **Aprueba** | Los anteriores y `aprobar_subcontratistas`, `aprobar_evaluaciones`, `aprobar_bonos` | Aprueba, observa o rechaza, y registra pagos |
| **Administrador** | Todos | Además restaura y elimina permanentemente |

Los permisos se asignan en IAM → Roles y Permisos. Al instalar la versión, solo el Administrador tiene los de aprobar.

## A. Subcontratistas

### HU-01 · Registrar un subcontratista
Como persona que **registra**, quiero dar de alta una empresa o elegirla de Proveedores, para no escribir dos veces los
mismos datos y poder usarla en Finanzas.

- Una empresa nueva queda en Proveedores como "SUBCONTRATISTA - OBRA" y con su centro de costo. *(SUB-01)*
- Si el proveedor ya tenía otro "Producto y Servicio", se respeta, salvo que se marque la casilla para cambiarlo. *(SUB-02)*
- No se acepta un RUC repetido, un RUC que no tenga 11 dígitos ni un proveedor que ya es subcontratista. *(SUB-03)*
- El banco se elige de una lista y se puede escribir otro. *(UI-01)*

### HU-02 · Registrar un contrato
Como persona que **registra**, quiero llenar el contrato por pasos y guardarlo como borrador, para completarlo cuando
tenga toda la información.

- El valor se calcula con las partidas o con la planilla, según la modalidad, más el IGV. *(prueba unitaria, UI-03)*
- La unidad sale del catálogo de unidades y el cargo, de los cargos de Personal. *(UI-02)*
- Al cambiar de modalidad, las filas de la otra se conservan sin sumarse, y no impiden registrar. *(UI-02, prueba unitaria)*
- El supervisor se elige de Personal y queda enlazado a su ficha. *(SUB-07, UI-16)*
- No se repite el número de contrato, aunque cambien mayúsculas y minúsculas. *(SUB-04)*
- El borrador solo pide subcontratista y fechas; al registrar se indica todo lo que falta. *(prueba unitaria)*

### HU-03 · Registrar una valorización
Como persona que **registra**, quiero ingresar el avance del contrato, para que se apruebe y se pague.

- El neto descuenta adelanto, retención de garantía y penalidades. *(prueba unitaria, UI-04)*
- Siempre nace "Pendiente": no se puede crear aprobada ni pagada, ni siquiera desde fuera de la app. *(VAL-01, UI-04)*
- Si se supera el valor del contrato, aparece un aviso; no se impide guardar. *(UI-04)*
- No se repite el número dentro del contrato ni se acepta un monto en cero o un periodo al revés. *(VAL-08)*

### HU-04 · Aprobar u observar una valorización
Como persona que **aprueba**, quiero revisar la valorización antes del pago, para no pagar algo incorrecto.

- Solo quien tiene `aprobar_subcontratistas` ve y puede usar Aprobar, Observar y Eliminar. *(VAL-02, UI-05)*
- Observar exige un motivo; quien la registró lo ve, la corrige y vuelve a "Pendiente". *(VAL-04, UI-06, UI-07)*
- Una vez aprobada, los montos no cambian. Para corregirlos, primero se observa. *(VAL-05)*
- La base guarda quién revisó y cuándo, y no se puede falsear. *(VAL-06)*
- Si dos personas aprueban a la vez, solo vale la primera y la otra recibe un aviso. *(VAL-09)*

### HU-05 · Registrar el pago
Como persona que **aprueba**, quiero registrar la fecha y la operación del pago, para saber qué falta pagar.

- Solo se puede pagar una valorización aprobada. *(VAL-03, UI-08)*
- El monto aparece en la moneda del contrato. *(UI-10)*
- Soles y dólares se muestran por separado en tarjetas, lista, gráfico y Excel; nunca se suman. *(VAL-07, UI-10; el Excel, sin caso)*
- "Anular pago" la devuelve a "Aprobada". Una pagada no se puede eliminar. *(VAL-05)*

### HU-06 · Dar de baja y restaurar
Como **administrador**, quiero recuperar un contrato dado de baja tal como estaba, para no activar uno incompleto.

- El contrato vuelve como borrador, activo o finalizado, según estaba. *(SUB-05, UI-11)*
- Solo el administrador elimina permanentemente; la base también lo impide a los demás. *(SUB-06)*

### HU-07 · Controlar el desempeño en obra
Como persona que **registra**, quiero evaluar al subcontratista y anotar incidencias y documentos, para decidir si se le
vuelve a contratar.

- La nota es el promedio de calidad, plazo, seguridad y orden. *(DET-01, UI-14)*
- La penalidad de la incidencia se ingresa en la moneda del contrato. *(UI-13)*
- Los documentos del contrato se actualizan sin duplicarse. *(DET-01; la subida del archivo a Drive, sin caso)*

## B. Evaluaciones

### HU-08 · Evaluar a un colaborador
Como persona que **registra**, quiero completar la evaluación por pasos, para medir el desempeño de forma uniforme.

- El puesto se llena con el cargo de la ficha y se puede elegir otro de la lista. *(UI-20)*
- El indicador de asistencia muestra el dato real del periodo, para usarlo con un clic. *(EVA-04, UI-26)*
- El resultado combina competencias (40 %) y KPIs (60 %). *(EVA-01)*
- Hay una sola evaluación por colaborador, tipo y periodo. *(EVA-01)*
- El responsable de cada mejora se elige entre el personal y los usuarios. *(UI-21)*

### HU-09 · Revisar una evaluación
Como persona que **aprueba**, quiero aprobar u observar lo enviado, para que el resultado sea oficial.

- Solo se revisan evaluaciones enviadas; un borrador no se puede aprobar. *(EVA-03, UI-23, UI-25)*
- Una observada se corrige y se vuelve a enviar. *(EVA-01)*
- Sin permiso no se cambia una aprobada, y la app lo avisa. *(EVA-02)*

## C. Bonos e Incentivos

### HU-10 · Solicitar un bono
Como persona que **registra**, quiero pedir un bono para un trabajador, para reconocer su desempeño.

- La solicitud queda "Pendiente". *(BON-02, UI-22)*
- Una rechazada se puede corregir y vuelve a "Pendiente". *(BON-02)*
- Cada persona corrige o anula solo sus solicitudes; quien aprueba puede hacerlo con todas. *(BON-04, BON-05, UI-27)*

### HU-11 · Aprobar y pagar un bono
Como persona que **aprueba**, quiero decidir sobre las solicitudes y registrar el pago, para controlar el presupuesto.

- Rechazar exige un motivo y solo se paga un bono aprobado. *(BON-02, UI-24)*
- Un bono pagado no se anula: primero se deshace el pago. *(BON-02)*
- Solo quien aprueba crea programas, y su nombre no se repite. *(BON-01)*
- Una acción sin permiso muestra un error, no un "guardado". *(BON-03)*

## D. Acceso y consulta

### HU-12 · Ver el estado de Recursos Humanos
Como persona de **RR. HH.**, quiero ver los paneles y reportes, para detectar qué necesita atención.

- Todas las pantallas abren sin errores, y las principales se usan desde el celular. *(UI-30, UI-40, UI-41)*
- Quien no tiene permiso no entra ni puede leer los datos. *(DET-02, UI-31)*

## Pendiente de decisión de la clienta

1. ¿Una valorización o un bono aprobado debe crear una cuenta por pagar? Hoy el pago se anota solo en RR. HH. y no llega a Finanzas.
2. ¿Quién aprueba? Hoy la misma persona puede registrar y aprobar si tiene ambos permisos.
3. ¿Se debe impedir, y no solo avisar, que las valorizaciones superen el valor del contrato?
4. ¿La penalidad de una incidencia debe pasar sola a la siguiente valorización? Hoy se vuelve a escribir.
