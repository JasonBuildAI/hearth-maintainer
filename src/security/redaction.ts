const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [
    /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/gu,
    "[REDACTED PRIVATE KEY]",
  ],
  [/\bgh[pousr]_[A-Za-z0-9_]{20,}\b/gu, "[REDACTED GITHUB TOKEN]"],
  [/\bgithub_pat_[A-Za-z0-9_]{20,}\b/gu, "[REDACTED GITHUB TOKEN]"],
  [/\bsk-[A-Za-z0-9_-]{20,}\b/gu, "[REDACTED API KEY]"],
  [/\bAKIA[0-9A-Z]{16}\b/gu, "[REDACTED AWS KEY]"],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{16,}\b/giu, "Bearer [REDACTED]"],
  [/(?:api[_-]?key|token|secret|password|passwd|authorization)\s*[:=]\s*["']?[^\s"',;]{8,}/giu, "$1=[REDACTED]"],
];

const SENSITIVE_FILE_PATTERNS = [
  /(^|\/)\.env(?:\.|$)/iu,
  /(^|\/)\.npmrc$/iu,
  /(^|\/)\.pypirc$/iu,
  /(^|\/)id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?$/iu,
  /\.(?:pem|p12|pfx|key)$/iu,
  /(^|\/)\.git\/config$/iu,
];

export function redactSecrets(value: string): string {
  let redacted = value;
  for (const [pattern, replacement] of SECRET_PATTERNS) redacted = redacted.replace(pattern, replacement);
  return redacted;
}

export function containsLikelySecret(value: string): boolean {
  return SECRET_PATTERNS.some(([pattern]) => {
    pattern.lastIndex = 0;
    return pattern.test(value);
  });
}

export function isSensitivePath(path: string): boolean {
  return SENSITIVE_FILE_PATTERNS.some((pattern) => pattern.test(path.replaceAll("\\", "/")));
}
