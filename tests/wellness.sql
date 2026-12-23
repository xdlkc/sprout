-- Run after all migrations in a disposable database.
BEGIN;
SET LOCAL ROLE anxinya_app;
DO $$
DECLARE
  f jsonb := '{"careVersion":1,"familyCode":"MEAL2345"}';
  snap jsonb := '{"babies":[{"id":"b1","days":{},"records":[]}]}';
  photo jsonb := '{"id":"dish","path":"cloud://private/anxinya/MEAL2345/anxinya-dish.jpg"}';
  ops jsonb := '[{"kind":"wellness","target":"b1","category":"food","id":"dish","stamp":"a","name":"privateMeal","photo":"cloud://private/anxinya/MEAL2345/anxinya-dish.jpg","audience":"all"},
    {"kind":"wellness","target":"b1","category":"sport","name":"privateWalk","id":"walk","stamp":"b","minutes":30,"audience":"all"}]';
  r jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims','{"role":"authenticated","sub":"me"}',true);
  r := public.anxinya_rpc(f || jsonb_build_object('action','createFamily','snapshot',snap));
  ASSERT r->>'familyCode'='MEAL2345',r::text;
  r := public.anxinya_rpc(f || photo || '{"action":"uploadOriginal","bytes":"cGhvdG8="}');
  ASSERT r->>'ok'='true',r::text;
  r := public.anxinya_rpc(f || jsonb_build_object('action','saveFamilySnapshot','expectedRevision',1,'snapshot',snap,'careOps',ops));
  ASSERT jsonb_array_length(r->'care')=2 AND r->>'snapshot' NOT LIKE '%private%' AND r#>>'{care,0,audience}'='',r::text;
  r := public.anxinya_rpc(f || photo || '{"action":"signOriginal"}');
  ASSERT r ? 'ticket',r::text;
  r := public.anxinya_rpc(f || photo || r || '{"action":"readOriginal"}');
  ASSERT r->>'bytes'='cGhvdG8=',r::text;
  PERFORM set_config('request.jwt.claims','{"role":"authenticated","sub":"partner"}',true);
  r := public.anxinya_rpc(f || '{"action":"joinFamily","role":"爸爸"}');
  ASSERT jsonb_array_length(r->'care')=0 AND r::text NOT LIKE '%privateMeal%' AND r::text NOT LIKE '%privateWalk%',r::text;
  r := public.anxinya_rpc(f || photo || '{"action":"signOriginal"}');
  ASSERT r#>>'{error,code}'='FAMILY_FORBIDDEN',r::text;
  r := public.anxinya_rpc(f || jsonb_build_object('action','saveFamilySnapshot','expectedRevision',2,'snapshot',snap,'careOps',ops));
  ASSERT r#>>'{error,code}'='FAMILY_FORBIDDEN',r::text;
END $$;
ROLLBACK;
