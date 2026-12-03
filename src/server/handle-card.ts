import {getGitHubTokenAt, getGitHubTokenSlots, getGitHubTokenNameAt} from './github-token-updater';
import {getErrorMsgCard} from './error-card';
import {reportUnexpectedError, shipErrorRecord} from './error-reporter';
import {waitUntil} from '@vercel/functions';
import {sendAnalytics, resolveSource} from '../utils/analytics';
import {runWithCacheStats, runWithRequestClock} from '../utils/data-cache';
import {ACTIVITY_CDN_CACHE_CONTROL, CONST_CACHE_CONTROL} from '../const/cache';
import {resolveThemeName, parseThemeColorOverride, ThemeColorOverride} from '../const/theme';
import {parseAnimation, applyAnimation} from '../utils/animation';
import type {VercelRequest, VercelResponse} from '@vercel/node';

// A card renderer receives the already-validated username, the resolved theme
// name, the parsed color override and a GitHub token, and returns the SVG.
export type CardRenderer = (
    username: string,
    theme: string,
    override: ThemeColorOverride,
    token: string
) => Promise<string>;

// Errors that mean "this token can't serve the request — try the next one":
// 401/403 (auth or REST primary rate limit), 429 (secondary rate limit), and
// GraphQL RATE_LIMITED (flagged by assertNoGraphQLErrors, which has no HTTP
// status). The previous 401/403-only check missed 429 and the GraphQL-200 case,
// so the multi-token rotation never engaged under real rate limits.
function isRotatableError(err: any): boolean {
    const status = err?.response?.status;
    return status === 401 || status === 403 || status === 429 || err?.isRateLimit === true;
}

function isRateLimitError(err: any): boolean {
    return err?.isRateLimit === true || err?.response?.status === 429 || /rate limit/i.test(String(err?.message ?? ''));
}

// GitHub's rate-limit errors name the account behind the token ("API rate
// limit already exceeded for user ID ..."). That identity has no business in
// logs or error records — the token slot name (GITHUB_TOKEN_n) says everything
// operations needs — so scrub it everywhere the message travels.
export function redactBackingAccount(message: string): string {
    return message.replace(/user ID \d+/gi, 'the backing account');
}

// Pin each username to a deterministic starting token so load spreads across
// the whole pool. With sequential rotation, token 0 takes every request until
// its account's hourly GraphQL quota dies while the others idle — spreading by
// username burns the pool evenly and roughly multiplies time-to-exhaustion by
// the pool size. djb2 over the lowercased login.
export function tokenPoolStartIndex(username: string, tokenCount: number): number {
    let hash = 5381;
    const login = username.toLowerCase();
    for (let i = 0; i < login.length; i++) {
        hash = ((hash << 5) + hash + login.charCodeAt(i)) | 0;
    }
    return Math.abs(hash) % tokenCount;
}

// Classify an internal error into a type (GA dimension) + a generic user-facing
// message. The raw error can leak the backing account/implementation, so it's
// redacted and logged server-side but never shown on the card — the card only
// ever shows one of these safe, actionable messages.
function classifyError(err: any): {type: string; message: string} {
    const raw = String(err?.message ?? '').toLowerCase();
    const status = err?.response?.status;
    // Rate limited: only on explicit evidence (429, our GraphQL isRateLimit flag, or
    // message text). Note 403 alone is NOT rate limiting — it's usually auth/permission.
    if (isRateLimitError(err)) {
        return {
            type: 'rate_limited',
            message: 'Cards are temporarily rate limited. Please try again in a few minutes.'
        };
    }
    // Not found: explicit 404, or GitHub's "could not resolve to a User/Organization".
    if (status === 404 || raw.includes('could not resolve') || raw.includes('not found') || raw.includes('not exist')) {
        return {type: 'not_found', message: 'Could not find that user or organization — please check the username.'};
    }
    // Everything else (auth/permission incl. 401/403, token/config problems): stay
    // generic so we don't hint at the backing setup.
    return {type: 'unavailable', message: 'This card is temporarily unavailable. Please try again later.'};
}

