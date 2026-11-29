-- Keep the original RPC contracts and authorization checks. The public wrappers hold
-- database locks only for a mutation, never while a model or external tool is running.
BEGIN;
CREATE SCHEMA anxinya_agent_private;
REVOKE ALL ON SCHEMA anxinya_agent_private FROM PUBLIC, anon, authenticated, service_role;
ALTER FUNCTION public.anxinya_family_agent_rpc(jsonb) SET SCHEMA anxinya_agent_private;
ALTER FUNCTION public.anxinya_platform_admin_rpc(jsonb) SET SCHEMA anxinya_agent_private;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA anxinya_agent_private FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE anxinya_agent_private.pending_turns (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  family_code text NOT NULL REFERENCES public.anxinya_families(family_code) ON DELETE CASCADE,
  session_id text NOT NULL,
  turn jsonb NOT NULL
);
CREATE INDEX pending_family_idx ON anxinya_agent_private.pending_turns(family_code, id);
ALTER TABLE anxinya_agent_private.pending_turns ENABLE ROW LEVEL SECURITY;
ALTER TABLE anxinya_agent_private.pending_turns FORCE ROW LEVEL SECURITY;
REVOKE ALL ON anxinya_agent_private.pending_turns FROM PUBLIC, anon, authenticated, service_role;

-- Older sessions stored a family-wide pending count and per-session turn tails.
-- Carry forward as many pending turns as those retained histories still contain.
INSERT INTO anxinya_agent_private.pending_turns(family_code,session_id,turn)
SELECT family_code, session_id, turn FROM (
  SELECT s.family_code, s.session_id, t.turn, m.pending_turns,
    row_number() OVER (PARTITION BY s.family_code ORDER BY s.updated_at DESC,s.session_id,t.pos DESC) AS recency
  FROM public.anxinya_agent_sessions s JOIN public.anxinya_family_memories m USING (family_code)
  CROSS JOIN LATERAL jsonb_array_elements(s.turns) WITH ORDINALITY AS t(turn,pos)
  WHERE m.pending_turns > 0 AND jsonb_typeof(t.turn) = 'object'
) retained WHERE recency <= pending_turns ORDER BY family_code, recency DESC;

CREATE FUNCTION anxinya_agent_private.tail(items jsonb, n integer) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT coalesce(jsonb_agg(t.value ORDER BY t.pos), '[]'::jsonb)
  FROM (SELECT value, pos FROM jsonb_array_elements(items) WITH ORDINALITY AS e(value,pos)
        ORDER BY pos DESC LIMIT n) t
$$;
REVOKE ALL ON FUNCTION anxinya_agent_private.tail(jsonb,integer) FROM PUBLIC;

