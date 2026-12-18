# Tests — Recursos Humanos

Prueba de punta a punta del módulo nuevo (Dashboard, Subcontratistas, Evaluaciones y Bonos), hecha el 2026-12-18 contra
la base de **Desarrollo**. Las historias que verifica están en [HistoriasUsuario_RRHH.md](../HistoriasUsuario_RRHH.md).

**Resultado: 56 casos, 56 PASS** (27 de servicios y base de datos, 29 en pantalla). Además pasan las 170 pruebas
unitarias de la app y la revisión de tipos da 0 errores.

## Cómo se ejecutó

- **Servicios y base:** las mismas funciones que usa la app, con cuatro usuarios de prueba (registra, aprueba, sin
  permiso y administrador), para comprobar también las reglas de acceso de la base.
- **Pantalla:** la app compilada contra Dev, manejada en un navegador Edge automatizado a 1600 y 1366 px y en tamaño celular (390 px).
- Los datos y usuarios de prueba llevaban el prefijo `ZZ` y se borraron al terminar. Los scripts fueron temporales y no
  están en el repositorio; para repetir la prueba hay que volver a escribirlos. Las pruebas unitarias sí quedan (`npm test`).

## A. Subcontratistas: ficha y contrato

| ID | Caso | Resultado |
|---|---|---|
| SUB-01 | Un proveedor nuevo recibe centro de costo y "SUBCONTRATISTA - OBRA" | PASS |
| SUB-02 | Un proveedor con otro servicio se respeta, y cambia solo si se marca | PASS |
| SUB-03 | RUC repetido o inválido, o proveedor ya subcontratista: se rechaza | PASS |
| SUB-04 | Contratos en soles y dólares; número repetido rechazado | PASS |
| SUB-05 | Baja y restauración conservan borrador, activo o finalizado | PASS |
| SUB-06 | Borrado permanente: solo el administrador | PASS |
| SUB-07 | El supervisor queda enlazado a Personal aunque cambie su nombre | PASS |
| UI-00 | La app de prueba se conecta a Dev | PASS |
| UI-01 | Alta de empresa con banco de la lista | PASS |
| UI-02 | Unidad y cargo son listas; las filas de la otra modalidad no impiden registrar | PASS |
| UI-03 | Registrar un contrato por planilla completo (S/ 7,080.00 con IGV) | PASS |
| UI-16 | Elegir al supervisor de la lista y volver a abrir el contrato | PASS |
| UI-11 | El administrador restaura un borrador desde "Ver eliminados" | PASS |

## B. Subcontratistas: valorizaciones y pagos

| ID | Caso | Resultado |
|---|---|---|
| VAL-01 | Nace pendiente; nadie la crea aprobada o pagada | PASS |
| VAL-02 | Sin permiso no se aprueba, observa, paga ni elimina | PASS |
| VAL-03 | No se paga una pendiente, ni con permiso ni desde fuera de la app | PASS |
| VAL-04 | Observar exige motivo; al corregir vuelve a pendiente | PASS |
| VAL-05 | Aprobada: montos bloqueados. Pagada: no se elimina. El pago se puede anular | PASS |
| VAL-06 | No se puede falsear quién revisó | PASS |
| VAL-07 | Los totales separan soles y dólares | PASS |
| VAL-08 | Número repetido y datos inválidos se rechazan | PASS |
| VAL-09 | Dos personas a la vez: solo vale la primera aprobación | PASS |
| UI-04 | Registrar sin elegir estado; aviso al superar el contrato | PASS |
| UI-05 | Quien registra no ve Aprobar ni Registrar pago | PASS |
| UI-06 | Quien aprueba observa con motivo | PASS |
| UI-07 | Quien registró ve el motivo, corrige y vuelve a pendiente | PASS |
| UI-08 | Aprobar y pagar, con fecha y operación | PASS |
| UI-10 | Pagar en dólares; las opciones de la fila se ven completas | PASS |
| UI-15 | Tarjetas completas con montos de seis cifras, a 1366 px | PASS |

## C. Subcontratistas: desempeño, incidencias y acceso

| ID | Caso | Resultado |
|---|---|---|
| DET-01 | Evaluación de obra, incidencia y documento se guardan | PASS |
| DET-02 | Sin permiso de RR. HH. no se lee ni se escribe nada | PASS |
| UI-09 | Las pestañas de incidencias, documentos y evaluaciones abren sin errores | PASS |
| UI-12 | El permiso nuevo aparece en Roles y Permisos | PASS |
| UI-13 | Registrar una incidencia con penalidad en dólares | PASS |
| UI-14 | Evaluar a un subcontratista: la nota es el promedio | PASS |

