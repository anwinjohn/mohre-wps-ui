import type {
  ApiCall,
  ClientInfo,
  ReportContext,
  RuntimeDiagnostics,
  ScreenshotAsset,
} from './bugReportTypes';
import type { BugReportRecord } from '../types/bugtypes';

const UA = {
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36',
  win: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36 Edg/157.0.0.0',
  ios: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
};
const CLIENT = (
  browser: string,
  platform: string,
  viewport: string,
  screen: string,
  language = 'en-GB'
): ClientInfo => ({
  platform,
  language,
  timezone: 'Asia/Dubai',
  viewport,
  screen,
  browser,
});
const MOCK_DIAGNOSTICS: RuntimeDiagnostics = {
  environment: 'mock',
  secureContext: true,
  online: true,
  cookiesEnabled: true,
  visibilityState: 'visible',
  devicePixelRatio: 2,
  hardwareConcurrency: 8,
  deviceMemoryGb: 8,
  connection: {
    effectiveType: '4g',
    rttMs: 50,
    downlinkMbps: 10,
    saveData: false,
  },
  navigation: {
    type: 'navigate',
    redirectCount: 0,
    transferSize: 35000,
    domInteractiveMs: 620,
    domContentLoadedMs: 710,
    loadEventMs: 920,
  },
  serviceWorkerControlled: false,
  indexedDbAvailable: true,
  cryptoSubtleAvailable: true,
};

