'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

function setMockModule(relFromThisFile, exportsObj, backups) {
  const abs = require.resolve(relFromThisFile);
  if (!backups.has(abs)) {
    backups.set(abs, require.cache[abs] || null);
  }
  require.cache[abs] = {
    id: abs,
    filename: abs,
    loaded: true,
    exports: exportsObj
  };
  return abs;
}

function restoreModules(backups, targetRels = []) {
  for (const rel of targetRels) {
    try {
      delete require.cache[require.resolve(rel)];
    } catch {
      /* ignore */
    }
  }
  for (const [abs, prev] of backups.entries()) {
    if (prev) {
      require.cache[abs] = prev;
    } else {
      delete require.cache[abs];
    }
  }
}

test('server/db/migrate: exits cleanly on success and failure', async () => {
  const backups = new Map();
  const origExit = process.exit;
  const origAppEnv = process.env.APP_ENV;
  let setupCalls = 0;

  try {
    setMockModule(
      '../db/mssql-setup.cjs',
      {
        setupTables: async () => {
          setupCalls++;
          if (setupCalls === 2) {
            throw new Error('migrate failure');
          }
        }
      },
      backups
    );
    process.env.APP_ENV = 'test';
    const migrateOkCode = await new Promise((resolve) => {
      process.exit = (code) => resolve(code);
      delete require.cache[require.resolve('../db/migrate.cjs')];
      require('../db/migrate.cjs');
    });
    assert.equal(migrateOkCode, 0);

    const migrateErrCode = await new Promise((resolve) => {
      process.exit = (code) => resolve(code);
      delete require.cache[require.resolve('../db/migrate.cjs')];
      require('../db/migrate.cjs');
    });
    assert.equal(migrateErrCode, 1);
  } finally {
    process.exit = origExit;
    if (origAppEnv === undefined) {
      delete process.env.APP_ENV;
    } else {
      process.env.APP_ENV = origAppEnv;
    }
    restoreModules(backups, ['../db/migrate.cjs']);
  }
});

test('server/selfservice/store: fallback defaults, then the stored row after a DB load', async () => {
  const backups = new Map();
  let failLoad = false;
  const storedRow = {
    id: 'grp-ansible',
    group_key: 'ansible',
    label: 'Otomasyon',
    icon: 'PlayIcon',
    sort_order: 3,
    is_active: 0
  };

  try {
    setMockModule(
      '../db/index.cjs',
      {
        query: async (sql) => {
          if (!sql.startsWith('SELECT * FROM selfservice_groups')) {
            throw new Error(`beklenmeyen sorgu: ${sql}`);
          }
          if (failLoad) {
            throw new Error('db unreachable');
          }
          return { rows: [storedRow] };
        }
      },
      backups
    );

    delete require.cache[require.resolve('../selfservice/store.cjs')];
    const store = require('../selfservice/store.cjs');

    // Before load: static fallback
    assert.equal(store.readGroups()[0].groupKey, 'ansible');

    // Failed DB load keeps fallback without throwing
    failLoad = true;
    await store.loadSelfServiceStore();
    assert.equal(store.readGroups()[0].isActive, true);
    assert.equal(store.readGroups()[0].label, 'Ansible');

    // Successful load: the stored row replaces the fallback
    failLoad = false;
    await store.loadSelfServiceStore();
    assert.deepEqual(store.readGroups(), [
      {
        id: 'grp-ansible',
        groupKey: 'ansible',
        label: 'Otomasyon',
        icon: 'PlayIcon',
        sortOrder: 3,
        isActive: false
      }
    ]);
  } finally {
    restoreModules(backups, ['../selfservice/store.cjs']);
  }
});

test('server/inventory/history-scheduler: todayUtcStart, alreadyRanToday, tick, start/stop', async () => {
  const backups = new Map();
  const origEnabled = process.env.INVENTORY_HISTORY_ENABLED;
  let ranTodayRows = [{ ok: 1 }];
  let failCheck = false;
  let snapshotCalls = 0;

  try {
    setMockModule(
      '../db/index.cjs',
      {
        query: async () => {
          if (failCheck) {
            throw new Error('check failed');
          }
          return { rows: ranTodayRows };
        }
      },
      backups
    );
    setMockModule(
      '../inventory/history.cjs',
      {
        snapshotAll: async () => {
          snapshotCalls++;
          if (snapshotCalls === 2) {
            throw new Error('snapshot error');
          }
          return [{ table: 'Inventory', status: 'ok', added: 1, changed: 0, removed: 0 }];
        }
      },
      backups
    );

    delete require.cache[require.resolve('../inventory/history-scheduler.cjs')];
    const sched = require('../inventory/history-scheduler.cjs');

    const utc = sched._todayUtcStart(new Date('2026-11-14T15:30:00Z'));
    assert.equal(utc.toISOString(), '2026-11-14T00:00:00.000Z');

    assert.equal(await sched._alreadyRanToday(), true);
    assert.equal(await sched.tick(), null);

    failCheck = true;
    assert.equal(await sched.tick(), null);

    failCheck = false;
    ranTodayRows = [];
    const res = await sched.tick();
    assert.equal(res.length, 1);
    assert.equal(snapshotCalls, 1);

    // Error branch in snapshotAll returns null cleanly and resets _running flag
    assert.equal(await sched.tick({ force: true }), null);

    // Disabled start
    process.env.INVENTORY_HISTORY_ENABLED = 'false';
    sched.start();
    sched.stop();

    // Enabled start & stop
    process.env.INVENTORY_HISTORY_ENABLED = 'true';
    sched.start();
    sched.start(); // idempotent
    sched.stop();
  } finally {
    if (origEnabled === undefined) {
      delete process.env.INVENTORY_HISTORY_ENABLED;
    } else {
      process.env.INVENTORY_HISTORY_ENABLED = origEnabled;
    }
    restoreModules(backups, ['../inventory/history-scheduler.cjs']);
  }
});