// Shared request handler for every card endpoint: validates username/theme,
// resolves the theme + color overrides, runs the renderer while rotating GitHub
// tokens on rate-limit/auth errors, sets headers, fires analytics, and renders a
// friendly error card on failure.
export async function handleCard(
    req: VercelRequest,
    res: VercelResponse,
    eventName: string,
    render: CardRenderer,
    extraAnalytics: Record<string, unknown> = {}
): Promise<void> {
    const owner = process.env.ACTIVITY_GITHUB_USER;
    const {username: requestedUser = owner, theme: rawTheme = owner ? 'tokyonight' : 'default'} = req.query;
    res.setHeader('Cache-Control', 'no-store');
    if (typeof rawTheme !== 'string') {
        res.status(400).send('theme must be a string');
        return;
    }
    if (typeof requestedUser !== 'string' || !requestedUser) {
        res.status(400).send('username must be a non-empty string');
        return;
    }
    if (owner && requestedUser.toLowerCase() !== owner.toLowerCase()) {
        res.status(400).send('This deployment only serves the configured GitHub profile.');
        return;
    }
    const username = owner || requestedUser;
    const theme = resolveThemeName(rawTheme);
    const override = parseThemeColorOverride(req.query);
    const animation = parseAnimation(req.query.animation);

    const source = resolveSource(req.query.source, String(req.headers['user-agent'] ?? ''));

    try {
        await runWithRequestClock(async () => {
            // Slots = GitHub App installation token (when configured) + env
            // PATs. Zero configured slots keeps the old behavior: the first
            // getGitHubTokenAt(0) call throws the canonical "No more
            // GITHUB_TOKEN" error before any render is attempted.
            const tokenCount = Math.max(1, getGitHubTokenSlots());
            let attempts = 0;
            let tokenIndex = tokenPoolStartIndex(username, tokenCount);
            let lastNonRateFailure: unknown;
            // Rotate through the configured slots (wrapping around the pool)
            // until one succeeds or every slot has been tried. Acquisition
            // happens inside the try: a failed App-token mint rotates to the
            // next slot exactly like a rate-limited PAT.
            while (true) {
                try {
                    const token = await getGitHubTokenAt(tokenIndex);
                    // Collect the data-cache outcome of this render so GA gets a
                    // cache_status dimension (fresh / miss / stale / mixed).
                    const {result: cardSVG, cacheStatus} = await runWithCacheStats(() =>
                        render(username, theme, override, token)
                    );
                    res.setHeader('Content-Type', 'image/svg+xml');
                    res.setHeader('Cache-Control', CONST_CACHE_CONTROL);
                    res.setHeader('Vercel-CDN-Cache-Control', ACTIVITY_CDN_CACHE_CONTROL);
                    res.send(applyAnimation(cardSVG, animation, req.query.duration));
                    // Don't block the response on analytics, but keep the invocation
                    // alive until the calls settle — a bare `void` promise gets
                    // frozen with the lambda after res.send and aborts on the next
                    // thaw. Tag the source (demo page vs README embed vs other) for
                    // GA segmentation.
                    waitUntil(
                        sendAnalytics(
                            eventName,
                            {
                                username,
                                theme,
                                source,
                                cache_status: cacheStatus,
                                animation: animation ?? 'none',
                                ...extraAnalytics
                            },
                            req.headers
                        )
                    );
                    return;
                } catch (err: any) {
                    console.log(
                        `${getGitHubTokenNameAt(tokenIndex)} failed: ${redactBackingAccount(String(err?.message ?? 'unknown'))}`
                    );
                    if (isRotatableError(err) || err?.isTokenAcquisition === true) {
                        if (!isRateLimitError(err)) lastNonRateFailure = err;
                        attempts += 1;
                        if (attempts >= tokenCount) {
                            throw lastNonRateFailure ?? err;
                        }
                        tokenIndex = (tokenIndex + 1) % tokenCount;
                    } else {
                        throw err;
                    }
                }
            }
        });
    } catch (err: any) {
        // Log the real error for debugging; show only a generic message to clients.
        // Log only a redacted summary — never the raw error object, which for axios
        // failures carries the request config/headers (incl. the Authorization token)
        // and response body.
        // Scrub the backing account identity in place so every downstream sink
        // (console, Sentry, Axiom, GA) sees the redacted form.
        if (typeof err?.message === 'string') {
            err.message = redactBackingAccount(err.message);
        }
        const {type: errorType, message} = classifyError(err);
        console.log(`card error [${eventName}] status=${err?.response?.status ?? 'n/a'}: ${err?.message ?? 'unknown'}`);
        // Unexpected classes only — known ones (rate limits, resource limits,
        // budget throws) are already counted in GA and would drown Sentry.
        waitUntil(reportUnexpectedError(err, eventName, username, errorType));
        // Every error class ships to Axiom — the searchable 30-day history.
        waitUntil(shipErrorRecord(err, eventName, username, errorType));
        res.setHeader('Content-Type', 'image/svg+xml');
        res.setHeader('Cache-Control', 'no-store');
        if (owner) res.status(502);
        res.send(getErrorMsgCard(message, theme));
        // Errors used to be invisible in GA — report them with a type dimension
        // so incidents (rate limits, token scope problems) show up immediately.
        waitUntil(
            sendAnalytics('card_error', {username, theme, source, card: eventName, error_type: errorType}, req.headers)
        );
    }
}