const svg = (title: string, line: string, hue: number) =>
  btoa(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><rect width="1280" height="720" fill="hsl(${hue} 50% 95%)"/>` +
      `<rect width="1280" height="64" fill="hsl(${hue} 55% 30%)"/><text x="28" y="41" font-family="Arial" font-size="24" fill="#fff">${title}</text>` +
      `<rect x="40" y="110" width="380" height="140" rx="16" fill="#fff"/><rect x="450" y="110" width="380" height="140" rx="16" fill="#fff"/><rect x="860" y="110" width="380" height="140" rx="16" fill="#fff"/>` +
      `<rect x="40" y="290" width="800" height="380" rx="16" fill="#fff"/><rect x="870" y="290" width="370" height="380" rx="16" fill="#fff"/>` +
      `<rect x="360" y="40" width="560" height="110" rx="14" fill="#ffe3e6" stroke="#e03a4a"/><text x="390" y="88" font-family="Arial" font-size="22" font-weight="bold" fill="#9d2a2e">Error</text><text x="390" y="122" font-family="Arial" font-size="19" fill="#5a1d22">${line}</text></svg>`
  );
const shot = (
  fileName: string,
  _mimeType: string,
  title: string,
  line: string,
  hue: number
): ScreenshotAsset => ({
  fileName,
  mimeType: 'image/svg+xml',
  base64: svg(title, line, hue),
});

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const T1 = { id: 't-1', name: 'Al Rostamani International Exchange' };
const T2 = { id: 't-2', name: 'ABC Trading LLC' };
const T3 = { id: 't-3', name: 'Gulf Logistics FZE' };

const CLIENT_ID = 'mock-client';

function ctx(
  over: Partial<ReportContext> &
    Pick<
      ReportContext,
      | 'userId'
      | 'userName'
      | 'userEmail'
      | 'tenantId'
      | 'tenantName'
      | 'page'
      | 'submittedAt'
    >,
  ua: keyof typeof UA,
  client: ClientInfo
): ReportContext {
  return {
    reportId: `mock-${Date.parse(over.submittedAt).toString(36)}`,
    reportType: 'manual',
    appVersion: 'mock-build-2026.12.17',
    environment: 'mock',
    diagnostics: MOCK_DIAGNOSTICS,
    client,
    clientId: CLIENT_ID,
    url: `https://portal.example.ae${over.page}`,
    userAgent: UA[ua],
    ...over,
  };
}
const call = (
  n: number,
  at: string,
  ms: number,
  method: string,
  url: string,
  status: number,
  statusText: string,
  reqBody: unknown,
  resBody: unknown,
  trace?: string,
  tenant = 't-1'
): ApiCall => ({
  id: `c${n}`,
  at,
  durationMs: ms,
  correlationId: trace,
  request: {
    method,
    url,
    headers: {
      Accept: 'application/json',
      Authorization: '***REDACTED***',
      'X-Tenant-Id': tenant,
      ...(reqBody ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(reqBody ? { body: reqBody } : {}),
  },
  response: {
    status,
    statusText,
    headers: {
      'content-type': 'application/json',
      ...(trace ? { 'x-request-id': trace } : {}),
    },
    body: resBody,
  },
  failed: status >= 400,
});

export function buildMockReports(): BugReportRecord[] {
  const r: BugReportRecord[] = [];
  const add = (
    x: Omit<BugReportRecord, 'id' | 'ticket'> & {
      ticket?: BugReportRecord['ticket'];
    }
  ) =>
    r.push({
      id: `BUG-${1040 + r.length}`,
      ticket: null,
      assignee: null,
      resolutionNotes: null,
      ...x,
    });

  add({
    status: 'new',
    severity: 'critical',
    receivedAt: ago(6),
    message:
      "Dashboard keeps showing 'Failed to load WPS data'. I tried refreshing 3 times.",
    screenshots: {
      uploaded: shot(
        'image_b06deb4d.jpg',
        'image/jpeg',
        'User upload',
        'Failed to load WPS data.',
        190
      ),
      application: shot(
        'application-screenshot.png',
        'image/png',
        'FinTech Connect - Dashboard',
        'Failed to load WPS data. Please try again.',
        200
      ),
    },
    context: {
      ...ctx(
        {
          page: '/dashboard',
          userId: 'u-1',
          userName: 'Anwinjohn456',
          userEmail: 'anwinjohn456@gmail.com',
          tenantId: T1.id,
          tenantName: T1.name,
          submittedAt: ago(6),
          error: '500 - Internal Server Error',
        },
        'mac',
        CLIENT(UA.mac, 'MacIntel', '1680x649', '1680x1050')
      ),
    },
    apiTrace: [
      call(
        1,
        ago(7),
        220,
        'GET',
        '/api/v1/establishments/t-1/summary',
        200,
        'OK',
        undefined,
        { employees: 245, wpsStatus: 'COMPLIANT' },
        'trace-11aa'
      ),
      call(
        2,
        ago(6.2),
        3012,
        'GET',
        '/api/v1/dashboard?tenant=t-1',
        500,
        'Internal Server Error',
        undefined,
        {
          code: 'UPSTREAM_TIMEOUT',
          message: 'WPS gateway did not respond in time',
          traceId: 'trace-7f3a91c2',
        },
        'trace-7f3a91c2'
      ),
    ],
  });

  add({
    status: 'investigating',
    severity: 'medium',
    receivedAt: ago(48),
    message:
      "Payroll upload for October rejected but I don't see which employee is wrong.",
    screenshots: {
      uploaded: null,
      application: shot(
        'application-screenshot.png',
        'image/png',
        'FinTech Connect - Payroll',
        'Payroll file rejected (422)',
        160
      ),
    },
    context: ctx(
      {
        page: '/payroll/upload',
        userId: 'u-22',
        userName: 'Fatima Al Zaabi',
        userEmail: 'fatima@abctrading.ae',
        tenantId: T2.id,
        tenantName: T2.name,
        submittedAt: ago(48),
        error: '422 - Unprocessable Entity',
      },
      'win',
      CLIENT(UA.win, 'Win32', '1536x730', '1920x1080')
    ),
    apiTrace: [
      call(
        1,
        ago(49),
        640,
        'POST',
        '/api/v1/payroll/submit',
        422,
        'Unprocessable Entity',
        {
          period: '2026-10',
          employees: [
            { employeeId: 'E-1001', labourCardNumber: '12345678', wage: 6500 },
            { employeeId: 'E-1002', labourCardNumber: '12345', wage: 4200 },
            { employeeId: 'E-1003', labourCardNumber: '98765432', wage: null },
          ],
        },
        {
          code: 'WPS_SIF_VALIDATION',
          message: '2 records failed validation',
          errors: [
            {
              field: 'employees[1].labourCardNumber',
              message: 'Must be 8 digits',
            },
            { field: 'employees[2].wage', message: 'Wage is required' },
          ],
        },
        'trace-93bd02',
        T2.id
      ),
    ],
  });

  add({
    status: 'ticket_created',
    severity: 'high',
    receivedAt: ago(190),
    message: 'Employee list shows 0 wages for everyone since this morning.',
    screenshots: {
      uploaded: shot(
        'wages.png',
        'image/png',
        'User upload',
        'Wages column shows 0',
        40
      ),
      application: shot(
        'application-screenshot.png',
        'image/png',
        'FinTech Connect - Employees',
        'Wage column: 0.00',
        30
      ),
    },
    context: ctx(
      {
        page: '/employees',
        userId: 'u-31',
        userName: 'Omar Hassan',
        userEmail: 'omar@gulflogistics.ae',
        tenantId: T3.id,
        tenantName: T3.name,
        submittedAt: ago(190),
      },
      'mac',
      CLIENT(UA.mac, 'MacIntel', '1440x780', '1440x900', 'en-US')
    ),
    apiTrace: [
      call(
        1,
        ago(191),
        410,
        'GET',
        '/api/v1/employees?page=1&size=25',
        200,
        'OK',
        undefined,
        {
          total: 112,
          items: [
            { id: 'E-2001', name: 'Test Employee', wage: 0, currency: 'AED' },
            { id: 'E-2002', name: 'Test Employee 2', wage: 0, currency: 'AED' },
          ],
          note: 'HTTP 200 but wage values are 0: a data error, not a transport error',
        },
        'trace-40ce77',
        T3.id
      ),
    ],
    ticket: {
      id: 'HD-2087',
      url: 'https://helpdesk.example.com/tickets/HD-2087',
      priority: 'high',
      createdAt: ago(120),
      createdBy: 'Support Admin',
    },
  });

  add({
    status: 'new',
    severity: 'low',
    receivedAt: ago(320),
    message: 'Cannot verify establishment, says not found.',
    screenshots: { uploaded: null, application: null },
    context: ctx(
      {
        page: '/establishments/verify',
        userId: 'u-5',
        userName: 'Sara Khan',
        userEmail: 'sara@abctrading.ae',
        tenantId: T2.id,
        tenantName: T2.name,
        submittedAt: ago(320),
        error: '404 - Not Found',
      },
      'ios',
      CLIENT(UA.ios, 'iPhone', '390x664', '390x844')
    ),
    apiTrace: [
      call(
        1,
        ago(321),
        180,
        'POST',
        '/api/v1/establishments/verify',
        404,
        'Not Found',
        { establishmentNumber: '1234567', emirate: 'DXB' },
        {
          code: 'ESTABLISHMENT_NOT_FOUND',
          message: 'No establishment with this number',
        },
        'trace-a712',
        T2.id
      ),
    ],
  });

  add({
    status: 'resolved',
    severity: 'high',
    receivedAt: ago(60 * 26),
    resolutionNotes:
      'Upstream WPS gateway was restarting; traffic restored after failover. Verified with the reporter.',
    message: 'WPS status page was blank.',
    screenshots: {
      uploaded: null,
      application: shot(
        'application-screenshot.png',
        'image/png',
        'FinTech Connect - WPS Status',
        'Blank content area',
        250
      ),
    },
    context: ctx(
      {
        page: '/wps/status',
        userId: 'u-9',
        userName: 'Layla Mansour',
        userEmail: 'layla@alrostamani.ae',
        tenantId: T1.id,
        tenantName: T1.name,
        submittedAt: ago(60 * 26),
        error: '502 - Bad Gateway',
      },
      'win',
      CLIENT(UA.win, 'Win32', '1366x650', '1366x768')
    ),
    apiTrace: [
      call(
        1,
        ago(60 * 26 + 1),
        30000,
        'GET',
        '/api/v1/wps/status',
        502,
        'Bad Gateway',
        undefined,
        { message: 'Bad gateway' },
        'trace-bb01'
      ),
    ],
  });

  add({
    status: 'investigating',
    severity: 'medium',
    receivedAt: ago(60 * 52),
    message: 'Download of salary report gives an empty file.',
    screenshots: {
      uploaded: shot(
        'empty.jpg',
        'image/jpeg',
        'User upload',
        'Empty report',
        100
      ),
      application: null,
    },
    context: ctx(
      {
        page: '/reports',
        userId: 'u-31',
        userName: 'Omar Hassan',
        userEmail: 'omar@gulflogistics.ae',
        tenantId: T3.id,
        tenantName: T3.name,
        submittedAt: ago(60 * 52),
      },
      'mac',
      CLIENT(UA.mac, 'MacIntel', '1440x780', '1440x900', 'en-US')
    ),
    apiTrace: [],
  });
  return r;
}
