export interface DeviceUserAgentData {
  brands?: Array<{ brand: string; version?: string }>;
  mobile?: boolean;
  platform?: string;
  platformVersion?: string;
  architecture?: string;
  model?: string;
}

export interface PassiveDeviceSignals {
  userAgent: string;
  platform: string;
  userAgentData?: DeviceUserAgentData;
  timezone: string;
  language: string;
  languages: string[];
  hardwareConcurrency: number | null;
  deviceMemory: number | null;
  maxTouchPoints: number;
  webglVendor: string | null;
  webglRenderer: string | null;
  screenResolution: string;
  colorDepth: number | null;
  pixelRatio: number;
  webdriver: boolean;
  pdfViewerEnabled: boolean;
}

interface NavigatorUserAgentData {
  brands?: Array<{ brand: string; version?: string }>;
  mobile?: boolean;
  platform?: string;
  getHighEntropyValues?: (
    hints: string[]
  ) => Promise<{
    architecture?: string;
    model?: string;
    platform?: string;
    platformVersion?: string;
  }>;
}

type ExtendedNavigator = Navigator & {
  userAgentData?: NavigatorUserAgentData;
  deviceMemory?: number;
  pdfViewerEnabled?: boolean;
};

function collectWebGlSignals(): {
  webglVendor: string | null;
  webglRenderer: string | null;
} {
  let webglVendor: string | null = null;
  let webglRenderer: string | null = null;
  try {
    if (typeof document === 'undefined') return { webglVendor, webglRenderer };
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl') as WebGLRenderingContext | null) ??
      (canvas.getContext('experimental-webgl' as 'webgl') as
        | WebGLRenderingContext
        | null);
    if (gl) {
      const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
      if (debugInfo) {
        const vendor = gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL);
        const renderer = gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL);
        webglVendor = typeof vendor === 'string' ? vendor : null;
        webglRenderer = typeof renderer === 'string' ? renderer : null;
      }
    }
  } catch {
    // WebGL can be disabled or restricted by browser privacy settings.
  }
  return { webglVendor, webglRenderer };
}

/** Collects passive signals only; unavailable or blocked hints stay null/empty. */
export async function collectPassiveDeviceSignals(): Promise<PassiveDeviceSignals> {
  const nav = typeof navigator === 'undefined'
    ? null
    : (navigator as ExtendedNavigator);
  const userAgentDataApi = nav?.userAgentData;
  let userAgentData: DeviceUserAgentData | undefined;

  if (userAgentDataApi?.getHighEntropyValues) {
    try {
      const hints = await userAgentDataApi.getHighEntropyValues([
        'architecture',
        'model',
        'platform',
        'platformVersion',
      ]);
      userAgentData = {
        brands: userAgentDataApi.brands,
        mobile: userAgentDataApi.mobile,
        platform: hints.platform,
        platformVersion: hints.platformVersion,
        architecture: hints.architecture,
        model: hints.model,
      };
    } catch {
      // Client hints can be denied by Permissions-Policy or privacy controls.
    }
  }

  let timezone = '';
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    // Continue with an empty value when timezone access is unavailable.
  }

  let languages: string[] = [];
  try {
    languages = nav?.languages ? [...nav.languages] : [];
  } catch {
    // Some privacy modes expose only navigator.language.
  }

  const screen = typeof window === 'undefined' ? undefined : window.screen;
  const webgl = collectWebGlSignals();
  const language = nav?.language || '';

  return {
    userAgent: nav?.userAgent || '',
    platform: nav?.platform || '',
    ...(userAgentData ? { userAgentData } : {}),
    timezone,
    language,
    languages: languages.length > 0 ? languages : language ? [language] : [],
    hardwareConcurrency: nav?.hardwareConcurrency ?? null,
    deviceMemory: nav?.deviceMemory ?? null,
    maxTouchPoints: nav?.maxTouchPoints ?? 0,
    ...webgl,
    screenResolution: screen ? `${screen.width}x${screen.height}` : '',
    colorDepth: screen?.colorDepth ?? null,
    pixelRatio: typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1,
    webdriver: Boolean(nav?.webdriver),
    pdfViewerEnabled: Boolean(nav?.pdfViewerEnabled),
  };
}
