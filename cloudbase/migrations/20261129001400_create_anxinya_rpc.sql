CREATE OR REPLACE FUNCTION public.anxinya_valid_code(p_raw text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_code text := upper(btrim(coalesce(p_raw, '')));
BEGIN
  IF v_code ~ '^[A-Z0-9]{8}$' AND v_code ~ '[A-Z]' AND v_code ~ '[0-9]' THEN
    RETURN v_code;
  END IF;
  RETURN '';
END;
$$;

CREATE OR REPLACE FUNCTION public.anxinya_generate_code()
RETURNS text
LANGUAGE plpgsql
VOLATILE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_chars constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_out text;
  i int;
BEGIN
  LOOP
    v_out := '';
    FOR i IN 1..8 LOOP
      v_out := v_out || substr(v_chars, floor(random() * length(v_chars))::int + 1, 1);
    END LOOP;
    IF public.anxinya_valid_code(v_out) <> '' THEN
      RETURN v_out;
    END IF;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.anxinya_member_id(p_code text, p_openid text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT substr(encode(sha256(convert_to('member:' || p_code || ':' || p_openid, 'UTF8')), 'hex'), 1, 32);
$$;

CREATE OR REPLACE FUNCTION public.anxinya_normalize_member(
  p_input jsonb,
  p_prev_role text DEFAULT NULL,
  p_prev_nickname text DEFAULT NULL,
  p_prev_prefs jsonb DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_roles constant text[] := ARRAY['妈妈', '爸爸', '奶奶', '外婆', '爷爷', '外公', '月嫂/育儿嫂', '其他'];
  v_filters constant text[] := ARRAY['全部', '喝奶', '便尿', '睡眠'];
  v_volumes constant int[] := ARRAY[90, 120, 150, 180];
  v_in jsonb := coalesce(p_input, '{}'::jsonb);
  v_in_prefs jsonb := coalesce(v_in->'prefs', '{}'::jsonb);
  v_merged_prefs jsonb := coalesce(p_prev_prefs, '{}'::jsonb) || v_in_prefs;
  v_role text;
  v_is_elder boolean;
  v_large boolean;
  v_haptic boolean;
  v_ml int;
  v_filter text;
  v_fallback_name text;
  v_nickname text;
BEGIN
  IF (v_in->>'role') = ANY(v_roles) THEN
    v_role := v_in->>'role';
  ELSIF p_prev_role = ANY(v_roles) THEN
    v_role := p_prev_role;
  ELSE
    v_role := '妈妈';
  END IF;

  v_is_elder := v_role = ANY(ARRAY['奶奶', '外婆', '爷爷', '外公']);

  IF v_role IS DISTINCT FROM p_prev_role AND v_is_elder AND jsonb_typeof(v_in_prefs->'large') <> 'boolean' THEN
    v_large := true;
  ELSIF jsonb_typeof(v_merged_prefs->'large') = 'boolean' THEN
    v_large := (v_merged_prefs->>'large')::boolean;
  ELSE
    v_large := v_is_elder;
  END IF;

  IF jsonb_typeof(v_merged_prefs->'haptic') = 'boolean' THEN
    v_haptic := (v_merged_prefs->>'haptic')::boolean;
  ELSE
    v_haptic := true;
  END IF;

  BEGIN
    v_ml := (v_merged_prefs->>'defaultBottleMl')::int;
  EXCEPTION WHEN OTHERS THEN
    v_ml := 120;
  END;
  IF NOT (v_ml = ANY(v_volumes)) THEN
    v_ml := 120;
  END IF;

  IF (v_merged_prefs->>'defaultFilter') = ANY(v_filters) THEN
    v_filter := v_merged_prefs->>'defaultFilter';
  ELSE
    v_filter := '全部';
  END IF;

  IF p_prev_nickname IS NOT NULL AND p_prev_nickname <> '' AND p_prev_nickname IS DISTINCT FROM p_prev_role THEN
    v_fallback_name := p_prev_nickname;
  ELSE
    v_fallback_name := v_role;
  END IF;

  IF v_in ? 'nickname' AND jsonb_typeof(v_in->'nickname') <> 'null' THEN
    v_nickname := left(btrim(v_in->>'nickname'), 16);
  ELSE
    v_nickname := left(btrim(v_fallback_name), 16);
  END IF;
  IF v_nickname = '' THEN
    v_nickname := v_role;
  END IF;

  RETURN jsonb_build_object(
    'role', v_role,
    'nickname', v_nickname,
    'prefs', jsonb_build_object(
      'large', v_large,
      'haptic', v_haptic,
      'defaultBottleMl', v_ml,
      'defaultFilter', v_filter
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.anxinya_validate_media(p_code text, p_snapshot jsonb)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_baby jsonb;
  v_rec jsonb;
  v_day_kv record;
  v_meal jsonb;
  v_val text;
  v_pattern text := '^cloud://[A-Za-z0-9_-]+/anxinya/' || p_code || '/anxinya-[A-Za-z0-9-]+\.[A-Za-z0-9]+$';
BEGIN
  IF jsonb_typeof(p_snapshot->'babies') <> 'array' THEN
    RETURN false;
  END IF;

  FOR v_baby IN SELECT value FROM jsonb_array_elements(p_snapshot->'babies') LOOP
    IF jsonb_typeof(v_baby->'records') = 'array' THEN
      FOR v_rec IN SELECT value FROM jsonb_array_elements(v_baby->'records') LOOP
        FOREACH v_val IN ARRAY ARRAY[coalesce(v_rec->>'photo', ''), coalesce(v_rec->>'audio', '')] LOOP
          IF v_val <> '' AND v_val !~ '^/assets/[\w-]+\.\w+$' AND v_val !~ v_pattern THEN
            RETURN false;
          END IF;
        END LOOP;
      END LOOP;
    END IF;

    IF jsonb_typeof(v_baby->'days') = 'object' THEN
      FOR v_day_kv IN SELECT key, value FROM jsonb_each(v_baby->'days') LOOP
        IF jsonb_typeof(v_day_kv.value->'meals') = 'array' THEN
          FOR v_meal IN SELECT value FROM jsonb_array_elements(v_day_kv.value->'meals') LOOP
            v_val := coalesce(v_meal->>'photo', '');
            IF v_val <> '' AND v_val !~ '^/assets/[\w-]+\.\w+$' AND v_val !~ v_pattern THEN
              RETURN false;
            END IF;
          END LOOP;
        END IF;
      END LOOP;
    END IF;
  END LOOP;

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.anxinya_extract_media(p_code text, p_snapshot jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_baby jsonb;
  v_rec jsonb;
  v_day_kv record;
  v_meal jsonb;
  v_val text;
  v_pattern text := '^cloud://[A-Za-z0-9_-]+/anxinya/' || p_code || '/anxinya-[A-Za-z0-9-]+\.[A-Za-z0-9]+$';
  v_set text[] := ARRAY[]::text[];
BEGIN
  IF jsonb_typeof(p_snapshot->'babies') = 'array' THEN
    FOR v_baby IN SELECT value FROM jsonb_array_elements(p_snapshot->'babies') LOOP
      IF jsonb_typeof(v_baby->'records') = 'array' THEN
        FOR v_rec IN SELECT value FROM jsonb_array_elements(v_baby->'records') LOOP
          FOREACH v_val IN ARRAY ARRAY[coalesce(v_rec->>'photo', ''), coalesce(v_rec->>'audio', '')] LOOP
            IF v_val ~ v_pattern AND NOT (v_val = ANY(v_set)) THEN
              v_set := array_append(v_set, v_val);
            END IF;
          END LOOP;
        END LOOP;
      END IF;
      IF jsonb_typeof(v_baby->'days') = 'object' THEN
        FOR v_day_kv IN SELECT key, value FROM jsonb_each(v_baby->'days') LOOP
          IF jsonb_typeof(v_day_kv.value->'meals') = 'array' THEN
            FOR v_meal IN SELECT value FROM jsonb_array_elements(v_day_kv.value->'meals') LOOP
              v_val := coalesce(v_meal->>'photo', '');
              IF v_val ~ v_pattern AND NOT (v_val = ANY(v_set)) THEN
                v_set := array_append(v_set, v_val);
              END IF;
            END LOOP;
          END IF;
        END LOOP;
      END IF;
    END LOOP;
  END IF;
  RETURN to_jsonb(v_set);
END;
$$;

CREATE OR REPLACE FUNCTION public.anxinya_snapshot_names(p_snapshot jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_baby jsonb;
  v_name text;
  v_names text[] := ARRAY[]::text[];
  v_joined text;
BEGIN
  IF jsonb_typeof(p_snapshot->'babies') = 'array' THEN
    FOR v_baby IN SELECT value FROM jsonb_array_elements(p_snapshot->'babies') LOOP
      v_name := left(coalesce(nullif(btrim(v_baby->>'name'), ''), '宝宝'), 16);
      v_names := array_append(v_names, v_name);
    END LOOP;
  END IF;
  v_joined := array_to_string(v_names, '、');
  IF v_joined = '' THEN
    v_joined := '我的家庭';
  END IF;
  RETURN jsonb_build_object('baby_names', to_jsonb(v_names), 'family_name', v_joined);
END;
$$;

CREATE OR REPLACE FUNCTION public.anxinya_build_result(p_code text, p_openid text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me public.anxinya_members%ROWTYPE;
  v_fam public.anxinya_families%ROWTYPE;
  v_members jsonb;
BEGIN
  SELECT * INTO v_me
  FROM public.anxinya_members
  WHERE member_id = public.anxinya_member_id(p_code, p_openid)
    AND family_code = p_code
    AND openid = p_openid;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', jsonb_build_object('code', 'FORBIDDEN', 'message', '请先确认加入该家庭'));
  END IF;

  SELECT * INTO v_fam
  FROM public.anxinya_families
  WHERE family_code = p_code;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', jsonb_build_object('code', 'NOT_FOUND', 'message', '未找到这个家庭码'));
  END IF;

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object('id', m.member_id, 'role', m.role, 'nickname', m.nickname)
      ORDER BY m.member_id ASC
    ),
    '[]'::jsonb
  )
  INTO v_members
  FROM public.anxinya_members m
  WHERE m.family_code = p_code;

  RETURN jsonb_build_object(
    'openid', p_openid,
    'activeFamilyCode', p_code,
    'familyCode', p_code,
    'familyName', v_fam.family_name,
    'babyNames', v_fam.baby_names,
    'revision', v_fam.revision,
    'member', jsonb_build_object(
      'id', v_me.member_id,
      'role', v_me.role,
      'nickname', v_me.nickname,
      'prefs', v_me.prefs
    ),
    'members', v_members,
    'snapshot', v_fam.snapshot,
    'mediaFiles', public.anxinya_extract_media(p_code, v_fam.snapshot)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.anxinya_valid_storage_object(p_bucket text, p_name text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_code text;
BEGIN
  IF p_bucket <> 'anxinya' OR p_name IS NULL THEN
    RETURN false;
  END IF;
  IF p_name !~ '^[A-Z0-9]{8}/anxinya-[A-Za-z0-9-]+\.[A-Za-z0-9]+$' THEN
    RETURN false;
  END IF;
  v_code := split_part(p_name, '/', 1);
  RETURN EXISTS (SELECT 1 FROM public.anxinya_families f WHERE f.family_code = v_code);
END;
$$;

CREATE OR REPLACE FUNCTION public.anxinya_rpc(payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_payload jsonb := coalesce(payload, '{}'::jsonb);
  v_token text := btrim(coalesce(v_payload->>'clientToken', ''));
  v_action text := coalesce(v_payload->>'action', '');
  v_openid text;
  v_code text;
  v_preferred text;
  v_member_input jsonb;
  v_profile jsonb;
  v_fam public.anxinya_families%ROWTYPE;
  v_prev public.anxinya_members%ROWTYPE;
  v_receipt_id text;
  v_existing_code text;
  v_candidate text;
  v_snapshot jsonb;
  v_names jsonb;
  v_expected_rev bigint;
  v_families jsonb;
  v_count int;
  v_base jsonb;
  i int;
BEGIN
  IF v_token = '' OR v_token !~ '^[A-Za-z0-9._-]{24,256}$' THEN
    RETURN jsonb_build_object('error', jsonb_build_object('code', 'UNAUTHENTICATED', 'message', '需要微信身份'));
  END IF;

  v_openid := 'tcb_' || substr(
    encode(sha256(convert_to('anxinya:sprout:pepper:v1:' || v_token, 'UTF8')), 'hex'),
    1,
    28
  );

  v_member_input := coalesce(
    v_payload->'member',
    jsonb_build_object(
      'role', v_payload->'role',
      'nickname', v_payload->'nickname',
      'prefs', v_payload->'prefs'
    )
  );

  IF v_action = 'createFamily' THEN
    v_receipt_id := substr(
      encode(
        sha256(
          convert_to(
            'creation:' || v_openid || ':' || left(coalesce(nullif(v_payload->>'creationId', ''), gen_random_uuid()::text), 128),
            'UTF8'
          )
        ),
        'hex'
      ),
      1,
      32
    );

    SELECT r.family_code INTO v_existing_code
    FROM public.anxinya_creation_receipts r
    WHERE r.receipt_id = v_receipt_id AND r.openid = v_openid;

    IF FOUND THEN
      RETURN public.anxinya_build_result(v_existing_code, v_openid);
    END IF;

    v_snapshot := v_payload->'snapshot';
    IF jsonb_typeof(v_snapshot->'babies') <> 'array' OR jsonb_array_length(v_snapshot->'babies') = 0 THEN
      RETURN jsonb_build_object('error', jsonb_build_object('code', 'INVALID_SNAPSHOT', 'message', '家庭至少需要一份宝宝档案'));
    END IF;

    v_names := public.anxinya_snapshot_names(v_snapshot);
    v_code := public.anxinya_valid_code(v_payload->>'familyCode');
    IF v_code ~ '^[A-HJ-NP-Z2-9]{8}$' THEN
      v_candidate := v_code;
    ELSE
      v_candidate := public.anxinya_generate_code();
    END IF;

    FOR i IN 1..20 LOOP
      IF NOT public.anxinya_validate_media(v_candidate, v_snapshot) THEN
        RETURN jsonb_build_object('error', jsonb_build_object('code', 'INVALID_MEDIA', 'message', '媒体文件不属于当前家庭'));
      END IF;

      INSERT INTO public.anxinya_families (family_code, family_name, baby_names, snapshot, revision)
      VALUES (
        v_candidate,
        v_names->>'family_name',
        v_names->'baby_names',
        v_snapshot,
        1
      )
      ON CONFLICT (family_code) DO NOTHING;

      IF FOUND THEN
        v_profile := public.anxinya_normalize_member(v_member_input);
        INSERT INTO public.anxinya_members (member_id, family_code, openid, role, nickname, prefs)
        VALUES (
          public.anxinya_member_id(v_candidate, v_openid),
          v_candidate,
          v_openid,
          v_profile->>'role',
          v_profile->>'nickname',
          v_profile->'prefs'
        )
        ON CONFLICT (member_id) DO UPDATE
        SET role = EXCLUDED.role,
            nickname = EXCLUDED.nickname,
            prefs = EXCLUDED.prefs,
            updated_at = now();

        INSERT INTO public.anxinya_creation_receipts (receipt_id, openid, family_code)
        VALUES (v_receipt_id, v_openid, v_candidate)
        ON CONFLICT (receipt_id) DO NOTHING;

        RETURN public.anxinya_build_result(v_candidate, v_openid);
      END IF;

      v_candidate := public.anxinya_generate_code();
    END LOOP;

    RETURN jsonb_build_object('error', jsonb_build_object('code', 'CODE_BUSY', 'message', '请重试生成家庭码'));
  END IF;

  v_code := public.anxinya_valid_code(v_payload->>'familyCode');

  IF v_action = 'bootstrap' THEN
    SELECT coalesce(
      jsonb_agg(
        jsonb_build_object(
          'familyCode', f.family_code,
          'familyName', f.family_name,
          'babyNames', f.baby_names
        )
        ORDER BY m.member_id ASC
      ),
      '[]'::jsonb
    )
    INTO v_families
    FROM public.anxinya_members m
    JOIN public.anxinya_families f ON f.family_code = m.family_code
    WHERE m.openid = v_openid;

    IF coalesce(v_payload->>'familyCode', '') <> '' THEN
      IF v_code = '' OR NOT EXISTS (
        SELECT 1 FROM public.anxinya_members m WHERE m.family_code = v_code AND m.openid = v_openid
      ) THEN
        RETURN jsonb_build_object('error', jsonb_build_object('code', 'FORBIDDEN', 'message', '请先确认加入该家庭'));
      END IF;
    END IF;

    v_preferred := public.anxinya_valid_code(v_payload->>'preferredFamilyCode');
    IF v_code = '' THEN
      SELECT m.family_code INTO v_code
      FROM public.anxinya_members m
      WHERE m.openid = v_openid AND m.family_code = v_preferred
      LIMIT 1;
    END IF;
    IF coalesce(v_code, '') = '' THEN
      SELECT m.family_code INTO v_code
      FROM public.anxinya_members m
      WHERE m.openid = v_openid
      ORDER BY m.member_id ASC
      LIMIT 1;
    END IF;

    IF coalesce(v_code, '') = '' THEN
      RETURN jsonb_build_object(
        'openid', v_openid,
        'families', v_families,
        'activeFamilyCode', '',
        'member', null,
        'members', '[]'::jsonb,
        'snapshot', null
      );
    END IF;

    v_base := public.anxinya_build_result(v_code, v_openid);
    IF v_base ? 'error' THEN
      RETURN v_base;
    END IF;
    RETURN v_base || jsonb_build_object('families', v_families);
  END IF;

  IF v_code = '' THEN
    RETURN jsonb_build_object('error', jsonb_build_object('code', 'INVALID_CODE', 'message', '请输入含数字和字母的8位家庭码'));
  END IF;

  IF v_action = 'previewFamily' THEN
    SELECT * INTO v_fam FROM public.anxinya_families WHERE family_code = v_code;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('error', jsonb_build_object('code', 'NOT_FOUND', 'message', '未找到这个家庭码'));
    END IF;
    SELECT count(*)::int INTO v_count FROM public.anxinya_members WHERE family_code = v_code;
    RETURN jsonb_build_object(
      'familyCode', v_code,
      'familyName', v_fam.family_name,
      'babyNames', v_fam.baby_names,
      'memberCount', v_count
    );
  END IF;

  IF v_action = 'joinFamily' THEN
    SELECT * INTO v_fam FROM public.anxinya_families WHERE family_code = v_code;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('error', jsonb_build_object('code', 'NOT_FOUND', 'message', '未找到这个家庭码'));
    END IF;

    SELECT * INTO v_prev
    FROM public.anxinya_members
    WHERE member_id = public.anxinya_member_id(v_code, v_openid);

    IF FOUND THEN
      v_profile := public.anxinya_normalize_member(v_member_input, v_prev.role, v_prev.nickname, v_prev.prefs);
    ELSE
      v_profile := public.anxinya_normalize_member(v_member_input);
    END IF;

    INSERT INTO public.anxinya_members (member_id, family_code, openid, role, nickname, prefs)
    VALUES (
      public.anxinya_member_id(v_code, v_openid),
      v_code,
      v_openid,
      v_profile->>'role',
      v_profile->>'nickname',
      v_profile->'prefs'
    )
    ON CONFLICT (member_id) DO UPDATE
    SET role = EXCLUDED.role,
        nickname = EXCLUDED.nickname,
        prefs = EXCLUDED.prefs,
        updated_at = now();

    RETURN public.anxinya_build_result(v_code, v_openid);
  END IF;

  IF v_action = 'updateMember' THEN
    SELECT * INTO v_prev
    FROM public.anxinya_members
    WHERE member_id = public.anxinya_member_id(v_code, v_openid)
      AND family_code = v_code
      AND openid = v_openid;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('error', jsonb_build_object('code', 'FORBIDDEN', 'message', '请先确认加入该家庭'));
    END IF;

    v_profile := public.anxinya_normalize_member(v_member_input, v_prev.role, v_prev.nickname, v_prev.prefs);
    UPDATE public.anxinya_members
    SET role = v_profile->>'role',
        nickname = v_profile->>'nickname',
        prefs = v_profile->'prefs',
        updated_at = now()
    WHERE member_id = v_prev.member_id;

    RETURN public.anxinya_build_result(v_code, v_openid);
  END IF;

  IF v_action = 'getFamilyState' THEN
    RETURN public.anxinya_build_result(v_code, v_openid);
  END IF;

  IF v_action = 'saveFamilySnapshot' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.anxinya_members m
      WHERE m.member_id = public.anxinya_member_id(v_code, v_openid)
        AND m.family_code = v_code
        AND m.openid = v_openid
    ) THEN
      RETURN jsonb_build_object('error', jsonb_build_object('code', 'FORBIDDEN', 'message', '请先确认加入该家庭'));
    END IF;

    v_snapshot := v_payload->'snapshot';
    IF v_snapshot IS NULL THEN
      RETURN public.anxinya_build_result(v_code, v_openid);
    END IF;

    IF jsonb_typeof(v_snapshot->'babies') <> 'array' OR jsonb_array_length(v_snapshot->'babies') = 0 THEN
      RETURN jsonb_build_object('error', jsonb_build_object('code', 'INVALID_SNAPSHOT', 'message', '家庭至少需要一份宝宝档案'));
    END IF;

    IF NOT public.anxinya_validate_media(v_code, v_snapshot) THEN
      RETURN jsonb_build_object('error', jsonb_build_object('code', 'INVALID_MEDIA', 'message', '媒体文件不属于当前家庭'));
    END IF;

    SELECT * INTO v_fam
    FROM public.anxinya_families
    WHERE family_code = v_code
    FOR UPDATE;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('error', jsonb_build_object('code', 'NOT_FOUND', 'message', '未找到这个家庭码'));
    END IF;

    IF v_payload ? 'expectedRevision' AND jsonb_typeof(v_payload->'expectedRevision') = 'number' THEN
      v_expected_rev := (v_payload->>'expectedRevision')::bigint;
      IF v_fam.revision <> v_expected_rev THEN
        RETURN jsonb_build_object(
          'conflict', true,
          'revision', v_fam.revision,
          'snapshot', v_fam.snapshot
        );
      END IF;
    END IF;

    v_names := public.anxinya_snapshot_names(v_snapshot);
    UPDATE public.anxinya_families
    SET snapshot = v_snapshot,
        family_name = v_names->>'family_name',
        baby_names = v_names->'baby_names',
        revision = v_fam.revision + 1,
        updated_at = now()
    WHERE family_code = v_code;

    RETURN public.anxinya_build_result(v_code, v_openid);
  END IF;

  RETURN jsonb_build_object('error', jsonb_build_object('code', 'INVALID_ACTION', 'message', '未知操作'));
END;
$$;

REVOKE ALL ON FUNCTION public.anxinya_build_result(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.anxinya_rpc(jsonb) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.anxinya_valid_storage_object(text, text) TO anon, authenticated, service_role;
