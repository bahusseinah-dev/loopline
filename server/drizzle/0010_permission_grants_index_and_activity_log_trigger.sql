-- Written by hand, because Drizzle cannot express these two.

-- A permission is active only once per person and team. `team_id` is null for `invite_members`, and
-- without NULLS NOT DISTINCT two nulls would count as different.
CREATE UNIQUE INDEX "permission_grants_active_unique" ON "permission_grants" USING btree ("membership_id","permission","team_id") NULLS NOT DISTINCT WHERE "permission_grants"."revoked_at" is null;--> statement-breakpoint
-- A log that can be changed proves nothing, so rows are only ever added (D93).
CREATE FUNCTION "refuse_log_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'rows of % cannot be changed or deleted', TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation', TABLE = TG_TABLE_NAME;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "activity_log_only_added" BEFORE UPDATE OR DELETE ON "activity_log"
  FOR EACH ROW EXECUTE FUNCTION "refuse_log_change"();
