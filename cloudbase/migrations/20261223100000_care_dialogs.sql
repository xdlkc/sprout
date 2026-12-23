-- Scoped conversations have no family recall, memory or reflection side effects.
BEGIN;
CREATE TABLE public.anxinya_dialogs (
  family_code text NOT NULL REFERENCES public.anxinya_families ON DELETE CASCADE,
  owner_id text NOT NULL, stage text NOT NULL, target text NOT NULL, scope text NOT NULL,
  session_id text NOT NULL CHECK (length(session_id) BETWEEN 1 AND 128),
  messages jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(family_code,owner_id,stage,target,scope,session_id)
);
ALTER TABLE public.anxinya_dialogs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anxinya_dialogs FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.anxinya_dialogs FROM PUBLIC, anon, authenticated, service_role;
CREATE POLICY dialog_owner ON public.anxinya_dialogs FOR ALL USING (
  auth.role()='authenticated' AND EXISTS (SELECT FROM public.anxinya_members m
    WHERE m.family_code=anxinya_dialogs.family_code AND m.openid=auth.uid() AND m.member_id=owner_id));

DO $$
DECLARE src text := pg_get_functiondef('public.anxinya_family_agent_rpc(jsonb)'::regprocedure);
BEGIN
  EXECUTE replace(src,'public.anxinya_family_agent_rpc(','anxinya_agent_private.agent_v1(');
END $$;
REVOKE ALL ON FUNCTION anxinya_agent_private.agent_v1(jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.anxinya_family_agent_rpc(payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  action text:=payload->>'action'; code text:=public.anxinya_valid_code(payload->>'familyCode');
  actor text; sid text:=payload->>'sessionId'; dest text:=payload->>'targetId';
  phase text:=payload->>'stage'; permission text:=payload->>'scope';
  snap jsonb; allowed boolean; history jsonb; pregnancy jsonb; mine boolean;
BEGIN
  IF action NOT IN ('loadDialog','saveDialog') THEN
    IF auth.role()='authenticated' AND action IN ('loadContext','saveTurn') AND EXISTS (
      SELECT FROM public.anxinya_agent_sessions s WHERE s.family_code=code AND s.session_id=sid AND s.openid<>auth.uid())
      THEN RAISE insufficient_privilege; END IF;
    RETURN anxinya_agent_private.agent_v1(payload);
  END IF;
  IF auth.role() IS DISTINCT FROM 'authenticated' OR coalesce(auth.uid(),'') IN ('','anon') THEN RAISE insufficient_privilege; END IF;
  SELECT m.member_id, f.snapshot, f.ai_enabled INTO actor,snap,allowed FROM public.anxinya_members m
    JOIN public.anxinya_families f ON f.family_code=m.family_code WHERE m.family_code=code AND m.openid=auth.uid();
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  IF NOT coalesce(allowed,false) THEN RAISE EXCEPTION 'AI_NOT_ENABLED'; END IF;
  IF phase='pregnancy' THEN
    SELECT jsonb_build_object('id',id,'due',body->'due','name',body->'name','status',body->'status'), owner_id=actor
      INTO pregnancy,mine FROM public.anxinya_care WHERE family_code=code AND id=dest AND kind='pregnancy';
    IF NOT FOUND OR (payload->>'personal'='true' AND NOT mine) THEN RAISE insufficient_privilege; END IF;
    snap := jsonb_build_object('pregnancy',pregnancy,'owner',mine);
  ELSIF phase IS DISTINCT FROM 'baby' OR NOT EXISTS (SELECT FROM jsonb_array_elements(snap->'babies') WHERE value->>'id'=dest)
    THEN RAISE insufficient_privilege;
  END IF;
  IF coalesce(permission,'') !~ '^[a-zA-Z0-9:_-]{1,120}$' THEN RAISE insufficient_privilege; END IF;
  IF action='saveDialog' THEN
    IF jsonb_typeof(payload->'messages') IS DISTINCT FROM 'array' OR jsonb_array_length(payload->'messages')>24
      OR pg_column_size(payload->'messages')>524288 THEN RAISE insufficient_privilege; END IF;
    INSERT INTO public.anxinya_dialogs VALUES(code,actor,phase,dest,permission,sid,payload->'messages',now())
      ON CONFLICT (family_code,owner_id,stage,target,scope,session_id)
      DO UPDATE SET messages=excluded.messages, updated_at=now();
    RETURN '{"ok":true}';
  END IF;
  SELECT d.messages INTO history FROM public.anxinya_dialogs d WHERE d.family_code=code AND d.owner_id=actor
    AND d.stage=phase AND d.target=dest AND d.scope=permission AND d.session_id=sid;
  RETURN jsonb_build_object('familyCode',code,'openid',auth.uid(),'snapshot',snap,'messages',coalesce(history,'[]'),
    'turns','[]'::jsonb,'userMd','','memoryMd','','aiEnabled',true);
EXCEPTION WHEN insufficient_privilege THEN
  PERFORM set_config('response.status','403',true);
  RETURN '{"error":{"code":"FAMILY_FORBIDDEN","message":"无权访问该会话"}}'::jsonb;
END $$;
DO $$
BEGIN
  IF EXISTS(SELECT FROM pg_roles WHERE rolname='anxinya_owner') THEN
    ALTER TABLE public.anxinya_dialogs OWNER TO anxinya_owner;
    ALTER FUNCTION anxinya_agent_private.agent_v1(jsonb) OWNER TO anxinya_owner;
  END IF;
END $$;
COMMIT;
