-- Run on a disposable migrated database. All example data rolls back.
BEGIN;
SET LOCAL ROLE anxinya_app;
DO $$
DECLARE
  snap jsonb := '{"babies":[],"resources":[{"resource":true,"id":"p1","records":[],"days":{}}]}';
  f jsonb := '{"careVersion":1,"familyCode":"ABCD2345"}';
  ops jsonb := '[{"id":"p1","target":"p1","kind":"pregnancy","due":"2027-01-16","status":"active","audience":"all","stamp":"s1"},
    {"id":"n1","target":"p1","kind":"visit","text":"privateSentinel","stamp":"s2","audience":"all"}]';
  r jsonb; actor text;
BEGIN
  PERFORM set_config('request.jwt.claims','{"role":"authenticated","sub":"m1"}',true);
  r := public.anxinya_rpc('{"action":"bootstrap","careVersion":1}');
  ASSERT r->>'activeFamilyCode'='' AND r->>'openid'='m1',r::text;
  r := public.anxinya_rpc(f || jsonb_build_object('action','createFamily','snapshot',snap,'careOps',ops));
  ASSERT r->>'familyCode'='ABCD2345' AND jsonb_array_length(r->'care')=2, r::text;
  ASSERT r->>'snapshot' NOT LIKE '%privateSentinel%';
  actor := r#>>'{member,id}';
  r := public.anxinya_rpc(f || '{"action":"uploadOriginal","path":"cloud://private/anxinya/ABCD2345/anxinya-report.jpg","bytes":"YmFzZTY0"}');
  ASSERT r->>'ok'='true',r::text;
  r := public.anxinya_rpc(f || jsonb_build_object('action','saveFamilySnapshot','snapshot',snap,'expectedRevision',1,'careOps',
    jsonb_build_array((ops->1) || '{"stamp":"s3","rev":1,"photo":"cloud://private/anxinya/ABCD2345/anxinya-report.jpg"}')));
  ASSERT r->>'revision'='2',r::text;
  r := public.anxinya_rpc(f || '{"action":"signOriginal","id":"n1","path":"cloud://private/anxinya/ABCD2345/anxinya-report.jpg"}');
  ASSERT r ? 'ticket',r::text;
  r := public.anxinya_rpc(f || r || '{"action":"readOriginal","id":"n1","path":"cloud://private/anxinya/ABCD2345/anxinya-report.jpg"}');
  ASSERT r->>'bytes'='YmFzZTY0',r::text;
  PERFORM set_config('request.jwt.claims','{"role":"authenticated","sub":"m2"}',true);
  r := public.anxinya_rpc(f || '{"action":"joinFamily","role":"妈妈"}');
  ASSERT jsonb_array_length(r->'care')=1 AND r::text NOT LIKE '%privateSentinel%', r::text;
  r := public.anxinya_rpc(f || '{"action":"signOriginal","id":"n1","path":"cloud://private/anxinya/ABCD2345/anxinya-report.jpg"}');
  ASSERT r#>>'{error,code}'='FAMILY_FORBIDDEN',r::text;
  r := public.anxinya_rpc(f || jsonb_build_object('action','saveFamilySnapshot','snapshot',snap,'expectedRevision',2,
      'careOps',jsonb_build_array((ops->1) || jsonb_build_object('stamp','fake','owner',actor,'rev',1))));
  ASSERT r#>>'{error,code}'='FAMILY_FORBIDDEN', r::text;
  PERFORM set_config('request.jwt.claims','{"role":"authenticated","sub":"m3"}',true);
  r := public.anxinya_rpc(f || '{"action":"joinFamily","role":"奶奶"}');
  ASSERT jsonb_array_length(r->'care')=1 AND r::text NOT LIKE '%privateSentinel%', r::text;
  PERFORM set_config('request.jwt.claims','{"role":"authenticated","sub":"m4"}',true);
  r := public.anxinya_rpc('{"action":"createFamily","familyCode":"ABCD2346","snapshot":{"babies":[{"id":"b1"}]}}');
  ASSERT r->>'familyCode'='ABCD2346';
  r := public.anxinya_rpc(f || '{"action":"getFamilyState"}');
  ASSERT r#>>'{error,code}'='FAMILY_FORBIDDEN', r::text;
