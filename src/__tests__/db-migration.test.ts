/**
 * 验证数据迁移只在当前请求内等待：构造时不启动迁移，首次读取时等待一次，之后不再重复
 */
import { DbManager } from '@/lib/db';

const mockMigrateData = jest.fn();
const mockMigratePasswords = jest.fn();

jest.mock('@/lib/redis.db', () => ({ RedisStorage: class {} }));
jest.mock('@/lib/kvrocks.db', () => ({ KvrocksStorage: class {} }));
jest.mock('@/lib/upstash.db', () => ({
  UpstashRedisStorage: class {
    constructor() {
      return {
        migrateData: mockMigrateData,
        migratePasswords: mockMigratePasswords,
        getAllPlayRecords: jest.fn().mockResolvedValue({}),
        getAllFavorites: jest.fn().mockResolvedValue({}),
      };
    }
  },
}));

// 每个用例都用全新的模块实例，存储类型在模块加载时读取
async function newDb(): Promise<DbManager> {
  jest.resetModules();
  const mod = jest.requireActual<typeof import('@/lib/db')>('@/lib/db');
  return new mod.DbManager();
}

describe('DbManager 迁移', () => {
  const originalStorageType = process.env.NEXT_PUBLIC_STORAGE_TYPE;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_STORAGE_TYPE = 'upstash';
    mockMigrateData.mockReset().mockResolvedValue(undefined);
    mockMigratePasswords.mockReset().mockResolvedValue(undefined);
  });

  afterAll(() => {
    process.env.NEXT_PUBLIC_STORAGE_TYPE = originalStorageType;
  });

  it('构造时不启动迁移，避免迁移的 Promise 被创建在首个请求里', async () => {
    await newDb();
    expect(mockMigrateData).not.toHaveBeenCalled();
  });

  it('首次读取播放记录时在当前调用内等待迁移完成，之后不重复', async () => {
    const db = await newDb();
    let finishMigration: () => void = () => undefined;
    mockMigrateData.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishMigration = resolve;
        })
    );

    const first = db.getAllPlayRecords('u');
    expect(mockMigrateData).toHaveBeenCalledTimes(1);
    finishMigration();
    await first;

    await db.getAllFavorites('u');
    expect(mockMigrateData).toHaveBeenCalledTimes(1);
    expect(mockMigratePasswords).toHaveBeenCalledTimes(1);
  });
});
