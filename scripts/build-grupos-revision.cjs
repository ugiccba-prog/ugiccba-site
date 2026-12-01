// Genera server/supabase/tools/grupos-031-revision.sql a partir del bloque <revision>
// de la migración 031: la revisión previa usa exactamente las mismas funciones que la
// migración, creadas como funciones temporales de la sesión (pg_temp). No modifica datos.
// Uso: node scripts/build-grupos-revision.cjs [--check]
const fs=require('node:fs');
const source='server/supabase/sql/031_grupos.sql',target='server/supabase/tools/grupos-031-revision.sql';
const sql=fs.readFileSync(source,'utf8').replace(/\r\n/g,'\n');
const start=sql.indexOf('-- <revision>'),end=sql.indexOf('-- </revision>');
if(start<0||end<start)throw Error('Falta el bloque <revision> en '+source);
const names=['grupo_fold','grupo_etiqueta','grupo_tira','grupo_clave','grupos_pares','grupos_revision'];
let block=sql.slice(sql.indexOf('\n',start)+1,end);
for(const name of names)block=block.replaceAll('mc_private.'+name+'(','pg_temp.'+name+'(');
if(/create function mc_private\./.test(block))throw Error('El bloque <revision> sólo puede crear funciones de revisión.');
const result=`-- Revisión previa a la migración 031 (sólo lectura).
-- GENERADO por node scripts/build-grupos-revision.cjs desde ${source}. No editar a mano.
-- Crea funciones temporales de esta sesión (pg_temp) con la misma regla que la
-- migración y muestra: grupos a crear, nombres que se juntan (mayúsculas, tildes o
-- signos), asistencias/evaluaciones del mismo día que chocarían, personas repetidas
-- al unir padrones y posibles duplicados por nombre. "bloquea": true detiene la migración.
-- Correr en el editor SQL de Supabase. No crea ni cambia tablas o datos.
${block}select jsonb_pretty(pg_temp.grupos_revision()) as revision;
`;
if(process.argv.includes('--check')){
 const current=fs.existsSync(target)?fs.readFileSync(target,'utf8').replace(/\r\n/g,'\n'):'';
 if(current!==result){console.error('Regenerá '+target+' con node scripts/build-grupos-revision.cjs');process.exit(1);}
}else fs.writeFileSync(target,result);