END $$;
RESET ROLE;
UPDATE public.anxinya_families SET ai_enabled=true WHERE family_code='ABCD2345';
SET LOCAL ROLE anxinya_app;
DO $$
DECLARE
  req jsonb := '{"familyCode":"ABCD2345","stage":"pregnancy","scope":"scope1","sessionId":"shared-id","targetId":"p1","personal":true}';
  r jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims','{"role":"authenticated","sub":"m1"}',true);
  r := public.anxinya_family_agent_rpc(req || '{"action":"saveDialog","messages":[{"role":"user","content":"privateSentinel"}]}');
  ASSERT r->>'ok'='true', r::text;
  r := public.anxinya_family_agent_rpc(req || '{"action":"loadDialog"}');
  ASSERT r->>'messages' LIKE '%privateSentinel%',r::text;
  PERFORM set_config('request.jwt.claims','{"role":"authenticated","sub":"m2"}',true);
  r := public.anxinya_family_agent_rpc(req || '{"action":"loadDialog"}');
  ASSERT r#>>'{error,code}'='FAMILY_FORBIDDEN',r::text;
  r := public.anxinya_family_agent_rpc(req || '{"action":"loadDialog","personal":false}');
  ASSERT r->'messages'='[]'::jsonb AND r::text NOT LIKE '%privateSentinel%',r::text;
END $$;
-- A stale device must not create a second birth or overwrite the winner.
DO $$
DECLARE
  req jsonb := '{"action":"saveFamilySnapshot","careVersion":1,"familyCode":"ABCD2345"}';
  snap jsonb := '{"resources":[{"id":"p1","resource":true}],"babies":[{"id":"born-p1","pregnancyId":"p1","birth":"2025-01-01","name":"first"}]}';
  archive jsonb := '{"kind":"pregnancy","id":"p1","target":"p1","audience":"all","status":"archived","stamp":"winner","rev":1,"babyId":"born-p1","due":"2025-01-08","birth":"2025-01-01"}';
  r jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims','{"role":"authenticated","sub":"m2"}',true);
  r := public.anxinya_rpc(req || jsonb_build_object('expectedRevision',2,'snapshot',snap,'careOps',jsonb_build_array(archive)));
  ASSERT r#>>'{error,code}'='FAMILY_FORBIDDEN',r::text;
  PERFORM set_config('request.jwt.claims','{"role":"authenticated","sub":"m1"}',true);
  r := public.anxinya_rpc(req || jsonb_build_object('expectedRevision',2,'snapshot',snap,'careOps',jsonb_build_array(archive)));
  ASSERT r->>'revision'='3',r::text;
  r := public.anxinya_rpc(req || jsonb_build_object('expectedRevision',2,'snapshot',snap,'careOps',jsonb_build_array(archive)));
  ASSERT r->>'conflict'='true',r::text;
  r := public.anxinya_rpc(req || jsonb_build_object('expectedRevision',3,
    'snapshot',jsonb_set(snap,'{babies,0,name}','"second"'),'careOps',jsonb_build_array(archive||'{"stamp":"second"}')));
  ASSERT r->>'careConflict'='p1' AND r#>>'{snapshot,babies,0,name}'='first' AND r->>'revision'='3',r::text;
  r := public.anxinya_rpc(req || jsonb_build_object('expectedRevision',3,'snapshot',snap,'careOps',jsonb_build_array(archive)));
  ASSERT jsonb_array_length(r#>'{snapshot,babies}')=1 AND r->>'revision'='4',r::text;
  r := public.anxinya_rpc((req-'careVersion') || jsonb_build_object('expectedRevision',4,'snapshot',snap-'resources'));
  ASSERT NOT (r ? 'care') AND r#>>'{snapshot,resources,0,id}'='p1',r::text;
  r := public.anxinya_rpc(req || '{"action":"getFamilyState"}');
  ASSERT r->>'care' LIKE '%privateSentinel%' AND jsonb_array_length(r#>'{snapshot,babies}')=1,r::text;
END $$;
ROLLBACK;
