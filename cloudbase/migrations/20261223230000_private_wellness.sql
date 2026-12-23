-- Extend the existing owner-only care ledger and its original-photo grants.
-- Keep all profile / family membership, stale-write and deletion checks intact.
BEGIN;
DO $migration$
DECLARE
  apply_src text := pg_get_functiondef('anxinya_agent_private.apply_care(text,text,jsonb,jsonb)'::regprocedure);
  photo_src text := pg_get_functiondef('anxinya_agent_private.original(jsonb,text,text)'::regprocedure);
BEGIN
  IF position('''recovery'',''question'')' in apply_src)=0
    OR position('typ NOT IN (''visit'',''note'')' in apply_src)=0
    OR position('r.kind IN (''visit'',''note'')' in photo_src)=0 THEN
    RAISE EXCEPTION 'Unexpected care ledger definition';
  END IF;
  apply_src := replace(apply_src,'''recovery'',''question'')','''recovery'',''question'',''wellness'')');
  apply_src := replace(apply_src,'typ NOT IN (''visit'',''note'')','typ NOT IN (''visit'',''note'',''wellness'')');
  photo_src := replace(photo_src,'r.kind IN (''visit'',''note'')','r.kind IN (''visit'',''note'',''wellness'')');
  EXECUTE apply_src;
  EXECUTE photo_src;
END $migration$;
COMMIT;
