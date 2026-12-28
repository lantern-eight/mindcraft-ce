import { timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';

export function normalizeBindHost(host) {
    if (host == null || host === '') return null;
    if (typeof host !== 'string') {
        throw new Error('MindServer bind host must be a string.');
    }
    const normalized = host.trim();
    if (!normalized) return null;
    if (/[\r\n\0]/.test(normalized)) {
        throw new Error('MindServer bind host contains invalid control characters.');
    }
    return normalized;
}

export function resolveMindServerBindHost(hostPublic = false, bindHost = process.env.MINDCRAFT_BIND_HOST) {
    const configured = normalizeBindHost(bindHost);
    if (configured) return configured;
    return hostPublic ? '0.0.0.0' : '127.0.0.1';
}

export function isLoopbackBindHost(host) {
    const normalized = normalizeBindHost(host);
    if (!normalized) return false;

    const lower = normalized.toLowerCase();
    if (lower === 'localhost' || lower === '::1') return true;
    if (isIP(lower) === 4) return lower.startsWith('127.');
    return false;
}

export function normalizeControlToken(token) {
    if (token == null || token === '') return null;
    if (typeof token !== 'string') {
        throw new Error('MindServer control token must be a string.');
    }
    const normalized = token.trim();
    if (!normalized) return null;
    if (/[\r\n\0]/.test(normalized)) {
        throw new Error('MindServer control token contains invalid control characters.');
    }
    return normalized;
}

export function resolveControlToken(
    hostPublic,
    token = process.env.MINDCRAFT_CONTROL_TOKEN,
    bindHost = process.env.MINDCRAFT_BIND_HOST
) {
    const normalized = normalizeControlToken(token);
    const effectiveHost = resolveMindServerBindHost(hostPublic, bindHost);
    if (!isLoopbackBindHost(effectiveHost) && !normalized) {
        throw new Error('Non-loopback MindServer binding requires MINDCRAFT_CONTROL_TOKEN.');
    }
    return normalized;
}

export function isAuthorizedControlRequest(providedToken, expectedToken) {
    const expected = normalizeControlToken(expectedToken);
    if (!expected || typeof providedToken !== 'string') return false;

    let provided;
    try {
        provided = normalizeControlToken(providedToken);
    } catch {
        return false;
    }
    if (!provided) return false;

    const expectedBuffer = Buffer.from(expected);
    const providedBuffer = Buffer.from(provided);
    if (expectedBuffer.length !== providedBuffer.length) return false;
    return timingSafeEqual(expectedBuffer, providedBuffer);
}

/**
 * Whether MindServer answers a request, by the page it comes from. A browser lets any page it has open send
 * requests to this computer, and names that page in `Origin`: only MindServer's own page is answered, the one whose
 * address is the address asked for (`Host`). The scheme may differ, as behind a proxy that adds TLS. What names no page
 * is no page of another site: an agent's process, a script, or a browser going to the address itself.
 * @param {{host?: string, origin?: string}} headers
 * @param {object} [options]
 * @param {boolean} [options.loopbackOnly] - MindServer is reached from this computer alone and asks for no token, so
 *     it answers only to a loopback name: another site's name can be made to lead to this computer (DNS rebinding)
 */
export function isAllowedRequest({ host, origin } = {}, { loopbackOnly = false } = {}) {
    try {
        const page = origin === undefined ? null : new URL(origin);
        const asked = new URL(`${page?.protocol ?? 'http:'}//${host}`);
        if (!host || (page && !['http:', 'https:'].includes(page.protocol))) return false;
        if (loopbackOnly && !isLoopbackBindHost(asked.hostname.replace(/^\[|\]$/g, ''))) return false;
        return !page || page.host === asked.host;
    } catch {
        return false;
    }
}

// Clients run alongside MindServer; wildcard binds need a concrete local address.
export function mindServerClientUrl(port, hostPublic = false, bindHost = process.env.MINDCRAFT_BIND_HOST) {
    let host = resolveMindServerBindHost(hostPublic, bindHost);
    if (host === '0.0.0.0') host = '127.0.0.1';
    if (host === '::') host = '::1';
    if (isIP(host) === 6) host = `[${host}]`;
    return `http://${host}:${port}`;
}
