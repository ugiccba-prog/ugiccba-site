-- Retiro del piloto de noviembre (035).
-- El esquema mp_private y las funciones públicas mp_* son del piloto con datos ficticios.
-- Su credencial (mpw_) venció el 18/11/2026: desde entonces el puente se autentica sólo con la
-- clave institucional (mci_), que valida mc_private.source_auth. Este cambio deja worker_auth
-- sin la rama del piloto y borra el piloto. No toca datos ni tablas de Muni360 (mc_private).
-- La estructura del piloto queda documentada en pilots/supabase/sql.
begin;

create or replace function mc_private.worker_auth(p_secret text) returns void language plpgsql security definer set search_path='' as $$begin perform mc_private.source_auth(p_secret);end$$;

do $$declare f regprocedure;begin
 for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname in ('mp_groups','mp_pilot_conflict_contract_probe','mp_profile','mp_projection_ack','mp_projection_jobs','mp_read_group','mp_save_attendance','mp_worker_ack','mp_worker_jobs')
 loop execute 'drop function '||f;end loop;
end$$;

drop schema if exists mp_private cascade;

commit;
