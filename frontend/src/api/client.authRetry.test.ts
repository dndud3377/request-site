// claude 수정 (2026-12-17): 토큰 만료(401) 시 refresh 재발급 → 같은 요청 재시도 → 실패 시 SSO 이동 검증
export {};
type ClientModule = typeof import('./client');

const REDIRECT_URL = 'https://sso.example/authorize';
const PENDING = Symbol('pending');

const jsonResponse = (status: number, body: unknown): Response =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body } as unknown as Response);

const originalFetch = global.fetch;
let fetchMock: jest.Mock;
let calls: string[];
let consoleErrorSpy: jest.SpyInstance;

// 모듈 상태(리다이렉트 중복 방지 플래그·진행 중 refresh)가 테스트마다 새로 시작되도록 매번 다시 불러온다
const loadClient = (): ClientModule => {
  let mod: ClientModule | undefined;
  jest.isolateModules(() => { mod = require('./client'); });
  return mod as ClientModule;
};

// 경로별 응답 큐 — 같은 경로를 두 번 부르면 큐에서 차례로 꺼낸다
const route = (table: Record<string, Response[]>) => {
  fetchMock.mockImplementation(async (url: string) => {
    const path = url.replace(/^\/api/, '');
    calls.push(path);
    const queue = table[path];
    if (!queue || queue.length === 0) throw new Error(`unexpected fetch: ${path}`);
    return queue.length > 1 ? queue.shift() : queue[0];
  });
};

const settle = <T,>(p: Promise<T>): Promise<T | typeof PENDING> =>
  Promise.race([p, new Promise<typeof PENDING>((r) => setTimeout(() => r(PENDING), 50))]);

beforeEach(() => {
  calls = [];
  fetchMock = jest.fn();
  global.fetch = fetchMock;
  // jsdom 은 window.location.href 이동을 지원하지 않아 'Not implemented: navigation' 을 찍는다 — 검증 대상이 아니므로 숨긴다
  consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  global.fetch = originalFetch;
  consoleErrorSpy.mockRestore();
});

describe('client 401 처리', () => {
  it('401 이면 refresh 로 재발급한 뒤 같은 요청을 한 번 재시도해 결과를 돌려준다', async () => {
    const user = { id: 1, username: 'u1' };
    route({
      '/auth/me/': [jsonResponse(401, { detail: '토큰이 만료되었습니다.' }), jsonResponse(200, { user })],
      '/auth/refresh/': [jsonResponse(200, { success: true })],
    });
    const { authAPI } = loadClient();
    await expect(authAPI.me()).resolves.toEqual({ user });
    expect(calls).toEqual(['/auth/me/', '/auth/refresh/', '/auth/me/']);
  });

  it('동시에 여러 요청이 401 을 받아도 refresh 는 한 번만 부른다', async () => {
    route({
      '/mark-categories/': [jsonResponse(401, {}), jsonResponse(200, [])],
      '/filter-presets/': [jsonResponse(401, {}), jsonResponse(200, [])],
      '/auth/refresh/': [jsonResponse(200, { success: true })],
    });
    const { markCategoriesAPI, filterPresetsAPI } = loadClient();
    await Promise.all([markCategoriesAPI.list(), filterPresetsAPI.list()]);
    expect(calls.filter((c) => c === '/auth/refresh/')).toHaveLength(1);
  });

  it('refresh 도 실패하면 재시도 없이 바로 SSO 로그인으로 이동하고 요청은 끝나지 않는다', async () => {
    route({
      '/auth/me/': [jsonResponse(401, {})],
      '/auth/refresh/': [jsonResponse(401, { error: '리프레시 토큰이 만료되었습니다.' })],
      '/auth/oidc/login/': [jsonResponse(200, { redirect_url: REDIRECT_URL })],
    });
    const { authAPI } = loadClient();
    expect(await settle(authAPI.me())).toBe(PENDING);
    expect(calls).toEqual(['/auth/me/', '/auth/refresh/', '/auth/oidc/login/']);
  });

  it('재발급 후 재시도도 401 이면 SSO 로 이동한다', async () => {
    route({
      '/auth/me/': [jsonResponse(401, {})],
      '/auth/refresh/': [jsonResponse(200, { success: true })],
      '/auth/oidc/login/': [jsonResponse(200, { redirect_url: REDIRECT_URL })],
    });
    const { authAPI } = loadClient();
    expect(await settle(authAPI.me())).toBe(PENDING);
    expect(calls).toEqual(['/auth/me/', '/auth/refresh/', '/auth/me/', '/auth/oidc/login/']);
  });

  it('/auth/refresh/ 자체가 401 이면 재발급을 다시 시도하지 않고 SSO 로 이동한다', async () => {
    route({
      '/auth/refresh/': [jsonResponse(401, {})],
      '/auth/oidc/login/': [jsonResponse(200, { redirect_url: REDIRECT_URL })],
    });
    const { authAPI } = loadClient();
    expect(await settle(authAPI.refresh())).toBe(PENDING);
    expect(calls).toEqual(['/auth/refresh/', '/auth/oidc/login/']);
  });

  it('권한 부족(403)은 재발급·이동 없이 서버 사유를 담은 에러로 끝난다', async () => {
    route({ '/auth/me/': [jsonResponse(403, { detail: '권한이 없습니다.' })] });
    const { authAPI } = loadClient();
    await expect(authAPI.me()).rejects.toThrow('HTTP 403: 권한이 없습니다.');
    expect(calls).toEqual(['/auth/me/']);
  });
});