CREATE FUNCTION public.anxinya_family_agent_rpc(payload jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  p jsonb := payload;
  action text := p->>'action';
  sid text := btrim(p->>'sessionId');
  memberscope jsonb;
  code text;
  mem public.anxinya_family_memories%ROWTYPE;
  sess public.anxinya_agent_sessions%ROWTYPE;
  turn jsonb;
  batch jsonb;
  through_id bigint;
  pending integer;
  result jsonb;
BEGIN
  -- The gateway verifies the signature. Only system-issued identity metadata can
  -- establish the Mini Program provider; request payloads and user_metadata cannot.
  IF auth.role() = 'authenticated' AND (
      coalesce(auth.jwt()->>'is_anonymous','false') = 'true'
      OR coalesce(auth.uid(),'') IN ('','anon','__admin__')
      OR lower(coalesce(auth.jwt()#>>'{app_metadata,provider}','')) NOT IN
         ('<your-wechat-appid>','wx_micro_app','wx_openid','wechat')
  ) THEN
    RETURN jsonb_build_object('error',jsonb_build_object('code','WECHAT_AUTH_REQUIRED'));
  END IF;
  IF action NOT IN ('saveTurn','writeMemory','rollbackEvolution','resetPendingTurns') THEN
    RETURN anxinya_agent_private.anxinya_family_agent_rpc(p);
  END IF;
  -- Authenticate before examining a family's state, including its lock or pending queue.
  memberscope := anxinya_agent_private.anxinya_family_agent_rpc(p || '{"action":"readMemory"}');
  IF memberscope ? 'error' THEN RETURN memberscope; END IF;
  code := memberscope->>'familyCode';
  SELECT * INTO STRICT mem FROM public.anxinya_family_memories WHERE family_code = code FOR UPDATE;

  IF action = 'writeMemory' AND p ? 'beforeContent' AND p->>'beforeContent' IS DISTINCT FROM
      (CASE WHEN p->>'target' = 'USER.md' THEN mem.user_md ELSE mem.memory_md END) THEN
    RETURN jsonb_build_object('error',jsonb_build_object('code','WRITE_CONFLICT'));
  END IF;
  IF action = 'resetPendingTurns' THEN
    DELETE FROM anxinya_agent_private.pending_turns q WHERE q.family_code = code
      AND (NOT p ? 'throughId' OR q.id <= (p->>'throughId')::bigint);
    SELECT count(*) INTO pending FROM anxinya_agent_private.pending_turns WHERE family_code = code;
    UPDATE public.anxinya_family_memories SET pending_turns = pending, updated_at = now() WHERE family_code = code;
    RETURN jsonb_build_object('ok',true);
  END IF;
  IF action <> 'saveTurn' THEN RETURN anxinya_agent_private.anxinya_family_agent_rpc(p); END IF;

  IF jsonb_typeof(p->'turns') IS DISTINCT FROM 'array' OR jsonb_typeof(p->'messages') IS DISTINCT FROM 'array' THEN
    RETURN jsonb_build_object('error',jsonb_build_object('code','INVALID_SESSION'));
  END IF;
  turn := p->'turns'->-1;
  IF turn ? 'turnId' THEN
    SELECT * INTO sess FROM public.anxinya_agent_sessions WHERE family_code = code AND session_id = sid;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(sess.turns) t WHERE t->>'turnId' = turn->>'turnId') THEN
      RETURN jsonb_build_object('ok',true,'familyCode',code,'sessionId',sid);
    END IF;
    -- A replica's input history may predate another completed turn. Append to the locked value.
    p := p || jsonb_build_object(
      'messages', anxinya_agent_private.tail(coalesce(sess.messages,'[]') || anxinya_agent_private.tail(p->'messages',2),24),
      'turns', anxinya_agent_private.tail(coalesce(sess.turns,'[]') || jsonb_build_array(turn),
        least(1000,greatest(12,jsonb_array_length(p->'turns')))));
  END IF;
  result := anxinya_agent_private.anxinya_family_agent_rpc(p - 'pendingTurns');
  IF result ? 'error' OR turn IS NULL THEN RETURN result; END IF;
  INSERT INTO anxinya_agent_private.pending_turns(family_code,session_id,turn) VALUES(code,sid,turn);
  SELECT count(*) INTO pending FROM anxinya_agent_private.pending_turns WHERE family_code = code;
  SELECT max(t.id), jsonb_agg(t.turn || jsonb_build_object('sessionId',t.session_id) ORDER BY t.id)
    INTO through_id, batch FROM (SELECT q.id,q.turn,q.session_id FROM anxinya_agent_private.pending_turns q
      WHERE q.family_code = code ORDER BY q.id LIMIT 16) t;
  RETURN result || jsonb_build_object('pendingTurns',pending,'throughId',through_id,'reflectionTurns',batch);
END;
$$;
REVOKE ALL ON FUNCTION public.anxinya_family_agent_rpc(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.anxinya_family_agent_rpc(jsonb) TO authenticated, service_role;

CREATE FUNCTION public.anxinya_platform_admin_rpc(payload jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  action text := payload->>'action';
  current_config jsonb;
  content_before text;
BEGIN
  IF coalesce(auth.role(),'') <> 'service_role' THEN RAISE EXCEPTION 'ADMIN_FORBIDDEN'; END IF;
  IF action IN ('saveConfig','writeSkill','seedSkills','rollbackEvolution') THEN
    INSERT INTO public.anxinya_platform_config(id) VALUES(1) ON CONFLICT DO NOTHING;
    SELECT config INTO current_config FROM public.anxinya_platform_config WHERE id = 1 FOR UPDATE;
    IF action = 'saveConfig' AND (payload->'config') ? 'revision'
        AND (payload->'config'->>'revision')::bigint <> coalesce((current_config->>'revision')::bigint,0) + 1 THEN
      RETURN jsonb_build_object('error',jsonb_build_object('code','WRITE_CONFLICT'));
    END IF;
    IF action = 'writeSkill' AND payload ? 'beforeContent' THEN
      SELECT content INTO content_before FROM public.anxinya_platform_skills WHERE name = payload->>'name';
      IF coalesce(content_before,'') <> payload->>'beforeContent' THEN
        RETURN jsonb_build_object('error',jsonb_build_object('code','WRITE_CONFLICT'));
      END IF;
    END IF;
  END IF;
  RETURN anxinya_agent_private.anxinya_platform_admin_rpc(payload);
END;
$$;
REVOKE ALL ON FUNCTION public.anxinya_platform_admin_rpc(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anxinya_platform_admin_rpc(jsonb) TO service_role;
COMMIT;
