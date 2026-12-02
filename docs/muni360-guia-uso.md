# Muni360 · Guía de uso

Muni360 es la app interna de la UGI del Club Ciudad de Buenos Aires para gestionar planteles, asistencia y evaluaciones. Las familias tienen su [portal de recursos](https://ugiccba.com.ar/pages/familias.html) y la cartelera pública de [Avisos y horarios](https://ugiccba.com.ar/comunidad/).

## Entrar y entender los permisos

Entrá por el [acceso unificado](https://ugiccba.com.ar/muni360/). También hay accesos directos a [Deportes](https://ugiccba.com.ar/muni360/deportes/), [Colonia](https://ugiccba.com.ar/muni360/colonia/) y [COYFD](https://ugiccba.com.ar/muni360/coyfd/). Si tu cuenta tiene más de una actividad habilitada, el acceso unificado te permite cambiar entre ellas.

El ingreso usa el identificador, el nombre y el correo verificado de tu cuenta de Google. **La UGI habilita el acceso por separado**, con un rol y actividades concretas. Si tu solicitud queda pendiente, esperá la aprobación y pulsá **Ya me autorizaron · Revisar acceso**. Si entraste con otro correo, usá **Usar otra cuenta**. La cuenta propietaria administra altas, permisos, vencimientos y suspensiones desde [Usuarios y permisos](https://ugiccba.com.ar/muni360/admin/).

| Rol | Qué puede hacer |
| --- | --- |
| Profe | En **Mis equipos** o **Mis grupos** aparecen sus asignaciones. Puede pasar lista, evaluar y revisar el análisis de los grupos asignados. |
| Coordinación | Administra el padrón y las asignaciones de profes de sus actividades. Puede consultar el panel y usar las herramientas habilitadas, como Cambios y exportación. |
| Dirección UGI | La cuenta propietaria administra los accesos, consulta el panel del club y opera las planillas oficiales. |
| Consulta | Puede consultar sus actividades con acceso de solo lectura. |
| Reemplazante | Tiene acceso acotado por actividades, permisos y una fecha de vencimiento. |

## Lista y evaluaciones

1. Abrí **Lista** desde el equipo o grupo correspondiente y comprobá la fecha. Las jornadas se muestran en horario argentino.
2. Marcá **Presente**, **Tarde** o **Ausente**. El guion es **sin registrar**. Tarde cuenta como presente en el porcentaje.
3. Usá el semáforo cuando haya una observación. Su guion significa **sin observar**. La asistencia y el semáforo se registran por separado. En Colonia también podés marcar **Comedor** o **Vianda** para quienes asistieron.
4. Si todas las personas tienen asistencia y semáforo, el portal intenta guardar después de tres segundos sin cambios. Con la lista parcial, podés pulsar **Guardar asistencia** para enviarla. Revisá el estado de guardado al pie de la lista.
5. En **Evaluar**, elegí a la persona. Podés cargar notas de 1 a 10 con decimales y sumar una observación. El borrador queda en el navegador. Pulsá **Guardar y pasar al siguiente** para confirmar la evaluación.

En Colonia y COYFD, **Presentes diarios** resume la jornada para los perfiles habilitados. Una persona con presencia en más de un grupo cuenta una sola vez en el total de la actividad. Cuando hay marcas en conflicto, el panel señala que hace falta revisar.

## Guardado, desconexión y revisión de pendientes

| Estado | Qué significa |
| --- | --- |
| Borrador | Los cambios siguen en este dispositivo. Revisá el grupo y la fecha antes de guardar. |
| Pendiente o sin confirmar | La carga está en la cola de ese navegador y esa cuenta. Con la página abierta, al volver la conexión el portal vuelve a intentar el envío. |
| Conflicto o autorización modificada | Revisá el registro en **Revisar pendiente** antes de reenviar o descartar. Un cambio de padrón o de temporada puede requerir una nueva revisión. |
| Guardado en la base, copia a Sheets pendiente | Supabase confirmó la carga. Falta que el puente copie las vistas y confirme la lectura de Google Sheets. |
| Sheets confirmado tras leer Google | El puente releyó la planilla y la copia de esa actividad quedó al día. |

Para trabajar sin señal, abrí la actividad y cargá el plantel mientras tenés conexión. Los borradores y pendientes se conservan en el dispositivo que los creó. Al cerrar sesión, el portal avisa si hay una lista en edición o cargas pendientes. Recuperalas con la misma cuenta antes de borrar los datos del navegador o cambiar de dispositivo.

## Padrón, grupos y asignaciones

1. En la planilla oficial de la actividad, completá **CargaPadron**. Cuando la actividad tiene la pestaña **Equipos** habilitada, armá allí los equipos o grupos y sus tiras o subgrupos.
2. En Muni360, entrá a **Padrón → Revisar y sincronizar padrón**. La vista previa muestra altas, pases, reactivaciones, correcciones, errores y bajas propuestas. Si hay cambios en Equipos, aparecen en la misma revisión.
3. Resolvé los conflictos de identidad y seleccioná las bajas que correspondan. Pulsá **Aplicar cambios** y confirmá. Si la planilla o el padrón cambiaron entre la revisión y la confirmación, el portal pide que vuelvas a revisar.
4. Desde **Equipos/Grupos** o desde la lista de un grupo, Coordinación o Dirección pueden asignar a los profes que tienen acceso a esa actividad.

Una baja deja a la persona inactiva y conserva su historial. Renombrar un grupo mediante **Equipos** conserva su identidad, sus asignaciones y los registros previos. Más detalles en [Equipos y grupos](muni360-grupos.md).

## Análisis y módulos relacionados

- **Análisis** reúne asistencia, semáforo, promedios de evaluación y la matriz individual. Las observaciones del semáforo se cuentan por separado de la asistencia. Las exportaciones de Excel están disponibles con permiso y pueden incluir resumen por equipo, reporte individual y resultados de cuestionarios.
- **Alerta individual** y los apoyos pedagógicos se consultan desde el portal según el rol. El legajo privado y los DNI requieren permisos específicos. **Cambios** permite a Coordinación y Dirección consultar quién hizo una carga o corrección.
- **Cuestionarios** permite administrar encuestas anónimas y revisar resultados. **Competencia** tiene un flujo propio de convocatorias y resultados para las actividades habilitadas. [Módulo de Competencia](muni360-competencia.md).
- **Avisos** muestra las novedades de Comunidad. Las alertas que las familias eligen seguir se gestionan en la cartelera pública. El aviso semanal al correo de Coordinación se prepara los viernes desde las 9 h de Buenos Aires cuando hay grupos activos que cumplen el criterio de falta de asistencia. [Aviso semanal y verificaciones](muni360-continuidad.md).

## Planillas oficiales y cierre de temporada

El puente institucional pasa por las planillas aproximadamente cada cinco minutos. CargaPadron y Equipos son entradas que Coordinación revisa y aplica. Las vistas de asistencia y evaluaciones se generan desde la base de Muni360. Usá otra pestaña para notas propias y reservá las tablas de control para el puente.

Dirección propietaria puede consultar la copia, pedir una regeneración, retirar una planilla y reconectar el mismo archivo. El retiro pausa la sincronización de la actividad y exige un respaldo privado y una relectura. La reconexión encola una lectura y una copia nuevas. [Ciclo de vida de planillas](muni360-planillas-ciclo-de-vida.md).

Archivar una temporada conserva una copia histórica. El borrado de datos de prueba es un procedimiento distinto disponible para la cuenta propietaria, con respaldo, confirmaciones y cancelación coordinada. [Operación y recuperación](muni360-operacion.md).

## Demostraciones

Usá datos ficticios para mostrar los flujos. La demo trabaja en el navegador. Para comprobar el circuito completo con servicios reales, usá un entorno de prueba y verificá la confirmación en la base y la relectura de la planilla.
