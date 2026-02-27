export interface FreeIPAConfig {
  host: string;
  username: string;
  password: string;
  allowSelfSigned: boolean;
}

export interface FreeIPAResponse {
  result: {
    result: unknown[] | Record<string, unknown>;
    count?: number;
    truncated?: boolean;
    summary?: string;
  } | null;
  error: {
    code: number;
    message: string;
    name: string;
  } | null;
  id: number;
}

/**
 * Extracts a scalar value from a FreeIPA attribute array.
 * FreeIPA returns all attribute values as arrays, e.g. {"uid": ["john"]}.
 * For scalar fields we take index [0]; for list fields we return the full array.
 */
export function extractScalar(value: unknown): unknown {
  if (Array.isArray(value)) {
    if (value.length === 0) return null;
    const first = value[0];
    // Handle base64-encoded values returned by FreeIPA
    if (
      first !== null &&
      typeof first === "object" &&
      "__base64__" in (first as Record<string, unknown>)
    ) {
      return (first as Record<string, unknown>)["__base64__"];
    }
    return first;
  }
  return value;
}

export class FreeIPAClient {
  private baseUrl: string;
  private sessionCookie: string | null = null;
  private loginPromise: Promise<void> | null = null;

  constructor(private config: FreeIPAConfig) {
    this.baseUrl = `https://${config.host}`;

    if (config.allowSelfSigned) {
      process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
    }
  }

  private async login(): Promise<void> {
    const url = `${this.baseUrl}/ipa/session/login_password`;

    const body = new URLSearchParams({
      user: this.config.username,
      password: this.config.password,
    });

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Referer: `${this.baseUrl}/ipa`,
      },
      body: body.toString(),
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(
        `FreeIPA login failed (${response.status}): ${text}`,
      );
    }

    // Extract the ipa_session cookie from Set-Cookie headers
    const setCookie = response.headers.get("set-cookie");
    if (!setCookie) {
      throw new Error("FreeIPA login succeeded but no session cookie was set");
    }

    // Parse ipa_session= from potentially multiple cookies in the header
    const match = setCookie.match(/ipa_session=([^;]+)/);
    if (!match) {
      throw new Error(
        "FreeIPA login succeeded but ipa_session cookie not found in Set-Cookie header",
      );
    }

    this.sessionCookie = `ipa_session=${match[1]}`;
  }

  private async ensureLoggedIn(): Promise<void> {
    if (this.sessionCookie) return;
    // Avoid concurrent login attempts
    if (this.loginPromise) {
      await this.loginPromise;
      return;
    }
    this.loginPromise = this.login().finally(() => {
      this.loginPromise = null;
    });
    await this.loginPromise;
  }

  /**
   * Call a FreeIPA JSON-RPC method.
   * args: positional arguments array (e.g. [] or ["uid_value"])
   * options: keyword arguments object (e.g. {"all": true, "sizelimit": 100})
   */
  async call(
    method: string,
    args: unknown[],
    options: Record<string, unknown>,
  ): Promise<FreeIPAResponse> {
    await this.ensureLoggedIn();

    const url = `${this.baseUrl}/ipa/session/json`;
    const body = JSON.stringify({
      method,
      params: [args, options],
      id: 0,
    });

    let response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: this.sessionCookie!,
        Referer: `${this.baseUrl}/ipa`,
      },
      body,
    });

    // Session may have expired — re-authenticate once and retry
    if (response.status === 401) {
      this.sessionCookie = null;
      await this.login();
      response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: this.sessionCookie!,
          Referer: `${this.baseUrl}/ipa`,
        },
        body,
      });
    }

    if (!response.ok) {
      const text = await response.text();
      throw new Error(
        `FreeIPA API error (${response.status}): ${text}`,
      );
    }

    const data = (await response.json()) as FreeIPAResponse;

    if (data.error) {
      throw new Error(
        `FreeIPA error ${data.error.code} (${data.error.name}): ${data.error.message}`,
      );
    }

    return data;
  }

  /**
   * Execute a find-style method and return the result array.
   */
  async find(
    method: string,
    args: unknown[],
    options: Record<string, unknown>,
  ): Promise<Record<string, unknown>[]> {
    const response = await this.call(method, args, options);
    const result = response.result;
    if (!result) return [];
    if (Array.isArray(result.result)) {
      return result.result as Record<string, unknown>[];
    }
    return [];
  }

  /**
   * Execute a show-style method and return a single result object.
   */
  async show(
    method: string,
    args: unknown[],
    options: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const response = await this.call(method, args, options);
    const result = response.result;
    if (!result) return {};
    if (Array.isArray(result.result)) {
      return (result.result[0] as Record<string, unknown>) ?? {};
    }
    return (result.result as Record<string, unknown>) ?? {};
  }

  /**
   * Execute a command that returns a summary (enable/disable/delete etc.).
   */
  async execute(
    method: string,
    args: unknown[],
    options: Record<string, unknown>,
  ): Promise<{ summary: string; result: unknown }> {
    const response = await this.call(method, args, options);
    const result = response.result;
    return {
      summary: (result?.summary as string) ?? "OK",
      result: result?.result ?? null,
    };
  }
}
