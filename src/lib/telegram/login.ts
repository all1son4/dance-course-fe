import { createHmac, timingSafeEqual, webcrypto } from "node:crypto";

const TELEGRAM_OAUTH_ISSUER = "https://oauth.telegram.org";
const TELEGRAM_JWKS_URL = `${TELEGRAM_OAUTH_ISSUER}/.well-known/jwks.json`;
const TELEGRAM_JWKS_CACHE_TTL_MS = 60 * 60 * 1000;
const TELEGRAM_ID_TOKEN_CLOCK_SKEW_SECONDS = 60;
// The nonce only ties a Telegram login to this checkout page; the ID token's own
// expiry keeps the login fresh. It is issued once per page view, and 15 minutes
// failed every buyer who left the tab open a while, with no way out but a reload.
const TELEGRAM_LOGIN_NONCE_TTL_SECONDS = 3 * 60 * 60;

type TelegramJwk = JsonWebKey & {
  kid?: string;
};

type TelegramJwks = {
  keys?: TelegramJwk[];
};

type TelegramLoginClaims = {
  exp?: number;
  iat?: number;
  iss?: string;
  aud?: string | string[];
  sub?: string;
  id?: number | string;
  name?: string;
  nonce?: string;
  preferred_username?: string;
};

type JwksCache = {
  expiresAt: number;
  keys: TelegramJwk[];
};

let jwksCache: JwksCache | null = null;

export const getTelegramLoginClientId = () =>
  process.env.TELEGRAM_LOGIN_CLIENT_ID?.trim() ?? "";

const getTelegramLoginNonceSecret = () =>
  process.env.TELEGRAM_LOGIN_NONCE_SECRET?.trim() ||
  process.env.TELEGRAM_WEBHOOK_SECRET?.trim() ||
  "";

export const isTelegramLoginConfigured = () =>
  Boolean(getTelegramLoginClientId() && getTelegramLoginNonceSecret());

const signTelegramLoginNonce = ({
  checkoutSessionId,
  issuedAtSeconds,
  slug,
}: {
  checkoutSessionId: string;
  issuedAtSeconds: number;
  slug: string;
}) => {
  const secret = getTelegramLoginNonceSecret();

  if (!secret) {
    throw new Error("telegram_login_nonce_not_configured");
  }

  return createHmac("sha256", secret)
    .update(`${issuedAtSeconds}:${checkoutSessionId.trim()}:${slug.trim()}`)
    .digest("base64url");
};

export const createTelegramLoginNonce = ({
  checkoutSessionId,
  slug,
}: {
  checkoutSessionId: string;
  slug: string;
}) => {
  const issuedAtSeconds = Math.floor(Date.now() / 1000);
  const signature = signTelegramLoginNonce({
    checkoutSessionId,
    issuedAtSeconds,
    slug,
  });

  return `${issuedAtSeconds}.${signature}`;
};

export const verifyTelegramLoginNonce = ({
  checkoutSessionId,
  nonce,
  slug,
}: {
  checkoutSessionId: string;
  nonce: string;
  slug: string;
}) => {
  const [issuedAtValue, receivedSignature, ...extraParts] = nonce.trim().split(".");
  const issuedAtSeconds = Number.parseInt(issuedAtValue ?? "", 10);
  const nowSeconds = Math.floor(Date.now() / 1000);

  if (
    extraParts.length > 0 ||
    !receivedSignature ||
    !Number.isFinite(issuedAtSeconds) ||
    issuedAtSeconds > nowSeconds + TELEGRAM_ID_TOKEN_CLOCK_SKEW_SECONDS ||
    issuedAtSeconds + TELEGRAM_LOGIN_NONCE_TTL_SECONDS < nowSeconds
  ) {
    return false;
  }

  const expectedSignature = signTelegramLoginNonce({
    checkoutSessionId,
    issuedAtSeconds,
    slug,
  });
  const receivedBuffer = Buffer.from(receivedSignature);
  const expectedBuffer = Buffer.from(expectedSignature);

  return (
    receivedBuffer.length === expectedBuffer.length &&
    timingSafeEqual(receivedBuffer, expectedBuffer)
  );
};

const decodeBase64Url = (value: string) => {
  const padded = value.padEnd(value.length + ((4 - (value.length % 4)) % 4), "=");
  const normalized = padded.replaceAll("-", "+").replaceAll("_", "/");

  return Buffer.from(normalized, "base64");
};

const parseJwtPart = <T>(value: string): T => {
  const decoded = decodeBase64Url(value).toString("utf8");

  return JSON.parse(decoded) as T;
};