## D. Evaluaciones

| ID | Caso | Resultado |
|---|---|---|
| EVA-01 | Crear, enviar, observar, corregir y aprobar | PASS |
| EVA-02 | Sin permiso no se aprueba ni se cambia una aprobada, y se avisa | PASS |
| EVA-03 | No se aprueba dos veces ni un borrador | PASS |
| EVA-04 | Asistencia real: cuenta marcas, faltas, feriados y correcciones del Tareo, sin permiso de Tareo | PASS |
| UI-20 | El puesto se llena desde la ficha y es una lista | PASS |
| UI-21 | Asistente completo de 6 pasos, con responsable elegido de la lista | PASS |
| UI-26 | El indicador de asistencia ofrece el dato real y se aplica con un clic | PASS |
| UI-25 | Enviar la evaluación a revisión | PASS |
| UI-23 | Quien aprueba la revisa y la aprueba | PASS |

## E. Bonos

| ID | Caso | Resultado |
|---|---|---|
| BON-01 | Solo quien aprueba crea programas; nombre repetido rechazado | PASS |
| BON-02 | Solicitar, rechazar, corregir, aprobar, pagar y anular el pago | PASS |
| BON-03 | Una acción sin permiso muestra un error | PASS |
| BON-04 | La solicitud de otra persona no se corrige ni se anula | PASS |
| BON-05 | La propia sí; el autor no se puede falsear; quien aprueba corrige cualquiera | PASS |
| UI-22 | Solicitar un bono | PASS |
| UI-24 | Aprobar un bono | PASS |
| UI-27 | Corregir y Anular solo aparecen en las solicitudes propias; abrir una ajena por enlace lo impide | PASS |

## F. Todo el módulo

| ID | Caso | Resultado |
|---|---|---|
| UI-30 | Las 18 pantallas abren sin errores | PASS |
| UI-31 | Sin permiso no se entra a Subcontratistas, Evaluaciones ni Bonos | PASS |
| UI-40 | Celular: cinco pantallas sin desborde y opciones de fila visibles | PASS |
| UI-41 | Celular: tarjetas con montos completos | PASS |

## Hallazgos corregidos

| # | Hallazgo | Corrección |
|---|---|---|
| RH1 | Cualquiera con acceso podía marcar una valorización como aprobada o pagada | Permiso `aprobar_subcontratistas` y orden exigido por la base |
| RH2 | Se sumaban soles y dólares en un mismo total | Totales por moneda |
| RH3 | Al restaurar un contrato quedaba siempre activo, aunque fuera un borrador | Se guarda el estado previo |
| RH4 | En Evaluaciones y Bonos, una acción sin permiso decía "guardado" y no cambiaba nada | Ahora muestra un error |
| RH5 | Se podía aprobar una evaluación en borrador | Solo las enviadas |
| RH6 | El menú de opciones de la fila quedaba tapado cuando había pocas filas | El menú se muestra por encima de la tabla |
| RH7 | Los montos grandes se cortaban en las tarjetas | La letra y la distribución se ajustan |
| RH8 | Banco, unidad, cargo, puesto y responsable se escribían a mano | Ahora son listas |
| RH10 | Quien tiene `ver_rrhh_bonos` podía editar la solicitud pendiente de otra persona | La base guarda el autor; cada persona corrige solo las suyas |
| RH14 | El indicador de asistencia se escribía a mano | Se muestra el dato real del periodo y se aplica con un clic. Quien evalúa decide si lo usa |
| RH15 | El supervisor del contrato se guardaba solo como nombre | Queda enlazado a la ficha de Personal |

## Hallazgos abiertos

Son reglas de negocio: esperan la decisión de la clienta.

| # | Hallazgo | Impacto |
|---|---|---|
| RH9 | Aprobar o pagar una valorización o un bono no crea nada en Finanzas | El pago se registra dos veces o falta en Finanzas. Requiere decisión de la clienta |
| RH11 | Una misma persona puede registrar, aprobar y pagar si tiene los permisos | No hay doble control |
| RH12 | Superar el valor del contrato solo avisa | Se puede pagar de más |
| RH13 | La penalidad de una incidencia no pasa a la valorización | Se puede olvidar el descuento |

## No probado

- La subida de archivos a Google Drive.
- El contenido de los archivos Excel exportados.
- La aplicación instalada de Windows y un celular físico: se usó un navegador.
- Producción: la migraciones de Recursos Humanos están pendientes ahí. Para saber cuáles faltan, se corre
  [verificar_migraciones_rrhh.sql](../../supabase/consultas/verificar_migraciones_rrhh.sql), que solo lee.
