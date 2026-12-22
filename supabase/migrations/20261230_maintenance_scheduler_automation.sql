-- 20261230_maintenance_scheduler_automation.sql
-- 维护排期自动化（基于 system_settings.maintenance_schedules + pg_cron）：
-- 1. fn_internal_evaluate_maintenance_schedules(): 自动检测一次性/每周重复维护窗口，到点开启/结束维护模式
--    - 开启维护模式时会触发 trg_system_settings_maintenance_cleanup 自动销毁所有活跃语音房与乐音房并 Realtime 拦截在线用户
--    - 仅自动关闭由 scheduler 自身开启的维护窗口（source = 'scheduler' 且 activeScheduleId 匹配），绝不误关管理员手动开启的维护模式
-- 2. rpc_evaluate_maintenance_schedules(): 供管理员在后台立即触发一次排期同步检查
-- 3. rpc_get_maintenance_scheduler_status(): 查询 pg_cron 是否就绪及最近一次执行状态
-- 4. 若当前数据库已启用 pg_cron，幂等注册每分钟执行一次的定时任务 omnige-maintenance-scheduler

CREATE OR REPLACE FUNCTION public.fn_internal_evaluate_maintenance_schedules(
  p_now TIMESTAMPTZ DEFAULT NOW()
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_schedules_raw JSONB;
  v_items JSONB := '[]'::jsonb;
  v_new_items JSONB := '[]'::jsonb;
  v_item JSONB;
  v_maint JSONB := '{}'::jsonb;
  v_maint_enabled BOOLEAN := false;
  v_maint_source TEXT := '';
  v_maint_active_id TEXT := '';
  v_allow_admin BOOLEAN := true;

  v_matched_item JSONB := NULL;
  v_matched_end TIMESTAMPTZ := NULL;
  v_start_ts TIMESTAMPTZ;
  v_end_ts TIMESTAMPTZ;
  v_duration INTERVAL;
  v_repeat_weekly BOOLEAN;
  v_repeat_days JSONB;
  v_is_active BOOLEAN;
  v_is_executed BOOLEAN;
  v_item_id TEXT;

  v_now_local TIMESTAMP;
  v_start_local TIMESTAMP;
  v_end_local TIMESTAMP;
  v_tz TEXT;
  v_now_dow INT;
  v_prev_dow INT;
  v_start_tod INTERVAL;
  v_end_tod INTERVAL;
  v_now_tod INTERVAL;
  v_day_matches BOOLEAN;
  v_cross_midnight BOOLEAN;
  v_in_window BOOLEAN;
  v_candidate_end TIMESTAMPTZ;
  v_items_changed BOOLEAN := false;
  v_action TEXT := 'noop';
BEGIN
  SELECT value INTO v_schedules_raw
  FROM public.system_settings
  WHERE key = 'maintenance_schedules';

  IF v_schedules_raw IS NOT NULL AND jsonb_typeof(v_schedules_raw -> 'items') = 'array' THEN
    v_items := v_schedules_raw -> 'items';
  END IF;

  SELECT value INTO v_maint
  FROM public.system_settings
  WHERE key = 'maintenance';
  v_maint := COALESCE(v_maint, '{}'::jsonb);

  v_maint_enabled := COALESCE((v_maint ->> 'enabled')::BOOLEAN, false);
  v_maint_source := COALESCE(v_maint ->> 'source', '');
  v_maint_active_id := COALESCE(v_maint ->> 'activeScheduleId', '');
  v_allow_admin := COALESCE(
    CASE WHEN v_maint ? 'allow_admin_during_maintenance' THEN (v_maint ->> 'allow_admin_during_maintenance')::BOOLEAN ELSE NULL END,
    CASE WHEN v_maint ? 'exemptAdmin' THEN (v_maint ->> 'exemptAdmin')::BOOLEAN ELSE NULL END,
    true
  );

  FOR v_item IN SELECT value FROM jsonb_array_elements(v_items)
  LOOP
    v_in_window := false;
    v_candidate_end := NULL;
    v_item_id := COALESCE(v_item ->> '_id', '');
    v_is_active := COALESCE((v_item ->> 'isActive')::BOOLEAN, true);
    v_is_executed := COALESCE((v_item ->> 'isExecuted')::BOOLEAN, false);
    v_repeat_weekly := COALESCE((v_item ->> 'repeatWeekly')::BOOLEAN, false);
    v_repeat_days := COALESCE(v_item -> 'repeatDays', '[]'::jsonb);

    v_tz := NULLIF(BTRIM(COALESCE(v_item ->> 'timeZone', '')), '');
    IF v_tz IS NOT NULL THEN
      SELECT name INTO v_tz FROM pg_timezone_names WHERE name = v_tz LIMIT 1;
    END IF;
    v_tz := COALESCE(v_tz, 'Asia/Shanghai');

    v_now_local := p_now AT TIME ZONE v_tz;
    v_now_dow := EXTRACT(DOW FROM v_now_local)::INT;
    v_prev_dow := (v_now_dow + 6) % 7;
    v_now_tod := v_now_local - date_trunc('day', v_now_local);

    BEGIN
      v_start_ts := (v_item ->> 'startTime')::TIMESTAMPTZ;
      v_end_ts := (v_item ->> 'endTime')::TIMESTAMPTZ;
    EXCEPTION WHEN OTHERS THEN
      v_start_ts := NULL;
      v_end_ts := NULL;
    END;

    IF v_is_active AND v_start_ts IS NOT NULL AND v_end_ts IS NOT NULL AND v_end_ts > v_start_ts THEN
      IF v_repeat_weekly AND jsonb_typeof(v_repeat_days) = 'array' AND jsonb_array_length(v_repeat_days) > 0 THEN
        v_start_local := v_start_ts AT TIME ZONE v_tz;
        v_end_local := v_end_ts AT TIME ZONE v_tz;
        v_duration := v_end_ts - v_start_ts;
        v_start_tod := v_start_local - date_trunc('day', v_start_local);
        v_end_tod := v_end_local - date_trunc('day', v_end_local);
        v_cross_midnight := v_duration < INTERVAL '24 hours' AND v_end_tod < v_start_tod;

        IF NOT v_cross_midnight THEN
          SELECT EXISTS (
            SELECT 1 FROM jsonb_array_elements_text(v_repeat_days) AS d(val)
            WHERE d.val ~ '^[0-6]$' AND d.val::INT = v_now_dow
          ) INTO v_day_matches;

          IF v_day_matches AND v_now_tod >= v_start_tod AND v_now_tod <= (v_start_tod + LEAST(v_duration, INTERVAL '23 hours 59 minutes')) THEN
            v_in_window := true;
            v_candidate_end := (date_trunc('day', v_now_local) + v_start_tod + LEAST(v_duration, INTERVAL '23 hours 59 minutes')) AT TIME ZONE v_tz;
          END IF;
        ELSE
          -- 跨零点窗口（例如本地 23:30 - 次日 01:00）
          SELECT EXISTS (
            SELECT 1 FROM jsonb_array_elements_text(v_repeat_days) AS d(val)
            WHERE d.val ~ '^[0-6]$' AND d.val::INT = v_now_dow
          ) INTO v_day_matches;

          IF v_day_matches AND v_now_tod >= v_start_tod THEN
            v_in_window := true;
            v_candidate_end := (date_trunc('day', v_now_local) + v_start_tod + v_duration) AT TIME ZONE v_tz;
          ELSE
            SELECT EXISTS (
              SELECT 1 FROM jsonb_array_elements_text(v_repeat_days) AS d(val)
              WHERE d.val ~ '^[0-6]$' AND d.val::INT = v_prev_dow
            ) INTO v_day_matches;

            IF v_day_matches AND v_now_tod <= v_end_tod THEN
              v_in_window := true;
              v_candidate_end := (date_trunc('day', v_now_local) + v_end_tod) AT TIME ZONE v_tz;
            END IF;
          END IF;
        END IF;
      ELSIF NOT v_is_executed THEN
        IF p_now >= v_start_ts AND p_now <= v_end_ts THEN
          v_in_window := true;
          v_candidate_end := v_end_ts;
        ELSIF p_now > v_end_ts THEN
          -- 一次性计划已过期：标记为已执行，避免反复扫描
          v_item := v_item || jsonb_build_object('isExecuted', true, 'executedAt', p_now);
          v_items_changed := true;
        END IF;
      END IF;
    END IF;

    IF v_in_window AND v_matched_item IS NULL THEN
      v_matched_item := v_item;
      v_matched_end := v_candidate_end;
    END IF;

    v_new_items := v_new_items || jsonb_build_array(v_item);
  END LOOP;

  -- 若命中窗口，自动开启或刷新排期维护状态
  IF v_matched_item IS NOT NULL THEN
    IF NOT v_maint_enabled THEN
      INSERT INTO public.system_settings (key, value, updated_at)
      VALUES (
        'maintenance',
        COALESCE(v_maint, '{}'::jsonb) || jsonb_build_object(
          'enabled', true,
          'message', COALESCE(NULLIF(BTRIM(v_matched_item ->> 'message'), ''), '系统正在按计划维护中，请稍后再试。'),
          'estimatedEnd', v_matched_end,
          'allow_admin_during_maintenance', v_allow_admin,
          'exemptAdmin', v_allow_admin,
          'source', 'scheduler',
          'activeScheduleId', v_matched_item ->> '_id',
          'updatedAt', p_now
        ),
        p_now
      )
      ON CONFLICT (key) DO UPDATE SET
        value = EXCLUDED.value,
        updated_at = p_now;

      v_action := 'enabled';
    ELSIF v_maint_source = 'scheduler' AND v_maint_active_id <> COALESCE(v_matched_item ->> '_id', '') THEN
      UPDATE public.system_settings
      SET
        value = v_maint || jsonb_build_object(
          'message', COALESCE(NULLIF(BTRIM(v_matched_item ->> 'message'), ''), '系统正在按计划维护中，请稍后再试。'),
          'estimatedEnd', v_matched_end,
          'activeScheduleId', v_matched_item ->> '_id',
          'updatedAt', p_now
        ),
        updated_at = p_now
      WHERE key = 'maintenance';

      v_action := 'switched';
    END IF;
  -- 若无命中窗口，且当前维护是由 scheduler 开启的，则自动解除维护并标记一次性计划已执行
  ELSIF v_maint_enabled AND v_maint_source = 'scheduler' THEN
    UPDATE public.system_settings
    SET
      value = v_maint || jsonb_build_object(
        'enabled', false,
        'estimatedEnd', NULL,
        'source', 'scheduler_auto_end',
        'activeScheduleId', NULL,
        'updatedAt', p_now
      ),
      updated_at = p_now
    WHERE key = 'maintenance';

    v_action := 'disabled';
  END IF;

  IF v_items_changed THEN
    INSERT INTO public.system_settings (key, value, updated_at)
    VALUES ('maintenance_schedules', jsonb_build_object('items', v_new_items), p_now)
    ON CONFLICT (key) DO UPDATE SET
      value = EXCLUDED.value,
      updated_at = p_now;
  END IF;

  INSERT INTO public.system_settings (key, value, updated_at)
  VALUES (
    'maintenance_scheduler_state',
    jsonb_build_object(
      'lastRunAt', p_now,
      'lastAction', v_action,
      'activeScheduleId', CASE WHEN v_matched_item IS NOT NULL THEN v_matched_item ->> '_id' ELSE NULL END
    ),
    p_now
  )
  ON CONFLICT (key) DO UPDATE SET
    value = EXCLUDED.value,
    updated_at = p_now;

  RETURN jsonb_build_object(
    'ok', true,
    'action', v_action,
    'activeScheduleId', CASE WHEN v_matched_item IS NOT NULL THEN v_matched_item ->> '_id' ELSE NULL END,
    'checkedAt', p_now
  );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_internal_evaluate_maintenance_schedules(TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.rpc_evaluate_maintenance_schedules()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_role TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录后再操作';
  END IF;

  SELECT role INTO v_role FROM public.profiles WHERE id = v_uid;
  IF v_role NOT IN ('owner', 'super_admin', 'superadmin', 'admin') THEN
    RAISE EXCEPTION '仅管理员可触发维护排期检查';
  END IF;

  RETURN public.fn_internal_evaluate_maintenance_schedules(NOW());
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_evaluate_maintenance_schedules() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_evaluate_maintenance_schedules() TO authenticated;

CREATE OR REPLACE FUNCTION public.rpc_get_maintenance_scheduler_status()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_role TEXT;
  v_pg_cron_installed BOOLEAN := false;
  v_job_scheduled BOOLEAN := false;
  v_state JSONB := '{}'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION '请先登录后再操作';
  END IF;

  SELECT role INTO v_role FROM public.profiles WHERE id = v_uid;
  IF v_role NOT IN ('owner', 'super_admin', 'superadmin', 'admin') THEN
    RAISE EXCEPTION '仅管理员可查看维护排期状态';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM pg_extension WHERE extname = 'pg_cron'
  ) INTO v_pg_cron_installed;

  IF v_pg_cron_installed THEN
    BEGIN
      EXECUTE $q$
        SELECT EXISTS (
          SELECT 1 FROM cron.job WHERE jobname = 'omnige-maintenance-scheduler' AND active = true
        )
      $q$ INTO v_job_scheduled;
    EXCEPTION WHEN OTHERS THEN
      v_job_scheduled := false;
    END;
  END IF;

  SELECT COALESCE(value, '{}'::jsonb) INTO v_state
  FROM public.system_settings
  WHERE key = 'maintenance_scheduler_state';

  RETURN jsonb_build_object(
    'pgCronInstalled', v_pg_cron_installed,
    'jobScheduled', v_job_scheduled,
    'lastRunAt', v_state -> 'lastRunAt',
    'lastAction', COALESCE(v_state ->> 'lastAction', 'noop'),
    'activeScheduleId', v_state -> 'activeScheduleId'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_get_maintenance_scheduler_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_get_maintenance_scheduler_status() TO authenticated;

-- ============================================================
-- 注册 pg_cron 每分钟自动巡检任务（若扩展已启用）
-- ============================================================
DO $$
DECLARE
  v_existing_job_id BIGINT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    BEGIN
      EXECUTE $q$
        SELECT jobid FROM cron.job WHERE jobname = 'omnige-maintenance-scheduler' LIMIT 1
      $q$ INTO v_existing_job_id;

      IF v_existing_job_id IS NOT NULL THEN
        EXECUTE format('SELECT cron.unschedule(%s)', v_existing_job_id);
      END IF;

      EXECUTE $q$
        SELECT cron.schedule(
          'omnige-maintenance-scheduler',
          '* * * * *',
          'SELECT public.fn_internal_evaluate_maintenance_schedules(NOW());'
        )
      $q$;
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'pg_cron job registration skipped: %', SQLERRM;
    END;
  END IF;
END $$;
