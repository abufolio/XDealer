import { describe, beforeAll, afterAll, beforeEach, it, expect } from 'vitest';
import { Pool } from 'pg';

const DATABASE_URL = process.env.DATABASE_URL ?? '';
if (DATABASE_URL.length === 0) {
  throw new Error('DATABASE_URL is required for PostgreSQL integration tests.');
}

type DatabaseErrorLike = { code?: string; constraint?: string };
type CatalogRow = { conname: string; tablename: string; convalidated: boolean; definition: string };
type IndexRow = { indexname: string; tablename: string; indexdef: string };

const FIXTURE_TIME = '2026-12-26T10:00:00.000Z';
const PAST = '2026-12-25T10:00:00.000Z';
const FUTURE = '2026-12-26T11:00:00.000Z';

function uuid(n: number): string {
  return `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

const NEW_CHECKS: Array<{ name: string; table: string }> = [
  { name: 'telegram_auth_challenges_status_check', table: 'telegram_auth_challenges' },
  { name: 'telegram_chats_language_check', table: 'telegram_chats' },
  { name: 'telegram_chats_block_timestamp_check', table: 'telegram_chats' },
  { name: 'telegram_chats_unlinked_pair_check', table: 'telegram_chats' },
  { name: 'telegram_webhook_updates_status_check', table: 'telegram_webhook_updates' },
  { name: 'telegram_webhook_updates_schema_version_check', table: 'telegram_webhook_updates' },
  { name: 'telegram_webhook_updates_attempt_count_check', table: 'telegram_webhook_updates' },
  { name: 'telegram_webhook_updates_fencing_token_check', table: 'telegram_webhook_updates' },
  { name: 'telegram_webhook_updates_identity_check', table: 'telegram_webhook_updates' },
  { name: 'telegram_webhook_updates_reason_code_check', table: 'telegram_webhook_updates' },
  { name: 'telegram_webhook_updates_reason_pair_check', table: 'telegram_webhook_updates' },
  { name: 'telegram_webhook_updates_terminal_pair_check', table: 'telegram_webhook_updates' },
  { name: 'telegram_webhook_updates_lease_pair_check', table: 'telegram_webhook_updates' },
  { name: 'telegram_webhook_updates_next_attempt_check', table: 'telegram_webhook_updates' },
  { name: 'telegram_webhook_updates_payload_object_check', table: 'telegram_webhook_updates' },
  { name: 'telegram_webhook_updates_update_id_check', table: 'telegram_webhook_updates' },
];

describe('Telegram Phase 1B.1 schema PostgreSQL integration', () => {
  let pool: Pool;

  beforeAll(() => {
    pool = new Pool({ connectionString: DATABASE_URL, max: 6 });
  });

  afterAll(async () => {
    await pool.end();
  });

  beforeEach(async () => {
    await pool.query(
      'TRUNCATE TABLE "telegram_webhook_updates", "telegram_chats", "audit_logs", "user_permissions", "user_roles", "dealer_offers", "products", "contact_events", "companies", "permissions", "roles", "users" CASCADE',
    );
  });

  async function seedUser(id: string, phone: string, deletedAt: string | null = null): Promise<void> {
    await pool.query(
      'INSERT INTO "users" ("id", "phone", "full_name", "status", "deleted_at", "updated_at") VALUES ($1, $2, $3, $4::"UserStatus", $5::timestamptz, $6::timestamptz)',
      [id, phone, `User ${id.slice(-4)}`, deletedAt === null ? 'active' : 'deleted', deletedAt, FIXTURE_TIME],
    );
  }

  async function insertChat(overrides: Record<string, unknown> = {}): Promise<void> {
    const row: Record<string, unknown> = {
      id: uuid(1),
      user_id: null,
      telegram_chat_id: 100001n,
      telegram_user_id: 200001n,
      language: null,
      bot_started_at: null,
      bot_blocked_at: null,
      notifications_enabled: false,
      last_interaction_at: FIXTURE_TIME,
      unlinked_at: null,
      created_at: FIXTURE_TIME,
      ...overrides,
    };
    await pool.query(
      `INSERT INTO "telegram_chats" ("id","user_id","telegram_chat_id","telegram_user_id","language","bot_started_at","bot_blocked_at","notifications_enabled","last_interaction_at","unlinked_at","created_at")
       VALUES ($1,$2::uuid,$3::bigint,$4::bigint,$5,$6::timestamptz,$7::timestamptz,$8,$9::timestamptz,$10::timestamptz,$11::timestamptz)`,
      [
        row.id,
        row.user_id,
        row.telegram_chat_id,
        row.telegram_user_id,
        row.language,
        row.bot_started_at,
        row.bot_blocked_at,
        row.notifications_enabled,
        row.last_interaction_at,
        row.unlinked_at,
        row.created_at,
      ],
    );
  }

  async function insertInbox(overrides: Record<string, unknown> = {}): Promise<void> {
    const row: Record<string, unknown> = {
      id: uuid(100),
      update_id: 500001n,
      update_type: 'message',
      schema_version: 1,
      event_type: 'command.start',
      reason_code: null,
      telegram_user_id: 300001n,
      telegram_chat_id: 400001n,
      callback_query_id: null,
      payload: {},
      status: 'received',
      attempt_count: 0,
      next_attempt_at: null,
      lease_owner: null,
      lease_expires_at: null,
      fencing_token: 0,
      received_at: FIXTURE_TIME,
      processing_started_at: null,
      terminal_at: null,
      last_error_code: null,
      ...overrides,
    };
    await pool.query(
      `INSERT INTO "telegram_webhook_updates" ("id","update_id","update_type","schema_version","event_type","reason_code","telegram_user_id","telegram_chat_id","callback_query_id","payload","status","attempt_count","next_attempt_at","lease_owner","lease_expires_at","fencing_token","received_at","processing_started_at","terminal_at","last_error_code")
       VALUES ($1,$2::bigint,$3,$4,$5,$6,$7::bigint,$8::bigint,$9,$10::jsonb,$11,$12,$13::timestamptz,$14,$15::timestamptz,$16::bigint,$17::timestamptz,$18::timestamptz,$19::timestamptz,$20)`,
      [
        row.id,
        row.update_id,
        row.update_type,
        row.schema_version,
        row.event_type,
        row.reason_code,
        row.telegram_user_id,
        row.telegram_chat_id,
        row.callback_query_id,
        JSON.stringify(row.payload),
        row.status,
        row.attempt_count,
        row.next_attempt_at,
        row.lease_owner,
        row.lease_expires_at,
        row.fencing_token,
        row.received_at,
        row.processing_started_at,
        row.terminal_at,
        row.last_error_code,
      ],
    );
  }

  async function expectPgError(
    sql: string,
    params: unknown[],
    code: string,
    constraint?: string,
  ): Promise<void> {
    let caught: unknown;
    try {
      await pool.query(sql, params);
    } catch (error) {
      caught = error;
    }
    expect(caught, `expected SQLSTATE ${code}`).toBeDefined();
    const error = caught as DatabaseErrorLike;
    expect(error.code).toBe(code);
    if (constraint !== undefined) {
      expect(error.constraint).toBe(constraint);
    }
  }

  async function expectInsertInboxError(
    overrides: Record<string, unknown>,
    code: string,
    constraint?: string,
  ): Promise<void> {
    const row: Record<string, unknown> = {
      id: uuid(900),
      update_id: 900001n,
      update_type: 'message',
      schema_version: 1,
      event_type: 'command.start',
      reason_code: null,
      telegram_user_id: 300001n,
      telegram_chat_id: 400001n,
      callback_query_id: null,
      payload: {},
      status: 'received',
      attempt_count: 0,
      next_attempt_at: null,
      lease_owner: null,
      lease_expires_at: null,
      fencing_token: 0,
      received_at: FIXTURE_TIME,
      processing_started_at: null,
      terminal_at: null,
      last_error_code: null,
      ...overrides,
    };
    await expectPgError(
      `INSERT INTO "telegram_webhook_updates" ("id","update_id","update_type","schema_version","event_type","reason_code","telegram_user_id","telegram_chat_id","callback_query_id","payload","status","attempt_count","next_attempt_at","lease_owner","lease_expires_at","fencing_token","received_at","processing_started_at","terminal_at","last_error_code")
       VALUES ($1,$2::bigint,$3,$4,$5,$6,$7::bigint,$8::bigint,$9,$10::jsonb,$11,$12,$13::timestamptz,$14,$15::timestamptz,$16::bigint,$17::timestamptz,$18::timestamptz,$19::timestamptz,$20)`,
      [
        row.id,
        row.update_id,
        row.update_type,
        row.schema_version,
        row.event_type,
        row.reason_code,
        row.telegram_user_id,
        row.telegram_chat_id,
        row.callback_query_id,
        JSON.stringify(row.payload),
        row.status,
        row.attempt_count,
        row.next_attempt_at,
        row.lease_owner,
        row.lease_expires_at,
        row.fencing_token,
        row.received_at,
        row.processing_started_at,
        row.terminal_at,
        row.last_error_code,
      ],
      code,
      constraint,
    );
  }

  describe('A. Schema inventory', () => {
    it('has exactly the two Telegram tables with exact 11 and 20 column inventories and native types', async () => {
      const columns = await pool.query<{ table_name: string; column_name: string; data_type: string; udt_name: string; is_nullable: string; column_default: string | null }>(
        `SELECT table_name, column_name, data_type, udt_name, is_nullable, column_default
           FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name IN ('telegram_chats', 'telegram_webhook_updates')
          ORDER BY table_name, ordinal_position`,
      );
      const chatColumns = columns.rows.filter((r) => r.table_name === 'telegram_chats');
      const inboxColumns = columns.rows.filter((r) => r.table_name === 'telegram_webhook_updates');
      expect(chatColumns.map((r) => r.column_name)).toEqual([
        'id', 'user_id', 'telegram_chat_id', 'telegram_user_id', 'language', 'bot_started_at',
        'bot_blocked_at', 'notifications_enabled', 'last_interaction_at', 'unlinked_at', 'created_at',
      ]);
      expect(inboxColumns.map((r) => r.column_name)).toEqual([
        'id', 'update_id', 'update_type', 'schema_version', 'event_type', 'reason_code',
        'telegram_user_id', 'telegram_chat_id', 'callback_query_id', 'payload', 'status',
        'attempt_count', 'next_attempt_at', 'lease_owner', 'lease_expires_at', 'fencing_token',
        'received_at', 'processing_started_at', 'terminal_at', 'last_error_code',
      ]);
      expect(chatColumns).toHaveLength(11);
      expect(inboxColumns).toHaveLength(20);
      const byName = new Map([...chatColumns, ...inboxColumns].map((r) => [`${r.table_name}.${r.column_name}`, r]));
      expect(byName.get('telegram_chats.id')?.udt_name).toBe('uuid');
      expect(byName.get('telegram_chats.telegram_chat_id')?.udt_name).toBe('int8');
      expect(byName.get('telegram_chats.language')?.udt_name).toBe('varchar');
      expect(byName.get('telegram_chats.last_interaction_at')?.column_default).toContain('clock_timestamp()');
      expect(byName.get('telegram_chats.notifications_enabled')?.column_default).toBe('false');
      expect(byName.get('telegram_chats.unlinked_at')?.is_nullable).toBe('YES');
      expect(byName.get('telegram_webhook_updates.payload')?.udt_name).toBe('jsonb');
      expect(byName.get('telegram_webhook_updates.payload')?.is_nullable).toBe('NO');
      expect(byName.get('telegram_webhook_updates.received_at')?.column_default).toContain('clock_timestamp()');
      expect(byName.get('telegram_webhook_updates.status')?.column_default).toContain('received');
      expect(byName.get('telegram_webhook_updates.attempt_count')?.column_default).toBe('0');
      expect(byName.get('telegram_webhook_updates.fencing_token')?.column_default).toBe('0');
    });

    it('has all 16 new CHECK constraints valid and exact 17 previous CHECK constraints preserved', async () => {
      const result = await pool.query<CatalogRow>(
        `SELECT con.conname, rel.relname AS tablename, con.convalidated, pg_get_constraintdef(con.oid) AS definition
           FROM pg_constraint con
           JOIN pg_class rel ON rel.oid = con.conrelid
           JOIN pg_namespace ns ON ns.oid = rel.relnamespace
          WHERE con.contype = 'c' AND ns.nspname = 'public'`,
      );
      const byName = new Map(result.rows.map((row) => [row.conname, row]));
      for (const expected of NEW_CHECKS) {
        const row = byName.get(expected.name);
        expect(row, expected.name).toBeDefined();
        expect(row?.tablename).toBe(expected.table);
        expect(row?.convalidated).toBe(true);
      }
      expect(result.rows).toHaveLength(33);
      const lease = byName.get('telegram_webhook_updates_lease_pair_check')?.definition ?? '';
      expect(lease).toContain("status");
      expect(lease).toContain('lease_owner');
      expect(lease).toContain('lease_expires_at');
    });

    it('has the expected 9 new indexes, partial predicates, expression index and FK actions', async () => {
      const indexes = await pool.query<IndexRow>(
        `SELECT c.relname AS indexname, t.relname AS tablename, pg_get_indexdef(i.indexrelid) AS indexdef
           FROM pg_index i
           JOIN pg_class c ON c.oid = i.indexrelid
           JOIN pg_class t ON t.oid = i.indrelid
           JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND t.relname IN ('telegram_chats', 'telegram_webhook_updates')
          ORDER BY c.relname`,
      );
      const byName = new Map(indexes.rows.map((r) => [r.indexname, r.indexdef]));
      expect(indexes.rows).toHaveLength(11); // 2 PK + 4 unique + 5 non-unique
      expect(byName.get('telegram_chats_telegram_chat_id_key')).toContain('UNIQUE INDEX');
      expect(byName.get('telegram_chats_telegram_user_id_key')).toContain('UNIQUE INDEX');
      expect(byName.get('telegram_chats_user_id_linked_unique')).toContain('WHERE (user_id IS NOT NULL)');
      expect(byName.get('telegram_chats_unlinked_at_idx')).toContain('WHERE (unlinked_at IS NOT NULL)');
      expect(byName.get('telegram_chats_guest_activity_idx')).toContain('WHERE ((user_id IS NULL) AND (unlinked_at IS NULL))');
      expect(byName.get('telegram_webhook_updates_update_id_key')).toContain('UNIQUE INDEX');
      expect(byName.get('telegram_webhook_updates_received_claim_idx')).toContain("COALESCE(next_attempt_at, received_at)");
      expect(byName.get('telegram_webhook_updates_received_claim_idx')).toContain("WHERE ((status)::text = 'received'::text)");
      expect(byName.get('telegram_webhook_updates_processing_lease_idx')).toContain("WHERE ((status)::text = 'processing'::text)");
      expect(byName.get('telegram_webhook_updates_terminal_cleanup_idx')).toContain("WHERE ((status)::text = ANY");
      expect(byName.get('telegram_webhook_updates_terminal_cleanup_idx')).toContain("terminal_at, id");

      const fk = await pool.query<{ conname: string; definition: string }>(
        `SELECT con.conname, pg_get_constraintdef(con.oid) AS definition
           FROM pg_constraint con
           JOIN pg_class rel ON rel.oid = con.conrelid
          WHERE con.contype = 'f' AND rel.relname = 'telegram_chats'`,
      );
      expect(fk.rows).toHaveLength(1);
      expect(fk.rows[0]?.conname).toBe('telegram_chats_user_id_fkey');
      expect(fk.rows[0]?.definition).toContain('FOREIGN KEY (user_id) REFERENCES users(id)');
      expect(fk.rows[0]?.definition).toContain('ON DELETE SET NULL');
      expect(fk.rows[0]?.definition).toContain('ON UPDATE CASCADE');
    });
  });

  describe('B. Chat identity and constraints', () => {
    it('accepts multiple distinct guest chats and both valid languages', async () => {
      await insertChat({ id: uuid(1), telegram_chat_id: 1001n, telegram_user_id: 2001n, language: 'uz-Latn' });
      await insertChat({ id: uuid(2), telegram_chat_id: 1002n, telegram_user_id: 2002n, language: 'ru' });
      await insertChat({ id: uuid(3), telegram_chat_id: 1003n, telegram_user_id: 2003n, language: null });
      const count = await pool.query<{ count: string }>('SELECT count(*) FROM "telegram_chats"');
      expect(count.rows[0]?.count).toBe('3');
    });

    it('rejects duplicate telegram_chat_id, telegram_user_id and linked user_id with SQLSTATE 23505', async () => {
      await seedUser(uuid(10), '+998900000010');
      await insertChat({ id: uuid(11), telegram_chat_id: 1001n, telegram_user_id: 2001n, user_id: uuid(10) });
      await expectInsertChatError({ id: uuid(12), telegram_chat_id: 1001n, telegram_user_id: 2002n }, '23505', 'telegram_chats_telegram_chat_id_key');
      await expectInsertChatError({ id: uuid(13), telegram_chat_id: 1002n, telegram_user_id: 2001n }, '23505', 'telegram_chats_telegram_user_id_key');
      await expectInsertChatError({ id: uuid(14), telegram_chat_id: 1003n, telegram_user_id: 2003n, user_id: uuid(10) }, '23505', 'telegram_chats_user_id_linked_unique');
    });

    async function expectInsertChatError(overrides: Record<string, unknown>, code: string, constraint?: string): Promise<void> {
      const row: Record<string, unknown> = {
        id: uuid(800),
        user_id: null,
        telegram_chat_id: 800001n,
        telegram_user_id: 800002n,
        language: null,
        bot_started_at: null,
        bot_blocked_at: null,
        notifications_enabled: false,
        last_interaction_at: FIXTURE_TIME,
        unlinked_at: null,
        created_at: FIXTURE_TIME,
        ...overrides,
      };
      await expectPgError(
        `INSERT INTO "telegram_chats" ("id","user_id","telegram_chat_id","telegram_user_id","language","bot_started_at","bot_blocked_at","notifications_enabled","last_interaction_at","unlinked_at","created_at")
         VALUES ($1,$2::uuid,$3::bigint,$4::bigint,$5,$6::timestamptz,$7::timestamptz,$8,$9::timestamptz,$10::timestamptz,$11::timestamptz)`,
        [row.id, row.user_id, row.telegram_chat_id, row.telegram_user_id, row.language, row.bot_started_at, row.bot_blocked_at, row.notifications_enabled, row.last_interaction_at, row.unlinked_at, row.created_at],
        code,
        constraint,
      );
    }

    it('enforces language allowlist, block timestamp order, unlinked pair and required Telegram identity', async () => {
      await seedUser(uuid(20), '+998900000020');
      await expectInsertChatError({ language: 'en' }, '23514', 'telegram_chats_language_check');
      await expectInsertChatError({ bot_started_at: FIXTURE_TIME, bot_blocked_at: PAST }, '23514', 'telegram_chats_block_timestamp_check');
      await insertChat({ id: uuid(21), telegram_chat_id: 1011n, telegram_user_id: 2011n, bot_started_at: PAST, bot_blocked_at: FIXTURE_TIME });
      await insertChat({ id: uuid(22), telegram_chat_id: 1012n, telegram_user_id: 2012n, bot_blocked_at: FIXTURE_TIME });
      await expectInsertChatError({ user_id: uuid(20), unlinked_at: FIXTURE_TIME }, '23514', 'telegram_chats_unlinked_pair_check');
      await expectInsertChatError({ telegram_chat_id: null }, '23502');
      await expectInsertChatError({ telegram_user_id: null }, '23502');
    });

    it('ON DELETE SET NULL clears user_id and does not invent linked state or set unlinked_at', async () => {
      await seedUser(uuid(30), '+998900000030');
      await insertChat({ id: uuid(31), telegram_chat_id: 1021n, telegram_user_id: 2021n, user_id: uuid(30), notifications_enabled: true });
      await pool.query('DELETE FROM "users" WHERE "id" = $1', [uuid(30)]);
      const row = await pool.query<{ user_id: string | null; unlinked_at: string | null; notifications_enabled: boolean }>(
        'SELECT user_id, unlinked_at, notifications_enabled FROM "telegram_chats" WHERE "id" = $1',
        [uuid(31)],
      );
      expect(row.rows[0]?.user_id).toBeNull();
      expect(row.rows[0]?.unlinked_at).toBeNull();
      expect(row.rows[0]?.notifications_enabled).toBe(true);
    });
  });

  describe('C. Inbox idempotency', () => {
    it('accepts first update, rejects duplicate update_id, and ON CONFLICT DO NOTHING preserves the original row', async () => {
      await insertInbox({ id: uuid(100), update_id: 5001n, status: 'processing', attempt_count: 2, fencing_token: 3, lease_owner: 'worker-a', lease_expires_at: FUTURE, telegram_user_id: 111n, telegram_chat_id: 222n });
      await expectInsertInboxError({ id: uuid(101), update_id: 5001n }, '23505', 'telegram_webhook_updates_update_id_key');
      const result = await pool.query(
        `INSERT INTO "telegram_webhook_updates" ("id","update_id","update_type","schema_version","event_type","telegram_user_id","telegram_chat_id","payload","status","received_at")
         VALUES ($1,$2::bigint,'message',1,'command.start',999::bigint,999::bigint,'{}'::jsonb,'received',$3::timestamptz)
         ON CONFLICT ("update_id") DO NOTHING RETURNING id`,
        [uuid(102), 5001n, FIXTURE_TIME],
      );
      expect(result.rowCount).toBe(0);
      const row = await pool.query<{ status: string; attempt_count: number; fencing_token: string; lease_owner: string | null }>(
        'SELECT status, attempt_count, fencing_token, lease_owner FROM "telegram_webhook_updates" WHERE "update_id" = 5001',
      );
      expect(row.rows[0]?.status).toBe('processing');
      expect(row.rows[0]?.attempt_count).toBe(2);
      expect(row.rows[0]?.fencing_token).toBe('3');
      expect(row.rows[0]?.lease_owner).toBe('worker-a');
    });

    it('parallel duplicate acceptance produces exactly one row', async () => {
      const results = await Promise.all(
        Array.from({ length: 8 }, (_, i) =>
          pool.query(
            `INSERT INTO "telegram_webhook_updates" ("id","update_id","update_type","schema_version","event_type","telegram_user_id","telegram_chat_id","payload","status","received_at")
             VALUES ($1,$2::bigint,'message',1,'command.start',333::bigint,444::bigint,'{}'::jsonb,'received',$3::timestamptz)
             ON CONFLICT ("update_id") DO NOTHING RETURNING id`,
            [uuid(110 + i), 5002n, FIXTURE_TIME],
          ),
        ),
      );
      expect(results.filter((r) => r.rowCount === 1)).toHaveLength(1);
      const count = await pool.query<{ count: string }>('SELECT count(*) FROM "telegram_webhook_updates" WHERE "update_id" = 5002');
      expect(count.rows[0]?.count).toBe('1');
    });

    it('accepts a webhook update before any chat exists and does not reset terminal state on duplicate', async () => {
      await insertInbox({ id: uuid(120), update_id: 5003n, status: 'failed', attempt_count: 5, fencing_token: 5, terminal_at: FIXTURE_TIME, last_error_code: 'attempts_exhausted' });
      await expectInsertInboxError({ id: uuid(121), update_id: 5003n }, '23505', 'telegram_webhook_updates_update_id_key');
      const row = await pool.query<{ status: string; attempt_count: number; terminal_at: string | null }>(
        'SELECT status, attempt_count, terminal_at FROM "telegram_webhook_updates" WHERE "update_id" = 5003',
      );
      expect(row.rows[0]?.status).toBe('failed');
      expect(row.rows[0]?.attempt_count).toBe(5);
      expect(row.rows[0]?.terminal_at).not.toBeNull();
    });
  });

  describe('D. Lifecycle consistency', () => {
    it('accepts all five valid statuses and rejects an invalid status', async () => {
      await insertInbox({ id: uuid(200), update_id: 6001n, status: 'received' });
      await insertInbox({ id: uuid(201), update_id: 6002n, status: 'processing', lease_owner: 'w1', lease_expires_at: FUTURE, attempt_count: 1, fencing_token: 1 });
      await insertInbox({ id: uuid(202), update_id: 6003n, status: 'processed', terminal_at: FIXTURE_TIME, attempt_count: 1 });
      await insertInbox({ id: uuid(203), update_id: 6004n, status: 'ignored', event_type: null, telegram_user_id: null, telegram_chat_id: null, reason_code: 'unsupported_update_type', terminal_at: FIXTURE_TIME });
      await insertInbox({ id: uuid(204), update_id: 6005n, status: 'failed', terminal_at: FIXTURE_TIME, attempt_count: 5, fencing_token: 5 });
      const count = await pool.query<{ count: string }>('SELECT count(*) FROM "telegram_webhook_updates"');
      expect(count.rows[0]?.count).toBe('5');
      await expectInsertInboxError({ status: 'bogus' }, '23514', 'telegram_webhook_updates_status_check');
    });

    it('rejects negative counters, invalid schema_version and non-positive update_id', async () => {
      await expectInsertInboxError({ update_id: 0n }, '23514', 'telegram_webhook_updates_update_id_check');
      await expectInsertInboxError({ update_id: -1n }, '23514', 'telegram_webhook_updates_update_id_check');
      await expectInsertInboxError({ schema_version: 0 }, '23514', 'telegram_webhook_updates_schema_version_check');
      await expectInsertInboxError({ attempt_count: -1 }, '23514', 'telegram_webhook_updates_attempt_count_check');
      await expectInsertInboxError({ fencing_token: -1n }, '23514', 'telegram_webhook_updates_fencing_token_check');
    });

    it('rejects invalid terminal timestamp combinations', async () => {
      await expectInsertInboxError({ status: 'processed', terminal_at: null }, '23514', 'telegram_webhook_updates_terminal_pair_check');
      await expectInsertInboxError({ status: 'failed', terminal_at: null }, '23514', 'telegram_webhook_updates_terminal_pair_check');
      await expectInsertInboxError({ status: 'received', terminal_at: FIXTURE_TIME }, '23514', 'telegram_webhook_updates_terminal_pair_check');
      await expectInsertInboxError({ status: 'processing', terminal_at: FIXTURE_TIME, lease_owner: 'w', lease_expires_at: FUTURE }, '23514', 'telegram_webhook_updates_terminal_pair_check');
    });

    it('rejects invalid retry timestamp combinations', async () => {
      await insertInbox({ id: uuid(230), update_id: 6030n, status: 'received', next_attempt_at: FUTURE });
      await expectInsertInboxError({ status: 'processing', lease_owner: 'w', lease_expires_at: FUTURE, next_attempt_at: FUTURE }, '23514', 'telegram_webhook_updates_next_attempt_check');
      await expectInsertInboxError({ status: 'processed', terminal_at: FIXTURE_TIME, next_attempt_at: FUTURE }, '23514', 'telegram_webhook_updates_next_attempt_check');
    });
  });

  describe('E. Lease consistency (TG-R01)', () => {
    it('accepts processing with both lease fields and non-processing with both null', async () => {
      await insertInbox({ id: uuid(300), update_id: 7001n, status: 'processing', lease_owner: 'w', lease_expires_at: FUTURE });
      await insertInbox({ id: uuid(301), update_id: 7002n, status: 'received' });
      await insertInbox({ id: uuid(302), update_id: 7003n, status: 'failed', terminal_at: FIXTURE_TIME });
      await insertInbox({ id: uuid(303), update_id: 7004n, status: 'processed', terminal_at: FIXTURE_TIME });
      await insertInbox({ id: uuid(304), update_id: 7005n, status: 'ignored', event_type: null, telegram_user_id: null, telegram_chat_id: null, reason_code: 'unsupported_message', terminal_at: FIXTURE_TIME });
      const count = await pool.query<{ count: string }>('SELECT count(*) FROM "telegram_webhook_updates"');
      expect(count.rows[0]?.count).toBe('5');
    });

    it('rejects every partially populated lease combination on processing and non-processing rows', async () => {
      const constraints = 'telegram_webhook_updates_lease_pair_check';
      await expectInsertInboxError({ status: 'processing', lease_owner: null, lease_expires_at: FUTURE }, '23514', constraints);
      await expectInsertInboxError({ status: 'processing', lease_owner: 'w', lease_expires_at: null }, '23514', constraints);
      for (const status of ['received', 'processed', 'ignored', 'failed'] as const) {
        const base = status === 'received'
          ? {}
          : status === 'ignored'
            ? { event_type: null, telegram_user_id: null, telegram_chat_id: null, reason_code: 'unsupported_callback', terminal_at: FIXTURE_TIME }
            : { terminal_at: FIXTURE_TIME };
        await expectInsertInboxError({ ...base, status, lease_owner: 'w', lease_expires_at: FUTURE }, '23514', constraints);
        await expectInsertInboxError({ ...base, status, lease_owner: 'w', lease_expires_at: null }, '23514', constraints);
        await expectInsertInboxError({ ...base, status, lease_owner: null, lease_expires_at: FUTURE }, '23514', constraints);
      }
    });
  });

  describe('F. Ignored updates', () => {
    it('accepts minimal ignored rows with nullable identity and all six reason codes', async () => {
      const reasons = [
        'unsupported_update_type', 'unsupported_chat_type', 'unsupported_message',
        'unsupported_command', 'unsupported_callback', 'linking_disabled',
      ];
      for (const [i, reason] of reasons.entries()) {
        await insertInbox({
          id: uuid(400 + i), update_id: 8000n + BigInt(i), status: 'ignored',
          update_type: 'unknown', event_type: null, telegram_user_id: null,
          telegram_chat_id: null, callback_query_id: null, reason_code: reason,
          terminal_at: FIXTURE_TIME, payload: {},
        });
      }
      const count = await pool.query<{ count: string }>('SELECT count(*) FROM "telegram_webhook_updates" WHERE "status" = \'ignored\'');
      expect(count.rows[0]?.count).toBe('6');
    });

    it('requires reason_code for ignored rows and rejects unknown reasons', async () => {
      await expectInsertInboxError({ status: 'ignored', event_type: null, telegram_user_id: null, telegram_chat_id: null, reason_code: null, terminal_at: FIXTURE_TIME }, '23514', 'telegram_webhook_updates_reason_pair_check');
      await expectInsertInboxError({ status: 'ignored', event_type: null, telegram_user_id: null, telegram_chat_id: null, reason_code: 'other', terminal_at: FIXTURE_TIME }, '23514', 'telegram_webhook_updates_reason_code_check');
    });

    it('forbids reason_code on non-ignored rows and requires identity for accepted events', async () => {
      await expectInsertInboxError({ status: 'received', reason_code: 'unsupported_command' }, '23514', 'telegram_webhook_updates_reason_pair_check');
      await expectInsertInboxError({ status: 'received', event_type: null }, '23514', 'telegram_webhook_updates_identity_check');
      await expectInsertInboxError({ status: 'received', telegram_user_id: null }, '23514', 'telegram_webhook_updates_identity_check');
      await expectInsertInboxError({ status: 'received', telegram_chat_id: null }, '23514', 'telegram_webhook_updates_identity_check');
      await insertInbox({ id: uuid(420), update_id: 8060n, event_type: 'command.start.link', telegram_user_id: 55n, telegram_chat_id: 66n, payload: { challenge_token_hash: 'a'.repeat(64) } });
      const row = await pool.query<{ event_type: string }>('SELECT event_type FROM "telegram_webhook_updates" WHERE "update_id" = 8060');
      expect(row.rows[0]?.event_type).toBe('command.start.link');
    });
  });

  describe('G. Payload object consistency (TG-R03)', () => {
    it('accepts a JSON object and rejects array, string, number, JSON null and SQL NULL', async () => {
      await insertInbox({ id: uuid(500), update_id: 9001n, payload: { a: 1 } });
      await expectInsertInboxError({ update_id: 9002n, payload: [] }, '23514', 'telegram_webhook_updates_payload_object_check');
      await expectInsertInboxError({ update_id: 9003n, payload: 'text' }, '23514', 'telegram_webhook_updates_payload_object_check');
      await expectInsertInboxError({ update_id: 9004n, payload: 42 }, '23514', 'telegram_webhook_updates_payload_object_check');
      await expectInsertInboxError({ update_id: 9005n, payload: null }, '23514', 'telegram_webhook_updates_payload_object_check');
      await expectPgError(
        `INSERT INTO "telegram_webhook_updates" ("id","update_id","update_type","schema_version","event_type","telegram_user_id","telegram_chat_id","payload","status","received_at")
         VALUES ($1,$2::bigint,'message',1,'command.start',1::bigint,2::bigint,NULL,'received',$3::timestamptz)`,
        [uuid(506), 9006n, FIXTURE_TIME],
        '23502',
      );
    });
  });

  describe('H. Ready-time scheduling, lease recovery and retention indexes', () => {
    it('claims a due retry before newer received traffic and orders by effective ready time then id', async () => {
      const ago = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString();
      // Newer fresh row with received_at but no retry time; older retry becomes due earlier.
      await insertInbox({ id: uuid(601), update_id: 10001n, status: 'received', next_attempt_at: ago(1), received_at: ago(90) });
      await insertInbox({ id: uuid(602), update_id: 10002n, status: 'received', next_attempt_at: null, received_at: ago(80) });
      await insertInbox({ id: uuid(603), update_id: 10003n, status: 'received', next_attempt_at: null, received_at: ago(80) });
      await insertInbox({ id: uuid(604), update_id: 10004n, status: 'received', next_attempt_at: new Date(Date.now() + 60_000).toISOString(), received_at: ago(60) });
      const result = await pool.query<{ id: string }>(
        `SELECT id FROM "telegram_webhook_updates"
          WHERE status = 'received' AND attempt_count < 5
            AND COALESCE(next_attempt_at, received_at) <= clock_timestamp()
          ORDER BY COALESCE(next_attempt_at, received_at), id
          LIMIT 1`,
      );
      expect(result.rows[0]?.id).toBe(uuid(602));
      // With the first two tied rows removed, the due retry wins over later fresh traffic.
      await pool.query('DELETE FROM "telegram_webhook_updates" WHERE "id" IN ($1, $2)', [uuid(602), uuid(603)]);
      const result2 = await pool.query<{ id: string }>(
        `SELECT id FROM "telegram_webhook_updates"
          WHERE status = 'received' AND attempt_count < 5
            AND COALESCE(next_attempt_at, received_at) <= clock_timestamp()
          ORDER BY COALESCE(next_attempt_at, received_at), id
          LIMIT 1`,
      );
      expect(result2.rows[0]?.id).toBe(uuid(601));
    });

    it('selects the oldest expired processing lease and ignores terminal rows for retention', async () => {
      const ago = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString();
      await insertInbox({ id: uuid(611), update_id: 10011n, status: 'processing', lease_owner: 'w1', lease_expires_at: ago(10) });
      await insertInbox({ id: uuid(612), update_id: 10012n, status: 'processing', lease_owner: 'w2', lease_expires_at: ago(20) });
      const lease = await pool.query<{ id: string }>(
        `SELECT id FROM "telegram_webhook_updates"
          WHERE status = 'processing' AND lease_expires_at <= clock_timestamp() AND attempt_count < 5
          ORDER BY lease_expires_at, received_at, id LIMIT 1`,
      );
      expect(lease.rows[0]?.id).toBe(uuid(612));

      const daysAgo = (days: number): string => new Date(Date.now() - days * 86_400_000).toISOString();
      await insertInbox({ id: uuid(621), update_id: 10021n, status: 'processed', terminal_at: daysAgo(40) });
      await insertInbox({ id: uuid(622), update_id: 10022n, status: 'received', received_at: daysAgo(40) });
      await insertInbox({ id: uuid(623), update_id: 10023n, status: 'ignored', event_type: null, telegram_user_id: null, telegram_chat_id: null, reason_code: 'unsupported_update_type', terminal_at: daysAgo(40) });
      await insertInbox({ id: uuid(624), update_id: 10024n, status: 'failed', terminal_at: daysAgo(1) });
      const doomed = await pool.query<{ id: string }>(
        `SELECT id FROM "telegram_webhook_updates"
          WHERE status IN ('processed','ignored','failed')
            AND terminal_at < clock_timestamp() - interval '30 days'
          ORDER BY terminal_at, id`,
      );
      expect(doomed.rows.map((r) => r.id)).toEqual([uuid(621), uuid(623)]);
    });

    it('keeps the claim expression index usable for the orphaned retry eligibility predicate', async () => {
      const client = await pool.connect();
      try {
        await client.query('SET enable_seqscan = off');
        const plan = await client.query<{ 'QUERY PLAN': string }>(
          `EXPLAIN SELECT id FROM "telegram_webhook_updates"
            WHERE status = 'received' AND attempt_count < 5
              AND COALESCE(next_attempt_at, received_at) <= clock_timestamp()
            ORDER BY COALESCE(next_attempt_at, received_at), id LIMIT 1`,
        );
        expect(plan.rows.map((r) => r['QUERY PLAN']).join('\n')).toContain('telegram_webhook_updates_received_claim_idx');
      } finally {
        await client.query('SET enable_seqscan = on');
        client.release();
      }
    });
  });
});
