-- DB-002: add six identity, company and audit CHECK constraints.
-- Additive only. No existing table, column, index, foreign key, default or enum change.
-- The commercial-company STIR CHECK uses an explicit whitespace set that matches
-- JavaScript trim(): space, tab, LF, CR, FF, VT and Unicode WhiteSpace/LineTerminator.

ALTER TABLE "users"
  ADD CONSTRAINT "users_deleted_at_status_check" CHECK (
    ("status" = 'deleted') = ("deleted_at" IS NOT NULL)
  );

ALTER TABLE "user_roles"
  ADD CONSTRAINT "user_roles_revoke_pair_check" CHECK (
    ("revoked_at" IS NULL) = ("revoked_by" IS NULL)
  );

ALTER TABLE "user_permissions"
  ADD CONSTRAINT "user_permissions_revoke_pair_check" CHECK (
    ("revoked_at" IS NULL) = ("revoked_by" IS NULL)
  );

ALTER TABLE "user_permissions"
  ADD CONSTRAINT "user_permissions_no_self_grant" CHECK (
    "user_id" <> "granted_by"
  );

ALTER TABLE "companies"
  ADD CONSTRAINT "companies_dealer_stir_required" CHECK (
    "type" <> 'dealer' OR (
      "stir" IS NOT NULL AND btrim(
        "stir",
        E' \t\n\r\f\x0B\u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF'
      ) <> ''
    )
  );

ALTER TABLE "audit_logs"
  ADD CONSTRAINT "audit_logs_actor_type_check" CHECK (
    ("actor_type" = 'user' AND "actor_user_id" IS NOT NULL)
    OR ("actor_type" = 'system' AND "actor_user_id" IS NULL)
  );
