/**
 * 验证 getConfig 的缓存行为：读库失败不拿空配置顶替，缓存过期后重新读库
 */
import { AdminConfig } from '@/lib/admin.types';

const mockGetAdminConfig = jest.fn();
const mockSaveAdminConfig = jest.fn();

jest.mock('@/lib/db', () => ({
  db: {
    getAdminConfig: (...args: unknown[]) => mockGetAdminConfig(...args),
    saveAdminConfig: (...args: unknown[]) => mockSaveAdminConfig(...args),
    getAllUsers: jest.fn().mockResolvedValue([]),
  },
}));

const T0 = 1_700_000_000_000;

function dbConfig(siteName: string): AdminConfig {
  return {
    ConfigFile: '',
    ConfigSubscribtion: { URL: '', AutoUpdate: false, LastCheck: '' },
    SiteConfig: {
      SiteName: siteName,
      Announcement: '',
      SearchDownstreamMaxPage: 5,
      SiteInterfaceCacheTime: 7200,
      DoubanProxyType: '',
      DoubanProxy: '',
      DoubanImageProxyType: '',
      DoubanImageProxy: '',
      DisableYellowFilter: false,
      FluidSearch: true,
      EnableWebLive: false,
    },
    UserConfig: { AllowRegister: false, Users: [] },
    SourceConfig: [],
    CustomCategories: [],
    LiveConfig: [],
  };
}

// 每个用例都用全新的模块实例，避免上一个用例留下的缓存干扰
function loadFreshConfig(): typeof import('@/lib/config') {
  const holder: { mod?: typeof import('@/lib/config') } = {};
  jest.isolateModules(() => {
    holder.mod = require('@/lib/config');
  });
  return holder.mod as typeof import('@/lib/config');
}

describe('getConfig 缓存', () => {
  let nowSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    mockGetAdminConfig.mockReset();
    mockSaveAdminConfig.mockReset().mockResolvedValue(undefined);
    nowSpy = jest.spyOn(Date, 'now').mockReturnValue(T0);
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    nowSpy.mockRestore();
    errorSpy.mockRestore();
  });

  it('冷启动读库失败时直接抛错，不缓存空配置', async () => {
    const { getConfig } = loadFreshConfig();
    mockGetAdminConfig.mockRejectedValueOnce(new Error('db down'));

    await expect(getConfig()).rejects.toThrow('db down');

    mockGetAdminConfig.mockResolvedValue(dbConfig('from-db'));
    expect((await getConfig()).SiteConfig.SiteName).toBe('from-db');
    expect(mockSaveAdminConfig).toHaveBeenCalledTimes(1);
  });

  it('缓存未过期时不读库，过期后重新读库且不写库', async () => {
    const { getConfig } = loadFreshConfig();
    mockGetAdminConfig.mockResolvedValue(dbConfig('v1'));
    expect((await getConfig()).SiteConfig.SiteName).toBe('v1');

    mockGetAdminConfig.mockClear();
    expect((await getConfig()).SiteConfig.SiteName).toBe('v1');
    expect(mockGetAdminConfig).not.toHaveBeenCalled();

    nowSpy.mockReturnValue(T0 + 31_000);
    mockGetAdminConfig.mockResolvedValue(dbConfig('v2'));
    expect((await getConfig()).SiteConfig.SiteName).toBe('v2');
    expect(mockGetAdminConfig).toHaveBeenCalledTimes(1);
    expect(mockSaveAdminConfig).toHaveBeenCalledTimes(1);
  });

  it('刷新缓存时读库失败，继续沿用旧缓存', async () => {
    const { getConfig } = loadFreshConfig();
    mockGetAdminConfig.mockResolvedValueOnce(dbConfig('v1'));
    expect((await getConfig()).SiteConfig.SiteName).toBe('v1');

    nowSpy.mockReturnValue(T0 + 31_000);
    mockGetAdminConfig.mockRejectedValueOnce(new Error('db down'));
    expect((await getConfig()).SiteConfig.SiteName).toBe('v1');
  });
});
