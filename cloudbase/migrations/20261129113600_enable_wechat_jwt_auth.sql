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
  v_jwt_role text := coalesce(auth.role(), '');
  v_jwt_uid text := btrim(coalesce(auth.uid(), ''));
  v_openid text := '';
  v_legacy_openid text := '';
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
  IF v_jwt_role = 'authenticated' AND v_jwt_uid <> '' AND v_jwt_uid <> 'anon' THEN
    v_openid := v_jwt_uid;
    IF char_length(v_token) >= 24 AND char_length(v_token) <= 256 AND v_token ~ '^[A-Za-z0-9._-]+$' THEN
      v_legacy_openid := 'tcb_' || substr(
        encode(sha256(convert_to('anxinya:sprout:pepper:v1:' || v_token, 'UTF8')), 'hex'),
        1,
        28
      );
      IF EXISTS (SELECT 1 FROM public.anxinya_members m WHERE m.openid = v_legacy_openid) THEN
        INSERT INTO public.anxinya_members (member_id, family_code, openid, role, nickname, prefs, created_at, updated_at)
        SELECT
          public.anxinya_member_id(m.family_code, v_openid),
          m.family_code,
          v_openid,
          m.role,
          m.nickname,
          m.prefs,
          m.created_at,
          now()
        FROM public.anxinya_members m
        WHERE m.openid = v_legacy_openid
        ON CONFLICT (member_id) DO NOTHING;

        DELETE FROM public.anxinya_members WHERE openid = v_legacy_openid;
      END IF;

      UPDATE public.anxinya_creation_receipts
      SET openid = v_openid
      WHERE openid = v_legacy_openid;
    END IF;
  ELSIF char_length(v_token) >= 24 AND char_length(v_token) <= 256 AND v_token ~ '^[A-Za-z0-9._-]+$' THEN
    v_openid := 'tcb_' || substr(
      encode(sha256(convert_to('anxinya:sprout:pepper:v1:' || v_token, 'UTF8')), 'hex'),
      1,
      28
    );
  END IF;

  IF v_openid = '' THEN
    RETURN jsonb_build_object('error', jsonb_build_object('code', 'UNAUTHENTICATED', 'message', '需要微信身份'));
  END IF;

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

GRANT EXECUTE ON FUNCTION public.anxinya_rpc(jsonb) TO anon, authenticated, service_role;