const getTelegramJwks = async ({ refresh = false }: { refresh?: boolean } = {}) => {
  if (!refresh && jwksCache && jwksCache.expiresAt > Date.now()) {
    return jwksCache.keys;
  }

  const response = await fetch(TELEGRAM_JWKS_URL, {
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error("telegram_jwks_fetch_failed");
  }

  const data = (await response.json()) as TelegramJwks;
  const keys = Array.isArray(data.keys) ? data.keys : [];

  jwksCache = {
    expiresAt: Date.now() + TELEGRAM_JWKS_CACHE_TTL_MS,
    keys,
  };

  return keys;
};

const getExpectedAudience = () => {
  const clientId = getTelegramLoginClientId();

  if (!clientId) {
    throw new Error("telegram_login_not_configured");
  }

  return clientId;
};

const isExpectedAudience = (audience: string | string[] | undefined) => {
  const expectedAudience = getExpectedAudience();

  return Array.isArray(audience)
    ? audience.includes(expectedAudience)
    : audience === expectedAudience;
};

const assertClaimsAreValid = (claims: TelegramLoginClaims) => {
  const nowSeconds = Math.floor(Date.now() / 1000);

  if (claims.iss !== TELEGRAM_OAUTH_ISSUER) {
    throw new Error("telegram_login_invalid_issuer");
  }

  if (!isExpectedAudience(claims.aud)) {
    throw new Error("telegram_login_invalid_audience");
  }

  if (!claims.exp || claims.exp + TELEGRAM_ID_TOKEN_CLOCK_SKEW_SECONDS < nowSeconds) {
    throw new Error("telegram_login_expired");
  }

  if (!claims.sub && !claims.id) {
    throw new Error("telegram_login_missing_user_id");
  }
};

const importTelegramJwtKey = async (jwk: TelegramJwk, algorithm: string) => {
  if (algorithm !== "RS256" || jwk.kty !== "RSA") {
    throw new Error("telegram_login_unsupported_algorithm");
  }

  return webcrypto.subtle.importKey(
    "jwk",
    jwk,
    {
      hash: "SHA-256",
      name: "RSASSA-PKCS1-v1_5",
    },
    false,
    ["verify"],
  );
};

export const verifyTelegramLoginIdToken = async (
  idToken: string,
  expectedNonce?: string,
) => {
  const [encodedHeader, encodedPayload, encodedSignature, ...extraParts] = idToken
    .trim()
    .split(".");

  if (
    encodedHeader === undefined ||
    encodedPayload === undefined ||
    encodedSignature === undefined ||
    extraParts.length > 0
  ) {
    throw new Error("telegram_login_invalid_token");
  }
  const header = parseJwtPart<{ alg?: string; kid?: string }>(encodedHeader);
  const claims = parseJwtPart<TelegramLoginClaims>(encodedPayload);
  const findKey = (keys: Awaited<ReturnType<typeof getTelegramJwks>>) =>
    keys.find((candidate) =>
      header.kid ? candidate.kid === header.kid : candidate.kty === "RSA",
    );
  // An unknown key id means Telegram rotated its keys since the cache was filled:
  // fetch once more instead of refusing every login for up to an hour.
  const key =
    findKey(await getTelegramJwks()) ??
    (header.kid ? findKey(await getTelegramJwks({ refresh: true })) : undefined);

  if (!key) {
    throw new Error("telegram_login_key_not_found");
  }

  const cryptoKey = await importTelegramJwtKey(key, header.alg ?? "");
  const isSignatureValid = await webcrypto.subtle.verify(
    {
      name: "RSASSA-PKCS1-v1_5",
    },
    cryptoKey,
    decodeBase64Url(encodedSignature),
    Buffer.from(`${encodedHeader}.${encodedPayload}`, "utf8"),
  );

  if (!isSignatureValid) {
    throw new Error("telegram_login_invalid_signature");
  }

  assertClaimsAreValid(claims);

  if (expectedNonce && claims.nonce !== expectedNonce) {
    throw new Error("telegram_login_invalid_nonce");
  }

  return claims;
};

export const getTelegramUserIdFromClaims = (claims: TelegramLoginClaims) => {
  const userId = claims.id ?? claims.sub ?? "";

  return String(userId).trim();
};

/**
 * The login's claims, or null when the buyer's token is not a valid login (expired,
 * malformed, another audience). A failure on the site's side (no Telegram keys, no
 * configuration, no network) still throws, so it reaches the event log.
 */
export const readTelegramLoginClaims = async (idToken: string, nonce: string) => {
  try {
    return await verifyTelegramLoginIdToken(idToken, nonce);
  } catch (error) {
    const isBuyerToken =
      error instanceof SyntaxError ||
      (error instanceof Error &&
        error.message.startsWith("telegram_login_") &&
        !error.message.endsWith("_not_configured"));
    if (isBuyerToken) return null;
    throw error;
  }
};
